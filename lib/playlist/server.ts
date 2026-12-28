import { getAuraAdmin } from '@/lib/supabase/aura-admin'
import { AuraEngineError } from '@/lib/mastery/estimator'
import type {
  ActivityType,
  PlaylistStepResult,
  RevisionCompleteResult,
  RevisionIntervalDay,
} from '@/lib/playlist/types'

const REVISION_INTERVALS: RevisionIntervalDay[] = [1, 3, 5, 7, 14]
const PASS_THRESHOLD = 0.85

async function callPlaylistEngine(body: Record<string, unknown>) {
  const baseUrl = process.env.AURA_ENGINE_URL?.trim().replace(/\/+$/, '')
  if (!baseUrl) {
    throw new AuraEngineError(
      'FastAPI engine is not configured (missing AURA_ENGINE_URL).',
      503
    )
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const secret = process.env.AURA_ENGINE_SECRET?.trim()
  if (secret) headers.Authorization = `Bearer ${secret}`

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)

  try {
    const res = await fetch(`${baseUrl}/internal/v1/playlist/next`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new AuraEngineError(
        `FastAPI playlist error (${res.status}): ${detail.slice(0, 200) || 'unavailable'}`,
        res.status === 401 || res.status === 403 ? 502 : 503
      )
    }
    const data = await res.json().catch(() => {
      throw new AuraEngineError(
        'FastAPI playlist returned malformed JSON. Progress preserved; safe to retry.',
        503
      )
    })
    if (
      !data ||
      typeof data !== 'object' ||
      typeof data.next_concept_id !== 'string' ||
      typeof data.next_playlist_status !== 'string' ||
      typeof data.mastery_band !== 'string' ||
      typeof data.reason !== 'string'
    ) {
      throw new AuraEngineError(
        'FastAPI playlist returned an invalid response schema. Progress preserved; safe to retry.',
        503
      )
    }
    return data
  } catch (err) {
    if (err instanceof AuraEngineError) throw err
    throw new AuraEngineError(
      err instanceof Error
        ? `FastAPI engine unreachable: ${err.message}`
        : 'FastAPI engine unreachable.',
      503
    )
  } finally {
    clearTimeout(timer)
  }
}

function nextRevisionDay(currentDay: number, passed: boolean): RevisionIntervalDay | null {
  if (!passed) return null
  for (const d of REVISION_INTERVALS) {
    if (d > currentDay) return d
  }
  return null
}

async function scheduleRevisionIfNeeded(params: {
  userId: string
  conceptId: string
  intervalDay: RevisionIntervalDay
}) {
  const db = getAuraAdmin()

  const { data: existing } = await db
    .from('revision_schedules')
    .select('id, interval_day, due_at, status')
    .eq('user_id', params.userId)
    .eq('concept_id', params.conceptId)
    .eq('interval_day', params.intervalDay)
    .in('status', ['scheduled', 'due'])
    .limit(1)
    .maybeSingle()

  if (existing) return existing

  const dueAt = new Date(Date.now() + params.intervalDay * 86_400_000).toISOString()
  const { data: created, error } = await db
    .from('revision_schedules')
    .insert({
      user_id: params.userId,
      concept_id: params.conceptId,
      interval_day: params.intervalDay,
      due_at: dueAt,
      status: 'scheduled',
    })
    .select('id, interval_day, due_at, status')
    .single()
  if (error) throw error

  await db.from('notifications').insert({
    user_id: params.userId,
    kind: 'revision_due',
    title: `Day ${params.intervalDay} revision scheduled`,
    body: `Review scheduled for concept ${params.conceptId} in ${params.intervalDay} day(s).`,
    link_url: `/learn?concept=${encodeURIComponent(params.conceptId)}`,
  })

  return created
}

