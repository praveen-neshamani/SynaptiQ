import { NextResponse } from 'next/server'
import { requireRole } from '@/lib/auth/guards'
import { AuraConfigError, getAuraAdmin } from '@/lib/supabase/aura-admin'

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

export async function GET(req: Request) {
  const { user, error } = await requireRole(['faculty', 'admin'])
  if (error) return error

  const url = new URL(req.url)
  const requestedCourseId = url.searchParams.get('courseId')?.trim() || ''
  const chapterIdFilter = url.searchParams.get('chapterId')?.trim() || ''
  const conceptIdFilter = url.searchParams.get('conceptId')?.trim() || ''
  const learnerIdFilter = url.searchParams.get('learnerId')?.trim() || ''

  const isAdmin = user.roles.includes('admin')

  try {
    const db = getAuraAdmin()

    // Load courses strictly authorized for this faculty/admin user.
    const { data: allCourses, error: cErr } = await db
      .from('courses')
      .select('id, code, title')
      .order('id', { ascending: true })
    if (cErr) throw cErr

    const authorizedCourses = (allCourses ?? []).filter(
      (c: any) => isAdmin || user.courseIds.includes(c.id)
    )

    if (authorizedCourses.length === 0) {
      return NextResponse.json({
        selectedCourse: null,
        filters: { courseId: null, chapterId: null, conceptId: null, learnerId: null },
        filterOptions: { courses: [], chapters: [], concepts: [], learners: [] },
        kpis: {
          enrolledStudents: 0,
          assessedLearners: 0,
          averageMasteryPct: null,
          confirmedCount: 0,
          knowledgeGapCount: 0,
          dueRevisionCount: 0,
        },
        distribution: { below40: 0, band40_69: 0, band70_84: 0, band85Plus: 0 },
        conceptMastery: [],
        knowledgeGaps: [],
        progressionTimeline: [],
        assessmentPerformance: [],
        interventions: [],
        revisionAdherence: [],
        recentDecisions: [],
        generatedAt: new Date().toISOString(),
      })
    }

    const activeCourse = requestedCourseId
      ? authorizedCourses.find((c: any) => c.id === requestedCourseId) ?? null
      : authorizedCourses[0]

    if (!activeCourse) {
      return NextResponse.json(
        { error: 'Forbidden: not assigned to this course.' },
        { status: 403 }
      )
    }

    const courseId = activeCourse.id as string

    const [chaptersRes, conceptsRes, membershipsRes, assessmentsRes] = await Promise.all([
      db
        .from('chapters')
        .select('id, seq_order, title')
        .eq('course_id', courseId)
        .order('seq_order', { ascending: true }),
      db
        .from('concepts')
        .select('id, chapter_id, title')
        .eq('course_id', courseId)
        .order('id', { ascending: true }),
      db
        .from('course_memberships')
        .select('user_id')
        .eq('course_id', courseId),
      db
        .from('assessments')
        .select('id, title, category, phase')
        .eq('course_id', courseId)
        .order('id', { ascending: true }),
    ])

    if (chaptersRes.error) throw chaptersRes.error
    if (conceptsRes.error) throw conceptsRes.error
    if (membershipsRes.error) throw membershipsRes.error
    if (assessmentsRes.error) throw assessmentsRes.error

    const chapters = (chaptersRes.data ?? []) as Array<{ id: string; seq_order: number; title: string }>
    const allConcepts = (conceptsRes.data ?? []) as Array<{
      id: string
      chapter_id: string | null
      title: string
    }>
    const memberIds = Array.from(
      new Set((membershipsRes.data ?? []).map((m: any) => m.user_id as string))
    )

    if (learnerIdFilter && !memberIds.includes(learnerIdFilter)) {
      return NextResponse.json(
        { error: 'Forbidden: learner is not enrolled in this course.' },
        { status: 403 }
      )
    }

    // Filter concepts by chapter / concept filter strictly within this course.
    const scopedConcepts = allConcepts.filter((c) => {
      if (chapterIdFilter && c.chapter_id !== chapterIdFilter) return false
      if (conceptIdFilter && c.id !== conceptIdFilter) return false
      return true
    })
    const scopedConceptIds = scopedConcepts.map((c) => c.id)
    const conceptTitleMap = new Map(allConcepts.map((c) => [c.id, c.title]))
    const chapterTitleMap = new Map(chapters.map((ch) => [ch.id, ch.title]))

    const learnersRes =
      memberIds.length > 0
        ? await db
            .from('users')
            .select('id, display_name, email') // password_hash excluded
            .in('id', memberIds)
            .order('display_name', { ascending: true })
        : { data: [], error: null }
    if (learnersRes.error) throw learnersRes.error

    const learners = ((learnersRes.data ?? []) as Array<{
      id: string
      display_name: string | null
      email: string
    }>).map((u) => ({
      id: u.id,
      name: u.display_name || u.email.split('@')[0],
      email: u.email,
    }))

    const assessmentRows = (assessmentsRes.data ?? []) as Array<{
      id: string
      title: string
      category: string
      phase: string | null
    }>
    const assessmentIds = assessmentRows.map((a) => a.id)

    // Query authoritative base tables strictly scoped to this course.
    // Note: aura.v_faculty_* use security_invoker + aura.current_user_id(),
    // which is NULL under service_role; enforcing RBAC + course scope here
    // keeps those SQL views locked down for direct Postgres sessions.
    const [
      masteryRes,
      historyRes,
      playlistsRes,
      attemptsRes,
      decisionsRes,
      revisionsRes,
    ] = await Promise.all([
      scopedConceptIds.length > 0
        ? (() => {
            let q = db
              .from('learner_concept_mastery')
              .select('user_id, concept_id, mastery_prob, status, evidence_count')
              .in('concept_id', scopedConceptIds)
            if (learnerIdFilter) q = q.eq('user_id', learnerIdFilter)
            return q
          })()
        : Promise.resolve({ data: [], error: null }),
      scopedConceptIds.length > 0
        ? (() => {
            let q = db
              .from('mastery_history')
              .select('user_id, concept_id, mastery_prob, created_at')
              .in('concept_id', scopedConceptIds)
              .order('created_at', { ascending: true })
              .limit(1000)
            if (learnerIdFilter) q = q.eq('user_id', learnerIdFilter)
            return q
          })()
        : Promise.resolve({ data: [], error: null }),
      (() => {
        let q = db
          .from('playlist_instances')
          .select('id, user_id, target_concept_id, current_concept_id')
          .eq('course_id', courseId)
        if (learnerIdFilter) q = q.eq('user_id', learnerIdFilter)
        return q
      })(),
      assessmentIds.length > 0
        ? (() => {
            let q = db
              .from('assessment_attempts')
              .select('id, user_id, assessment_id, status, score, skipped_count, answered_count')
              .in('assessment_id', assessmentIds)
            if (learnerIdFilter) q = q.eq('user_id', learnerIdFilter)
            return q
          })()
        : Promise.resolve({ data: [], error: null }),
      scopedConceptIds.length > 0
        ? (() => {
            let q = db
              .from('aite_decisions')
              .select('id, user_id, concept_id, chosen_arm, routing_mode, propensity, created_at')
              .in('concept_id', scopedConceptIds)
              .order('created_at', { ascending: false })
              .limit(500)
            if (learnerIdFilter) q = q.eq('user_id', learnerIdFilter)
            return q
          })()
        : Promise.resolve({ data: [], error: null }),
      scopedConceptIds.length > 0
        ? (() => {
            let q = db
              .from('revision_schedules')
              .select('user_id, concept_id, interval_day, status')
              .in('concept_id', scopedConceptIds)
            if (learnerIdFilter) q = q.eq('user_id', learnerIdFilter)
            return q
          })()
        : Promise.resolve({ data: [], error: null }),
    ])

    if (masteryRes.error) throw masteryRes.error
    if (historyRes.error) throw historyRes.error
    if (playlistsRes.error) throw playlistsRes.error
    if (attemptsRes.error) throw attemptsRes.error
    if (decisionsRes.error) throw decisionsRes.error
    if (revisionsRes.error) throw revisionsRes.error

    const masteryRows = (masteryRes.data ?? []) as Array<{
      user_id: string
      concept_id: string
      mastery_prob: number
      status: string
      evidence_count: number
    }>
    const historyRows = (historyRes.data ?? []) as Array<{
      user_id: string
      concept_id: string
      mastery_prob: number
      created_at: string
    }>
    const playlistRows = (playlistsRes.data ?? []) as Array<{
      id: string
      user_id: string
      target_concept_id: string
      current_concept_id: string
    }>
    const attemptRows = (attemptsRes.data ?? []) as Array<{
      id: string
      user_id: string
      assessment_id: string
      status: string
      score: number | null
      skipped_count: number
      answered_count: number
    }>
    const decisionRows = (decisionsRes.data ?? []) as Array<{
      id: string
      user_id: string
      concept_id: string
      chosen_arm: string
      routing_mode: string
      propensity: number
      created_at: string
    }>
    const revisionRows = (revisionsRes.data ?? []) as Array<{
      user_id: string
      concept_id: string
      interval_day: number
      status: string
    }>

    // Load dependent transitions + outcomes in parallel
    const playlistIds = playlistRows.map((p) => p.id)
    const decisionIds = decisionRows.map((d) => d.id)
    const [transitionsRes, outcomesRes] = await Promise.all([
      playlistIds.length > 0
        ? db
            .from('playlist_transitions')
            .select('playlist_id, diagnosis_result, mastery_snapshot')
            .in('playlist_id', playlistIds)
            .not('diagnosis_result', 'is', null)
        : Promise.resolve({ data: [], error: null }),
      decisionIds.length > 0
        ? db
            .from('aite_outcomes')
            .select('decision_id, outcome_type, reward, pre_mastery, post_mastery, passed_threshold')
            .in('decision_id', decisionIds)
        : Promise.resolve({ data: [], error: null }),
    ])
    if (transitionsRes.error) throw transitionsRes.error
    if (outcomesRes.error) throw outcomesRes.error

    // Aggregate Concept Mastery & Distribution
    const distribution = { below40: 0, band40_69: 0, band70_84: 0, band85Plus: 0 }
    const masteryByConcept = new Map<string, typeof masteryRows>()
    const assessedUsers = new Set<string>()
    let masterySum = 0
    let confirmedCount = 0

    for (const row of masteryRows) {
      const p = Number(row.mastery_prob)
      assessedUsers.add(row.user_id)
      masterySum += p
      if (row.status === 'confirmed') confirmedCount += 1
      if (p < 0.4) distribution.below40 += 1
      else if (p < 0.7) distribution.band40_69 += 1
      else if (p < 0.85) distribution.band70_84 += 1
      else distribution.band85Plus += 1
      const list = masteryByConcept.get(row.concept_id) ?? []
      list.push(row)
      masteryByConcept.set(row.concept_id, list)
    }

    const conceptMastery = scopedConcepts.map((c) => {
      const rows = masteryByConcept.get(c.id) ?? []
      const avg =
        rows.length > 0
          ? round1((rows.reduce((s, r) => s + Number(r.mastery_prob), 0) / rows.length) * 100)
          : null
      return {
        conceptId: c.id,
        chapterId: c.chapter_id,
        chapterTitle: c.chapter_id ? chapterTitleMap.get(c.chapter_id) ?? c.chapter_id : null,
        title: c.title,
        learnerCount: rows.length,
        avgMasteryPct: avg,
        below70Count: rows.filter((r) => Number(r.mastery_prob) < 0.7).length,
        confirmedCount: rows.filter((r) => r.status === 'confirmed').length,
        needsRevisionCount: rows.filter((r) => r.status === 'needs_revision').length,
      }
    })

    // Aggregate Knowledge Gaps
    const playlistMap = new Map(playlistRows.map((p) => [p.id, p]))
    const gapBuckets = new Map<
      string,
      {
        diagnosisResult: string
        targetConceptId: string
        remediationConceptId: string
        transitionCount: number
        learners: Set<string>
        masterySum: number
        masteryCount: number
      }
    >()

    for (const tr of (transitionsRes.data ?? []) as Array<{
      playlist_id: string
      diagnosis_result: string
      mastery_snapshot: number | null
    }>) {
      const pl = playlistMap.get(tr.playlist_id)
      if (!pl) continue
      if (scopedConceptIds.length > 0 && !scopedConceptIds.includes(pl.target_concept_id)) continue
      const key = `${tr.diagnosis_result}|${pl.target_concept_id}|${pl.current_concept_id}`
      const bucket = gapBuckets.get(key) ?? {
        diagnosisResult: tr.diagnosis_result,
        targetConceptId: pl.target_concept_id,
        remediationConceptId: pl.current_concept_id,
        transitionCount: 0,
        learners: new Set<string>(),
        masterySum: 0,
        masteryCount: 0,
      }
      bucket.transitionCount += 1
      bucket.learners.add(pl.user_id)
      if (tr.mastery_snapshot !== null) {
        bucket.masterySum += Number(tr.mastery_snapshot)
        bucket.masteryCount += 1
      }
      gapBuckets.set(key, bucket)
    }

    const knowledgeGaps = Array.from(gapBuckets.values())
      .map((g) => ({
        diagnosisResult: g.diagnosisResult,
        targetConceptId: g.targetConceptId,
        targetConceptTitle: conceptTitleMap.get(g.targetConceptId) ?? g.targetConceptId,
        remediationConceptId: g.remediationConceptId,
        remediationConceptTitle:
          conceptTitleMap.get(g.remediationConceptId) ?? g.remediationConceptId,
        transitionCount: g.transitionCount,
        affectedLearners: g.learners.size,
        avgMasteryAtGapPct:
          g.masteryCount > 0 ? round1((g.masterySum / g.masteryCount) * 100) : null,
      }))
      .sort((a, b) => b.transitionCount - a.transitionCount)

    // Progression Timeline (grouped by UTC day)
    const timelineBuckets = new Map<string, { sum: number; count: number }>()
    for (const h of historyRows) {
      const day = String(h.created_at).slice(0, 10)
      const b = timelineBuckets.get(day) ?? { sum: 0, count: 0 }
      b.sum += Number(h.mastery_prob)
      b.count += 1
      timelineBuckets.set(day, b)
    }
    const progressionTimeline = Array.from(timelineBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-30)
      .map(([date, b]) => ({
        date,
        avgMasteryPct: round1((b.sum / b.count) * 100),
        observations: b.count,
      }))

    // Assessment Performance
    const attemptsByAssessment = new Map<string, typeof attemptRows>()
    for (const att of attemptRows) {
      const list = attemptsByAssessment.get(att.assessment_id) ?? []
      list.push(att)
      attemptsByAssessment.set(att.assessment_id, list)
    }
    const assessmentPerformance = assessmentRows.map((a) => {
      const rows = attemptsByAssessment.get(a.id) ?? []
      const submitted = rows.filter((r) => r.status === 'submitted')
      const scored = submitted.filter((r) => r.score !== null)
      const avgScorePct =
        scored.length > 0
          ? round1((scored.reduce((s, r) => s + Number(r.score), 0) / scored.length) * 100)
          : null
      return {
        assessmentId: a.id,
        title: a.title,
        category: a.category,
        phase: a.phase,
        totalAttempts: rows.length,
        submittedCount: submitted.length,
        avgScorePct,
        skippedResponses: rows.reduce((s, r) => s + Number(r.skipped_count ?? 0), 0),
      }
    })

    // Intervention Effectiveness
    const decisionMap = new Map(decisionRows.map((d) => [d.id, d]))
    const outcomeRows = (outcomesRes.data ?? []) as Array<{
      decision_id: string
      outcome_type: string
      reward: number
      pre_mastery: number
      post_mastery: number
      passed_threshold: boolean
    }>
    const outcomeByDecision = new Map<string, (typeof outcomeRows)[number]>()
    const armBuckets = new Map<
      string,
      {
        armId: string
        decisions: number
        outcomes: number
        rewardSum: number
        deltaSum: number
        passedCount: number
        propensitySum: number
      }
    >()

    for (const d of decisionRows) {
      const b = armBuckets.get(d.chosen_arm) ?? {
        armId: d.chosen_arm,
        decisions: 0,
        outcomes: 0,
        rewardSum: 0,
        deltaSum: 0,
        passedCount: 0,
        propensitySum: 0,
      }
      b.decisions += 1
      b.propensitySum += Number(d.propensity)
      armBuckets.set(d.chosen_arm, b)
    }

    for (const o of outcomeRows) {
      outcomeByDecision.set(o.decision_id, o)
      const d = decisionMap.get(o.decision_id)
      if (!d) continue
      const b = armBuckets.get(d.chosen_arm)
      if (!b) continue
      b.outcomes += 1
      b.rewardSum += Number(o.reward)
      b.deltaSum += Number(o.post_mastery) - Number(o.pre_mastery)
      if (o.passed_threshold) b.passedCount += 1
    }

    const interventions = Array.from(armBuckets.values())
      .map((b) => ({
        armId: b.armId,
        decisionCount: b.decisions,
        outcomeCount: b.outcomes,
        avgReward: b.outcomes > 0 ? round3(b.rewardSum / b.outcomes) : null,
        avgMasteryDeltaPct: b.outcomes > 0 ? round1((b.deltaSum / b.outcomes) * 100) : null,
        passRatePct: b.outcomes > 0 ? round1((b.passedCount / b.outcomes) * 100) : null,
        avgPropensity: b.decisions > 0 ? round3(b.propensitySum / b.decisions) : null,
      }))
      .sort((a, b) => b.decisionCount - a.decisionCount)

    // Revision Adherence across Day 1, 3, 5, 7, 14
    const revIntervals = [1, 3, 5, 7, 14]
    const revisionAdherence = revIntervals.map((day) => {
      const rows = revisionRows.filter((r) => Number(r.interval_day) === day)
      const completed = rows.filter((r) => r.status === 'completed').length
      const missed = rows.filter((r) => r.status === 'missed').length
      const due = rows.filter((r) => r.status === 'due').length
      const denom = completed + missed
      return {
        intervalDay: day,
        scheduledCount: rows.length,
        completedCount: completed,
        missedCount: missed,
        dueCount: due,
        adherenceRatePct: denom > 0 ? round1((completed / denom) * 100) : null,
      }
    })

    const learnerNameMap = new Map(learners.map((l) => [l.id, l.name]))
    const recentDecisions = decisionRows.slice(0, 15).map((d) => {
      const o = outcomeByDecision.get(d.id)
      return {
        id: d.id,
        learnerName: learnerNameMap.get(d.user_id) ?? d.user_id.slice(0, 8),
        conceptTitle: conceptTitleMap.get(d.concept_id) ?? d.concept_id,
        armId: d.chosen_arm,
        routingMode: d.routing_mode,
        propensity: round3(Number(d.propensity)),
        outcomeType: o?.outcome_type ?? null,
        deltaPct: o ? round1((Number(o.post_mastery) - Number(o.pre_mastery)) * 100) : null,
        passed: o ? Boolean(o.passed_threshold) : null,
        createdAt: d.created_at,
      }
    })

    return NextResponse.json({
      selectedCourse: activeCourse,
      filters: {
        courseId,
        chapterId: chapterIdFilter || null,
        conceptId: conceptIdFilter || null,
        learnerId: learnerIdFilter || null,
      },
      filterOptions: {
        courses: authorizedCourses,
        chapters: chapters.map((ch) => ({ id: ch.id, seqOrder: ch.seq_order, title: ch.title })),
        concepts: allConcepts.map((co) => ({
          id: co.id,
          chapterId: co.chapter_id,
          title: co.title,
        })),
        learners: learners.map((l) => ({ id: l.id, name: l.name })),
      },
      kpis: {
        enrolledStudents: memberIds.length,
        assessedLearners: assessedUsers.size,
        averageMasteryPct:
          masteryRows.length > 0 ? round1((masterySum / masteryRows.length) * 100) : null,
        confirmedCount,
        knowledgeGapCount: knowledgeGaps.length,
        dueRevisionCount: revisionRows.filter((r) => r.status === 'due').length,
      },
      distribution,
      conceptMastery,
      knowledgeGaps,
      progressionTimeline,
      assessmentPerformance,
      interventions,
      revisionAdherence,
      recentDecisions,
      generatedAt: new Date().toISOString(),
    })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/faculty/analytics] Failed:', err)
    return NextResponse.json(
      { error: 'Failed to load faculty analytics.' },
      { status: 500 }
    )
  }
}
