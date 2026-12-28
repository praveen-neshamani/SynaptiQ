import { getAuraAdmin } from '@/lib/supabase/aura-admin'
import { estimateMastery } from '@/lib/mastery/estimator'
import type { MasteryStatus } from '@/lib/mastery/types'

export async function getLearnerMastery(params: {
  userId: string
  conceptId?: string | null
}) {
  const db = getAuraAdmin()

  let query = db
    .from('learner_concept_mastery')
    .select(
      'user_id, concept_id, mastery_prob, status, evidence_count, model_version, last_evidence_at, confirmed_at, next_revision_at, updated_at'
    )
    .eq('user_id', params.userId)
    .order('updated_at', { ascending: false })

  if (params.conceptId) {
    query = query.eq('concept_id', params.conceptId)
  }

  const { data: mastery, error } = await query
  if (error) throw error

  let history: unknown[] = []
  if (params.conceptId) {
    const { data: histRows, error: hErr } = await db
      .from('mastery_history')
      .select('id, concept_id, mastery_prob, status, trigger_reason, evidence_id, model_version, created_at')
      .eq('user_id', params.userId)
      .eq('concept_id', params.conceptId)
      .order('created_at', { ascending: false })
      .limit(30)
    if (hErr) throw hErr
    history = histRows ?? []
  }

  return { mastery: mastery ?? [], history }
}

/**
 * Computes and persists mastery strictly from a server-saved `question_responses` row.
 * Deduplicated via UNIQUE (source_type, source_id, concept_id) on `aura.mastery_evidence`.
 */
export async function updateMasteryFromPersistedResponse(params: {
  userId: string
  responseId: string
}) {
  const db = getAuraAdmin()

  const { data: resp, error: rErr } = await db
    .from('question_responses')
    .select(
      'id, user_id, question_id, concept_id, status, is_correct, confidence_pre, response_time_ms, hints_nudge_count, hints_reveal_count'
    )
    .eq('id', params.responseId)
    .maybeSingle()

  if (rErr) throw rErr
  if (!resp || resp.user_id !== params.userId) {
    return { errorStatus: 404 as const, error: 'Persisted response not found.' }
  }
  if (!resp.concept_id) {
    return { errorStatus: 400 as const, error: 'Response has no mapped concept.' }
  }

  // Deduplication check: prevent double-counting correlated/replayed evidence.
  const { data: existingEv } = await db
    .from('mastery_evidence')
    .select('id, prior_prob, posterior_prob, evidence_weight, direction, model_version, created_at')
    .eq('source_type', 'question_response')
    .eq('source_id', resp.id)
    .eq('concept_id', resp.concept_id)
    .maybeSingle()

  if (existingEv) {
    return { duplicate: true, evidence: existingEv }
  }

  const [qRes, cRes, mRes] = await Promise.all([
    db
      .from('question_bank')
      .select('difficulty, expected_time_sec')
      .eq('id', resp.question_id)
      .maybeSingle(),
    db
      .from('concepts')
      .select('decay_lambda')
      .eq('id', resp.concept_id)
      .maybeSingle(),
    db
      .from('learner_concept_mastery')
      .select('mastery_prob, status, evidence_count, last_evidence_at')
      .eq('user_id', params.userId)
      .eq('concept_id', resp.concept_id)
      .maybeSingle(),
  ])

  if (qRes.error) throw qRes.error
  if (cRes.error) throw cRes.error
  if (mRes.error) throw mRes.error

  const estimate = await estimateMastery({
    userId: params.userId,
    conceptId: resp.concept_id,
    priorProb: mRes.data ? Number(mRes.data.mastery_prob) : 0.2,
    priorEvidenceCount: mRes.data ? Number(mRes.data.evidence_count) : 0,
    currentStatus: (mRes.data?.status ?? 'unseen') as MasteryStatus,
    lastEvidenceAt: mRes.data?.last_evidence_at ?? null,
    responseStatus: resp.status,
    isCorrect: resp.is_correct,
    difficulty: (qRes.data?.difficulty ?? 'medium') as 'easy' | 'medium' | 'hard',
    hintsNudgeCount: Number(resp.hints_nudge_count ?? 0),
    hintsRevealCount: Number(resp.hints_reveal_count ?? 0),
    responseTimeMs: resp.response_time_ms ?? null,
    expectedTimeSec: Number(qRes.data?.expected_time_sec ?? 60),
    confidencePre: resp.confidence_pre !== null ? Number(resp.confidence_pre) : null,
    decayLambda: cRes.data?.decay_lambda !== null ? Number(cRes.data?.decay_lambda) : null,
  })

  // Append-only evidence row
  const { data: evRow, error: evErr } = await db
    .from('mastery_evidence')
    .insert({
      user_id: params.userId,
      concept_id: resp.concept_id,
      source_type: 'question_response',
      source_id: resp.id,
      evidence_weight: estimate.evidenceWeight,
      direction: estimate.direction,
      prior_prob: estimate.decayedPriorProb,
      posterior_prob: estimate.posteriorProb,
      model_version: estimate.modelVersion,
      details: {
        source: estimate.source,
        hint_factor: estimate.hintFactor,
        rapid_guess_flagged: estimate.rapidGuessFlagged,
        calibration_flag: estimate.calibrationFlag,
        elapsed_days: estimate.elapsedDays,
        rationale: estimate.rationale,
      },
    })
    .select('id, prior_prob, posterior_prob, evidence_weight, direction, model_version, created_at')
    .single()

  if (evErr) throw evErr

  const nextCount =
    (mRes.data ? Number(mRes.data.evidence_count) : 0) +
    (resp.status === 'answered' ? 1 : 0)

  const { error: upErr } = await db.from('learner_concept_mastery').upsert(
    {
      user_id: params.userId,
      concept_id: resp.concept_id,
      mastery_prob: estimate.posteriorProb,
      status: estimate.status,
      evidence_count: nextCount,
      model_version: estimate.modelVersion,
      last_evidence_at:
        resp.status === 'answered'
          ? new Date().toISOString()
          : (mRes.data?.last_evidence_at ?? null),
    },
    { onConflict: 'user_id,concept_id' }
  )
  if (upErr) throw upErr

  const { error: hErr } = await db.from('mastery_history').insert({
    user_id: params.userId,
    concept_id: resp.concept_id,
    mastery_prob: estimate.posteriorProb,
    status: estimate.status,
    trigger_reason: resp.status === 'skipped' ? 'question_skipped' : 'question_response',
    evidence_id: evRow.id,
    model_version: estimate.modelVersion,
  })
  if (hErr) throw hErr

  return { duplicate: false, estimate, evidence: evRow }
}