async function findApprovedResourceOrAssessment(
  conceptId: string,
  activityType: ActivityType | null
): Promise<{ resourceId: string | null; assessmentId: string | null }> {
  if (!activityType) return { resourceId: null, assessmentId: null }
  const db = getAuraAdmin()

  if (activityType === 'assessment' || activityType === 'confirmation' || activityType === 'revision') {
    const phase =
      activityType === 'confirmation'
        ? 'confirmation'
        : activityType === 'revision'
          ? 'revision'
          : 'diagnostic'
    const { data: qcm } = await db
      .from('question_concept_map')
      .select('question_id')
      .eq('concept_id', conceptId)
      .limit(10)
    const qIds = (qcm ?? []).map((q: any) => q.question_id as string)
    if (qIds.length > 0) {
      const { data: aq } = await db
        .from('assessment_questions')
        .select('assessment_id')
        .in('question_id', qIds)
        .limit(5)
      const aIds = (aq ?? []).map((a: any) => a.assessment_id as string)
      if (aIds.length > 0) {
        const { data: ass } = await db
          .from('assessments')
          .select('id, phase')
          .in('id', aIds)
          .eq('review_status', 'approved')
        const preferred = (ass ?? []).find((a: any) => a.phase === phase) ?? (ass ?? [])[0]
        return { resourceId: null, assessmentId: preferred?.id ?? null }
      }
    }
    return { resourceId: null, assessmentId: null }
  }

  const { data: res } = await db
    .from('learning_resources')
    .select('id')
    .eq('concept_id', conceptId)
    .eq('review_status', 'approved')
    .limit(1)
    .maybeSingle()

  return { resourceId: res?.id ?? null, assessmentId: null }
}

export async function startOrResumePlaylist(params: {
  userId: string
  courseId: string
  conceptId: string
}): Promise<PlaylistStepResult> {
  const db = getAuraAdmin()

  // Verify concept belongs to course
  const { data: concept, error: cErr } = await db
    .from('concepts')
    .select('id, course_id, title')
    .eq('id', params.conceptId)
    .maybeSingle()
  if (cErr) throw cErr
  if (!concept || concept.course_id !== params.courseId) {
    throw new AuraEngineError('Concept not found in specified course.', 404)
  }

  // Resume existing valid state if present (§10.3)
  const { data: existing } = await db
    .from('playlist_instances')
    .select('*')
    .eq('user_id', params.userId)
    .eq('course_id', params.courseId)
    .eq('target_concept_id', params.conceptId)
    .in('status', ['active', 'paused', 'awaiting_confirmation'])
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (existing) {
    const { data: latestAct } = await db
      .from('playlist_activities')
      .select('*')
      .eq('playlist_id', existing.id)
      .order('seq_order', { ascending: false })
      .limit(1)
      .maybeSingle()

    return {
      duplicate: true,
      playlist: existing,
      currentActivity: latestAct ?? null,
      decision: {
        nextConceptId: existing.current_concept_id,
        nextActivityType: (latestAct?.activity_type ?? null) as ActivityType | null,
        nextPlaylistStatus: existing.status,
        masteryBand: String((existing.resume_state as any)?.mastery_band ?? 'unknown'),
        scheduleRevisionDay: null,
        notificationKind: null,
        reason: 'Resumed existing persisted playlist state.',
      },
    }
  }

  // Load mastery state + compute first step strictly via FastAPI
  const { data: mastery } = await db
    .from('learner_concept_mastery')
    .select('mastery_prob, status')
    .eq('user_id', params.userId)
    .eq('concept_id', params.conceptId)
    .maybeSingle()

  const step = await callPlaylistEngine({
    user_id: params.userId,
    course_id: params.courseId,
    target_concept_id: params.conceptId,
    current_concept_id: params.conceptId,
    mastery_prob: mastery ? Number(mastery.mastery_prob) : 0.2,
    mastery_status: mastery?.status ?? 'unseen',
    rounds_used: 0,
  })

  // Reuse active session or create one
  const { data: existingSession } = await db
    .from('learning_sessions')
    .select('id')
    .eq('user_id', params.userId)
    .eq('course_id', params.courseId)
    .eq('status', 'active')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  let sessionId = existingSession?.id as string | undefined
  if (!sessionId) {
    const { data: newSession, error: sErr } = await db
      .from('learning_sessions')
      .insert({
        user_id: params.userId,
        course_id: params.courseId,
        status: 'active',
      })
      .select('id')
      .single()
    if (sErr) throw sErr
    sessionId = newSession.id
  }

  const { data: playlist, error: pErr } = await db
    .from('playlist_instances')
    .insert({
      session_id: sessionId,
      user_id: params.userId,
      course_id: params.courseId,
      target_concept_id: params.conceptId,
      current_concept_id: step.next_concept_id,
      status: step.next_playlist_status,
      rounds_used: 0,
      resume_state: { mastery_band: step.mastery_band, reason: step.reason },
    })
    .select('*')
    .single()
  if (pErr) throw pErr

  // Safeguard D: Detect simultaneous active playlists (app-level mitigation only;
  // NOT a database-level uniqueness guarantee without a partial unique index).
  const { data: activeMatches } = await db
    .from('playlist_instances')
    .select('*')
    .eq('user_id', params.userId)
    .eq('course_id', params.courseId)
    .eq('target_concept_id', params.conceptId)
    .in('status', ['active', 'paused', 'awaiting_confirmation'])
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })

  if (activeMatches && activeMatches.length > 1 && activeMatches[0].id !== playlist.id) {
    const canonical = activeMatches[0]
    await db
      .from('playlist_instances')
      .update({
        status: 'paused',
        resume_state: {
          duplicate_detected: true,
          canonical_playlist_id: canonical.id,
        },
      })
      .eq('id', playlist.id)
    await db.from('system_audit_logs').insert({
      actor_id: params.userId,
      action: 'playlist_duplicate_detected',
      entity_type: 'playlist_instance',
      entity_id: playlist.id,
      metadata: { canonical_playlist_id: canonical.id, course_id: params.courseId, concept_id: params.conceptId },
    })
    const { data: canonicalAct } = await db
      .from('playlist_activities')
      .select('*')
      .eq('playlist_id', canonical.id)
      .order('seq_order', { ascending: false })
      .limit(1)
      .maybeSingle()
    return {
      duplicate: true,
      playlist: canonical,
      currentActivity: canonicalAct ?? null,
      decision: {
        nextConceptId: canonical.current_concept_id,
        nextActivityType: (canonicalAct?.activity_type ?? null) as ActivityType | null,
        nextPlaylistStatus: canonical.status,
        masteryBand: String((canonical.resume_state as any)?.mastery_band ?? 'unknown'),
        scheduleRevisionDay: null,
        notificationKind: null,
        reason: 'Detected concurrent playlist creation; returned earliest active playlist.',
      },
    }
  }

  let activityRow: Record<string, unknown> | null = null
  if (step.next_activity_type) {
    const refs = await findApprovedResourceOrAssessment(
      step.next_concept_id,
      step.next_activity_type
    )
    const { data: createdAct, error: aErr } = await db
      .from('playlist_activities')
      .insert({
        playlist_id: playlist.id,
        concept_id: step.next_concept_id,
        activity_type: step.next_activity_type,
        resource_id: refs.resourceId,
        assessment_id: refs.assessmentId,
        seq_order: 1,
        status: 'active',
        started_at: new Date().toISOString(),
        metadata: { reason: step.reason, mastery_band: step.mastery_band },
      })
      .select('*')
      .single()
    if (aErr) throw aErr
    activityRow = createdAct
  }

  return {
    duplicate: false,
    playlist,
    currentActivity: activityRow,
    decision: {
      nextConceptId: step.next_concept_id,
      nextActivityType: step.next_activity_type,
      nextPlaylistStatus: step.next_playlist_status,
      masteryBand: step.mastery_band,
      scheduleRevisionDay: step.schedule_revision_day ?? null,
      notificationKind: step.notification_kind ?? null,
      reason: step.reason,
    },
  }
}

export async function advancePlaylist(params: {
  userId: string
  playlistId: string
  idempotencyKey: string
  completedActivityId?: string | null
  diagnosisResult?: 'prerequisite_gap' | 'target_concept_difficulty' | 'inconclusive' | null
  confirmedGapConceptIds?: string[]
}): Promise<PlaylistStepResult> {
  const db = getAuraAdmin()

  const { data: playlist, error: pErr } = await db
    .from('playlist_instances')
    .select('*')
    .eq('id', params.playlistId)
    .maybeSingle()
  if (pErr) throw pErr
  if (!playlist || playlist.user_id !== params.userId) {
    throw new AuraEngineError('Playlist not found.', 404)
  }

  // Safeguard E: Operation- and owner-scoped idempotency replay via system_audit_logs
  // (audit record is a replay guard only, never substituted for business tables).
  const { data: replayAudit } = await db
    .from('system_audit_logs')
    .select('metadata')
    .eq('actor_id', params.userId)
    .eq('action', 'playlist_advanced')
    .eq('entity_type', 'playlist_instance')
    .eq('entity_id', playlist.id)
    .eq('correlation_id', params.idempotencyKey)
    .limit(1)
    .maybeSingle()

  if (replayAudit) {
    const { data: latestAct } = await db
      .from('playlist_activities')
      .select('*')
      .eq('playlist_id', playlist.id)
      .order('seq_order', { ascending: false })
      .limit(1)
      .maybeSingle()

    const meta = (replayAudit.metadata ?? {}) as Record<string, unknown>
    return {
      duplicate: true,
      playlist,
      currentActivity: latestAct ?? null,
      decision: {
        nextConceptId: String(meta.nextConceptId ?? playlist.current_concept_id),
        nextActivityType: (meta.nextActivityType ?? null) as ActivityType | null,
        nextPlaylistStatus: String(meta.nextPlaylistStatus ?? playlist.status) as any,
        masteryBand: String(meta.masteryBand ?? 'unknown'),
        scheduleRevisionDay: (meta.scheduleRevisionDay ?? null) as RevisionIntervalDay | null,
        notificationKind: (meta.notificationKind ?? null) as string | null,
        reason: String(meta.reason ?? 'Replayed existing idempotent transition.'),
      },
    }
  }

  const [{ data: lastAct }, { data: mastery }] = await Promise.all([
    db
      .from('playlist_activities')
      .select('*')
      .eq('playlist_id', playlist.id)
      .order('seq_order', { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from('learner_concept_mastery')
      .select('mastery_prob, status')
      .eq('user_id', params.userId)
      .eq('concept_id', playlist.target_concept_id)
      .maybeSingle(),
  ])

  const step = await callPlaylistEngine({
    user_id: params.userId,
    course_id: playlist.course_id,
    target_concept_id: playlist.target_concept_id,
    current_concept_id: playlist.current_concept_id,
    mastery_prob: mastery ? Number(mastery.mastery_prob) : 0.2,
    mastery_status: mastery?.status ?? 'unseen',
    rounds_used: Number(playlist.rounds_used ?? 0),
    diagnosis_result: params.diagnosisResult ?? null,
    confirmed_gap_concept_ids: params.confirmedGapConceptIds ?? [],
    just_completed_type: params.completedActivityId ? (lastAct?.activity_type ?? null) : null,
  })

  if (params.completedActivityId) {
    await db
      .from('playlist_activities')
      .update({ status: 'completed', completed_at: new Date().toISOString() })
      .eq('id', params.completedActivityId)
      .eq('playlist_id', playlist.id)
  }

  // Safeguard C: Multi-step partial-write recovery.
  // Tag created activity with idempotency_key inside metadata so a retry after a
  // partial failure (e.g. activity saved, transition/audit failed) reuses it instead
  // of inserting duplicate activities or advancing rounds_used twice.
  const { data: existingActs } = await db
    .from('playlist_activities')
    .select('*')
    .eq('playlist_id', playlist.id)
    .order('seq_order', { ascending: false })
    .limit(5)

  const priorIdemAct = (existingActs ?? []).find(
    (a: any) => (a.metadata as any)?.idempotency_key === params.idempotencyKey
  )

  let nextAct: Record<string, unknown> | null = priorIdemAct ?? null
  const nextSeq = (lastAct ? Number(lastAct.seq_order) : 0) + 1
  if (!nextAct && step.next_activity_type) {
    const refs = await findApprovedResourceOrAssessment(
      step.next_concept_id,
      step.next_activity_type
    )
    const { data: createdAct, error: aErr } = await db
      .from('playlist_activities')
      .insert({
        playlist_id: playlist.id,
        concept_id: step.next_concept_id,
        activity_type: step.next_activity_type,
        resource_id: refs.resourceId,
        assessment_id: refs.assessmentId,
        seq_order: nextSeq,
        status: step.next_playlist_status === 'completed' ? 'pending' : 'active',
        started_at:
          step.next_playlist_status === 'completed' ? null : new Date().toISOString(),
        metadata: {
          reason: step.reason,
          mastery_band: step.mastery_band,
          idempotency_key: params.idempotencyKey,
        },
      })
      .select('*')
      .single()
    if (aErr) throw aErr
    nextAct = createdAct
  }

  // Only insert transition if this retry has not already recorded one for this activity
  let transitionExists = false
  if (nextAct?.id) {
    const { data: priorTx } = await db
      .from('playlist_transitions')
      .select('id')
      .eq('playlist_id', playlist.id)
      .eq('to_activity_id', nextAct.id as string)
      .limit(1)
      .maybeSingle()
    transitionExists = Boolean(priorTx)
  }
  if (!transitionExists) {
    const { error: txErr } = await db.from('playlist_transitions').insert({
      playlist_id: playlist.id,
      from_activity_id: params.completedActivityId ?? lastAct?.id ?? null,
      to_activity_id: (nextAct?.id as string) ?? null,
      diagnosis_result: params.diagnosisResult ?? null,
      reason: step.reason,
      mastery_snapshot: mastery ? Number(mastery.mastery_prob) : null,
    })
    if (txErr) throw txErr
  }

  const alreadyUpdatedPlaylist =
    (playlist.resume_state as any)?.last_idempotency_key === params.idempotencyKey
  const nextRounds =
    Number(playlist.rounds_used ?? 0) +
    (!alreadyUpdatedPlaylist && step.increment_round ? 1 : 0)

  const { data: updatedPlaylist, error: uErr } = await db
    .from('playlist_instances')
    .update({
      current_concept_id: step.next_concept_id,
      status: step.next_playlist_status,
      rounds_used: nextRounds,
      resume_state: {
        mastery_band: step.mastery_band,
        last_reason: step.reason,
        last_activity_id: nextAct?.id ?? null,
        last_idempotency_key: params.idempotencyKey,
      },
    })
    .eq('id', playlist.id)
    .select('*')
    .single()
  if (uErr) throw uErr

  if (step.schedule_revision_day) {
    await scheduleRevisionIfNeeded({
      userId: params.userId,
      conceptId: playlist.target_concept_id,
      intervalDay: step.schedule_revision_day as RevisionIntervalDay,
    })
  } else if (step.notification_kind === 'confirmation_ready') {
    await db.from('notifications').insert({
      user_id: params.userId,
      kind: 'confirmation_ready',
      title: 'Ready for mastery confirmation',
      body: `Concept ${playlist.target_concept_id} reached >= 85%. Complete confirmation to lock mastery.`,
      link_url: `/learn?concept=${encodeURIComponent(playlist.target_concept_id)}`,
    })
  } else if (step.notification_kind === 'escalation') {
    await db.from('notifications').insert({
      user_id: params.userId,
      kind: 'escalation',
      title: 'Additional faculty support queued',
      body: `Max remediation rounds reached for ${playlist.target_concept_id}.`,
      link_url: `/learn?concept=${encodeURIComponent(playlist.target_concept_id)}`,
    })
  }

  const { error: audErr } = await db.from('system_audit_logs').insert({
    actor_id: params.userId,
    action: 'playlist_advanced',
    entity_type: 'playlist_instance',
    entity_id: playlist.id,
    correlation_id: params.idempotencyKey,
    metadata: {
      nextConceptId: step.next_concept_id,
      nextActivityType: step.next_activity_type,
      nextPlaylistStatus: step.next_playlist_status,
      masteryBand: step.mastery_band,
      scheduleRevisionDay: step.schedule_revision_day ?? null,
      notificationKind: step.notification_kind ?? null,
      reason: step.reason,
    },
  })
  if (audErr) throw audErr

  return {
    duplicate: false,
    playlist: updatedPlaylist,
    currentActivity: nextAct,
    decision: {
      nextConceptId: step.next_concept_id,
      nextActivityType: step.next_activity_type,
      nextPlaylistStatus: step.next_playlist_status,
      masteryBand: step.mastery_band,
      scheduleRevisionDay: step.schedule_revision_day ?? null,
      notificationKind: step.notification_kind ?? null,
      reason: step.reason,
    },
  }
}

export async function listRevisionsForUser(userId: string) {
  const db = getAuraAdmin()

  // Promote elapsed scheduled rows to 'due' safely
  await db
    .from('revision_schedules')
    .update({ status: 'due' })
    .eq('user_id', userId)
    .eq('status', 'scheduled')
    .lte('due_at', new Date().toISOString())

  const { data: schedules, error } = await db
    .from('revision_schedules')
    .select('id, concept_id, interval_day, due_at, status, completed_at, created_at')
    .eq('user_id', userId)
    .order('due_at', { ascending: true })

  if (error) throw error

  const due = (schedules ?? []).filter((s: any) => s.status === 'due')
  const scheduled = (schedules ?? []).filter((s: any) => s.status === 'scheduled')

  return {
    dueCount: due.length,
    scheduledCount: scheduled.length,
    revisions: schedules ?? [],
  }
}

export async function completeRevision(params: {
  userId: string
  scheduleId: string
  attemptId: string
  idempotencyKey: string
}): Promise<RevisionCompleteResult> {
  const db = getAuraAdmin()

  const { data: schedule, error: sErr } = await db
    .from('revision_schedules')
    .select('id, user_id, concept_id, interval_day, status')
    .eq('id', params.scheduleId)
    .maybeSingle()

  if (sErr) throw sErr
  if (!schedule || schedule.user_id !== params.userId) {
    throw new AuraEngineError('Revision schedule not found.', 404)
  }

  // Safeguard E: Operation- and owner-scoped idempotency replay via system_audit_logs
  const { data: replay } = await db
    .from('system_audit_logs')
    .select('metadata')
    .eq('actor_id', params.userId)
    .eq('action', 'revision_completed')
    .eq('entity_type', 'revision_schedule')
    .eq('entity_id', schedule.id)
    .eq('correlation_id', params.idempotencyKey)
    .limit(1)
    .maybeSingle()

  if (replay) {
    const m = (replay.metadata ?? {}) as Record<string, unknown>
    return {
      duplicate: true,
      scheduleId: schedule.id,
      conceptId: schedule.concept_id,
      score: Number(m.score ?? 0),
      passed: Boolean(m.passed),
      nextAction: m.nextAction as 'advance_interval' | 'return_to_remediation',
      nextScheduleId: (m.nextScheduleId ?? null) as string | null,
      nextIntervalDay: (m.nextIntervalDay ?? null) as RevisionIntervalDay | null,
      remediationPlaylistId: (m.remediationPlaylistId ?? null) as string | null,
    }
  }

  if (schedule.status === 'completed') {
    throw new AuraEngineError('Revision schedule is already completed.', 409)
  }

  // Derive score/pass strictly from persisted submitted assessment_attempts (never trust client!)
  const { data: attempt, error: aErr } = await db
    .from('assessment_attempts')
    .select('id, user_id, status, score')
    .eq('id', params.attemptId)
    .maybeSingle()

  if (aErr) throw aErr
  if (!attempt || attempt.user_id !== params.userId) {
    throw new AuraEngineError('Submitted assessment attempt not found.', 404)
  }
  if (attempt.status !== 'submitted' || attempt.score === null) {
    throw new AuraEngineError('Assessment attempt must be submitted and graded before completing revision.', 409)
  }

  const score = Number(attempt.score)
  const passed = score >= PASS_THRESHOLD
  const nextAction: 'advance_interval' | 'return_to_remediation' = passed
    ? 'advance_interval'
    : 'return_to_remediation'

  // Safeguard F: Conditional claim prevents concurrent double-completion from
  // inserting duplicate revision_attempts, duplicate next schedules, or multiple
  // remediation playlists.
  const { data: claimed, error: claimErr } = await db
    .from('revision_schedules')
    .update({ status: 'completed', completed_at: new Date().toISOString() })
    .eq('id', schedule.id)
    .eq('user_id', params.userId)
    .neq('status', 'completed')
    .select('id')
    .maybeSingle()
  if (claimErr) throw claimErr
  if (!claimed) {
    // Another concurrent call completed this schedule; check if same key recorded replay
    const { data: concurrentReplay } = await db
      .from('system_audit_logs')
      .select('metadata')
      .eq('actor_id', params.userId)
      .eq('action', 'revision_completed')
      .eq('entity_type', 'revision_schedule')
      .eq('entity_id', schedule.id)
      .eq('correlation_id', params.idempotencyKey)
      .limit(1)
      .maybeSingle()
    if (concurrentReplay) {
      const m = (concurrentReplay.metadata ?? {}) as Record<string, unknown>
      return {
        duplicate: true,
        scheduleId: schedule.id,
        conceptId: schedule.concept_id,
        score: Number(m.score ?? 0),
        passed: Boolean(m.passed),
        nextAction: m.nextAction as 'advance_interval' | 'return_to_remediation',
        nextScheduleId: (m.nextScheduleId ?? null) as string | null,
        nextIntervalDay: (m.nextIntervalDay ?? null) as RevisionIntervalDay | null,
        remediationPlaylistId: (m.remediationPlaylistId ?? null) as string | null,
      }
    }
    throw new AuraEngineError('Revision schedule is already completed.', 409)
  }

  const { error: raErr } = await db.from('revision_attempts').insert({
    schedule_id: schedule.id,
    user_id: params.userId,
    attempt_id: attempt.id,
    score,
    passed,
    next_action: nextAction,
  })
  if (raErr) {
    // Compensate conditional claim so revision schedule is never orphaned without attempt history
    await db
      .from('revision_schedules')
      .update({ status: schedule.status, completed_at: null })
      .eq('id', schedule.id)
      .eq('user_id', params.userId)
    throw raErr
  }

  let nextScheduleId: string | null = null
  let nextInterval: RevisionIntervalDay | null = null
  let remediationPlaylistId: string | null = null

  if (passed) {
    nextInterval = nextRevisionDay(Number(schedule.interval_day), true)
    if (nextInterval) {
      const nextRow = await scheduleRevisionIfNeeded({
        userId: params.userId,
        conceptId: schedule.concept_id,
        intervalDay: nextInterval,
      })
      nextScheduleId = nextRow.id
      await db
        .from('learner_concept_mastery')
        .update({ next_revision_at: nextRow.due_at })
        .eq('user_id', params.userId)
        .eq('concept_id', schedule.concept_id)
    } else {
      await db
        .from('learner_concept_mastery')
        .update({ next_revision_at: null })
        .eq('user_id', params.userId)
        .eq('concept_id', schedule.concept_id)
    }
  } else {
    // Failed review -> mark needs_revision and open/resume remediation playlist
    await db
      .from('learner_concept_mastery')
      .update({ status: 'needs_revision' })
      .eq('user_id', params.userId)
      .eq('concept_id', schedule.concept_id)

    const { data: concept } = await db
      .from('concepts')
      .select('course_id')
      .eq('id', schedule.concept_id)
      .maybeSingle()

    if (concept?.course_id) {
      const rem = await startOrResumePlaylist({
        userId: params.userId,
        courseId: concept.course_id,
        conceptId: schedule.concept_id,
      })
      remediationPlaylistId = String((rem.playlist as any)?.id ?? null)
    }
  }

  const { error: audErr } = await db.from('system_audit_logs').insert({
    actor_id: params.userId,
    action: 'revision_completed',
    entity_type: 'revision_schedule',
    entity_id: schedule.id,
    correlation_id: params.idempotencyKey,
    metadata: {
      score,
      passed,
      nextAction,
      nextScheduleId,
      nextIntervalDay: nextInterval,
      remediationPlaylistId,
    },
  })
  if (audErr) throw audErr

  return {
    duplicate: false,
    scheduleId: schedule.id,
    conceptId: schedule.concept_id,
    score,
    passed,
    nextAction,
    nextScheduleId,
    nextIntervalDay: nextInterval,
    remediationPlaylistId,
  }
}
