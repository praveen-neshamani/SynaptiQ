import { getAuraAdmin } from '@/lib/supabase/aura-admin'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { loadActiveAiteConfig } from '@/lib/aite/config'
import {
  deriveToolResourceFlags,
  loadApprovedResources,
  selectApprovedResourceForTool,
} from '@/lib/tools/server'
import type { RuntimeSignals } from '@/lib/tools/types'
import type { AiteOutcomeResult, AiteSelectResult, ArmId, OutcomeType } from '@/lib/aite/types'

function getEngineConnection() {
  const baseUrl = process.env.AURA_ENGINE_URL?.trim().replace(/\/+$/, '')
  if (!baseUrl) {
    throw new AuraEngineError(
      'FastAPI engine is not configured (missing AURA_ENGINE_URL).',
      503
    )
  }
  const secret = process.env.AURA_ENGINE_SECRET?.trim()
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (secret) headers.Authorization = `Bearer ${secret}`
  return { baseUrl, headers }
}

async function callEngine<T>(path: string, body: unknown): Promise<T> {
  const { baseUrl, headers } = getEngineConnection()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new AuraEngineError(
        `FastAPI AITE error (${res.status}): ${detail.slice(0, 200) || 'unavailable'}`,
        res.status === 401 || res.status === 403 ? 502 : 503
      )
    }
    return (await res.json()) as T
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

export async function selectAndPersistIntervention(params: {
  userId: string
  conceptId: string
  playlistId?: string | null
  sessionId?: string | null
  idempotencyKey?: string | null
  runtimeSignals?: RuntimeSignals
}): Promise<AiteSelectResult> {
  const db = getAuraAdmin()

  // Idempotency replay check: return originally persisted decision
  if (params.idempotencyKey) {
    const { data: existing } = await db
      .from('aite_decisions')
      .select(
        'id, model_version, routing_mode, chosen_arm, eligible_arms, propensity, resource_id, context_x, ucb_scores'
      )
      .eq('idempotency_key', params.idempotencyKey)
      .eq('user_id', params.userId)
      .maybeSingle()

    if (existing) {
      return {
        decisionId: existing.id,
        duplicate: true,
        modelVersion: existing.model_version,
        routingMode: existing.routing_mode,
        chosenArm: existing.chosen_arm,
        eligibleArms: existing.eligible_arms,
        propensity: Number(existing.propensity),
        resourceId: existing.resource_id ?? null,
        contextFeatures: (existing.context_x ?? {}) as Record<string, number>,
        ucbScores: (existing.ucb_scores ?? {}) as Record<string, number>,
        fatiguePenalties: {},
        tierDetails: {},
        reason: 'Replayed existing idempotent decision.',
      }
    }
  }

  const config = await loadActiveAiteConfig()

  const [conceptRes, masteryRes, armsRes, statesRes, recentRes, resources] =
    await Promise.all([
      db
        .from('concepts')
        .select('id, concept_is_code, concept_is_abstract')
        .eq('id', params.conceptId)
        .maybeSingle(),
      db
        .from('learner_concept_mastery')
        .select('mastery_prob, evidence_count, status')
        .eq('user_id', params.userId)
        .eq('concept_id', params.conceptId)
        .maybeSingle(),
      db
        .from('aite_interventions')
        .select('arm_id, is_passive, min_mastery, max_mastery, requires_code, requires_audio, requires_mic')
        .eq('is_active', true),
      db
        .from('aite_linucb_state')
        .select('arm_id, obs_count, reward_sum, a_matrix, b_vector')
        .eq('model_version', config.model_version)
        .eq('concept_id', params.conceptId),
      db
        .from('aite_decisions')
        .select('chosen_arm')
        .eq('user_id', params.userId)
        .eq('concept_id', params.conceptId)
        .order('created_at', { ascending: false })
        .limit(8),
      loadApprovedResources(params.conceptId),
    ])

  if (conceptRes.error) throw conceptRes.error
  if (!conceptRes.data) {
    throw new AuraEngineError(`Concept not found: ${params.conceptId}`, 404)
  }
  if (masteryRes.error) throw masteryRes.error
  if (armsRes.error) throw armsRes.error
  if (statesRes.error) throw statesRes.error
  if (recentRes.error) throw recentRes.error

  const recentArms = (recentRes.data ?? []).map((r: any) => r.chosen_arm as ArmId)
  const masteryProb = masteryRes.data ? Number(masteryRes.data.mastery_prob) : 0.2
  const evidenceCount = masteryRes.data ? Number(masteryRes.data.evidence_count) : 0
  const masteryStatus = masteryRes.data?.status ?? 'unseen'
  const flags = deriveToolResourceFlags(resources)
  const hasSeenConcept =
    evidenceCount > 0 || recentArms.length > 0 || masteryStatus !== 'unseen'
  const sig = params.runtimeSignals ?? {}
  const aiConfigured = Boolean(process.env.OPENROUTER_API_KEY?.trim())
  const judge0Configured = Boolean(process.env.JUDGE0_API_URL?.trim())

  const enginePayload = {
    user_id: params.userId,
    concept_id: params.conceptId,
    config,
    context: {
      mastery: masteryProb,
      calibration_gap: sig.calibrationGap ?? 0,
      error_streak: sig.errorStreak ?? 0,
      hint_ratio: sig.hintRatio ?? 0,
      norm_response_time: sig.normResponseTime ?? 0.5,
      concept_is_code: Boolean(conceptRes.data.concept_is_code),
      concept_is_abstract: Boolean(conceptRes.data.concept_is_abstract),
      session_turns: recentArms.length + 1,
      audio_capability: sig.audioCapability ?? true,
      mic_capability: sig.micCapability ?? false,
      has_seen_concept: hasSeenConcept,
      has_visual_model: flags.has_visual_model,
      has_flashcards: flags.has_flashcards,
      has_quest_content: flags.has_quest_content,
      has_worked_trace: flags.has_worked_trace,
      has_code_artifact: flags.has_code_artifact,
      has_debug_code_artifact: flags.has_debug_code_artifact,
      has_safe_execution: judge0Configured,
      has_audio_asset: flags.has_audio_asset,
      has_text_asset: flags.has_text_asset,
      has_text_questions: flags.has_text_questions,
      ai_tutor_available: aiConfigured,
      nlp_ready: aiConfigured,
      bandwidth_ok: sig.bandwidthOk ?? true,
      active_coding: Boolean(sig.activeCoding),
      high_frustration: Boolean(sig.highFrustration),
      strict_exam_mode: Boolean(sig.strictExamMode),
      reading_fatigue: Boolean(sig.readingFatigue),
      repeated_bounce: Boolean(sig.repeatedBounce),
      low_confidence_dip: Boolean(sig.lowConfidenceDip),
      mandatory_retry_arm: sig.mandatoryRetryArm ?? null,
      recent_arms: recentArms,
    },
    arms: (armsRes.data ?? []).map((a: any) => ({
      arm_id: a.arm_id,
      is_passive: Boolean(a.is_passive),
      min_mastery: Number(a.min_mastery),
      max_mastery: a.max_mastery !== null ? Number(a.max_mastery) : null,
      requires_code: Boolean(a.requires_code),
      requires_audio: Boolean(a.requires_audio),
      requires_mic: Boolean(a.requires_mic),
    })),
    arm_states: (statesRes.data ?? []).map((s: any) => ({
      arm_id: s.arm_id,
      obs_count: Number(s.obs_count),
      reward_sum: Number(s.reward_sum),
      a_matrix: s.a_matrix,
      b_vector: s.b_vector,
      warm_prior: 0,
    })),
  }

  // Strictly FastAPI — no fallback
  const decision = await callEngine<any>('/internal/v1/aite/select', enginePayload)
  const chosenResourceId = selectApprovedResourceForTool(resources, decision.chosen_arm)

  // Persist append-only decision BEFORE returning it to the client
  const { data: inserted, error: insErr } = await db
    .from('aite_decisions')
    .insert({
      user_id: params.userId,
      concept_id: params.conceptId,
      playlist_id: params.playlistId ?? null,
      session_id: params.sessionId ?? null,
      model_version: decision.model_version,
      routing_mode: decision.routing_mode,
      session_turn: recentArms.length + 1,
      context_x: {
        vector: decision.context_x,
        features: decision.context_features,
      },
      eligible_arms: decision.eligible_arms,
      chosen_arm: decision.chosen_arm,
      resource_id: chosenResourceId,
      propensity: decision.propensity,
      ucb_scores: {
        scores: decision.ucb_scores,
        fatigue_penalties: decision.fatigue_penalties,
        tier_details: decision.tier_details,
      },
      idempotency_key: params.idempotencyKey ?? null,
    })
    .select('id')
    .single()

  if (insErr) throw insErr

  // Persist full deterministic eligibility/veto logs
  const eligRows = (decision.eligibility_logs ?? []).map((e: any) => ({
    decision_id: inserted.id,
    user_id: params.userId,
    concept_id: params.conceptId,
    arm_id: e.arm_id,
    is_eligible: Boolean(e.is_eligible),
    veto_reason: e.veto_reason ?? null,
    context: decision.context_features,
  }))
  if (eligRows.length > 0) {
    const { error: elErr } = await db.from('aite_eligibility_logs').insert(eligRows)
    if (elErr) throw elErr
  }

  return {
    decisionId: inserted.id,
    duplicate: false,
    modelVersion: decision.model_version,
    routingMode: decision.routing_mode,
    chosenArm: decision.chosen_arm,
    eligibleArms: decision.eligible_arms,
    propensity: Number(decision.propensity),
    resourceId: chosenResourceId,
    contextFeatures: decision.context_features,
    ucbScores: decision.ucb_scores,
    fatiguePenalties: decision.fatigue_penalties,
    tierDetails: decision.tier_details,
    reason: decision.reason,
  }
}

async function applyBanditUpdateAndAudit(params: {
  userId: string
  outcomeId: string
  modelVersion: string
  conceptId: string
  armId: ArmId
  contextVector: number[]
  reward: number
  outcomeType: OutcomeType
}) {
  const db = getAuraAdmin()
  const config = await loadActiveAiteConfig()

  const { data: stateRow, error: sErr } = await db
    .from('aite_linucb_state')
    .select('obs_count, reward_sum, a_matrix, b_vector')
    .eq('model_version', params.modelVersion)
    .eq('concept_id', params.conceptId)
    .eq('arm_id', params.armId)
    .maybeSingle()
  if (sErr) throw sErr

  const updated = await callEngine<any>('/internal/v1/aite/update', {
    config: { ...config, model_version: params.modelVersion },
    arm_id: params.armId,
    context_x: params.contextVector,
    reward: params.reward,
    outcome_type: params.outcomeType,
    obs_count: stateRow ? Number(stateRow.obs_count) : 0,
    reward_sum: stateRow ? Number(stateRow.reward_sum) : 0,
    a_matrix: stateRow?.a_matrix ?? null,
    b_vector: stateRow?.b_vector ?? null,
  })

  const { error: upErr } = await db.from('aite_linucb_state').upsert(
    {
      model_version: params.modelVersion,
      concept_id: params.conceptId,
      arm_id: params.armId,
      obs_count: updated.obs_count,
      reward_sum: updated.reward_sum,
      a_matrix: updated.a_matrix,
      b_vector: updated.b_vector,
    },
    { onConflict: 'model_version,concept_id,arm_id' }
  )
  if (upErr) throw upErr

  // Append-only completion marker so retries recover pending updates without double-counting
  const { error: audErr } = await db.from('system_audit_logs').insert({
    actor_id: params.userId,
    action: 'aite_linucb_updated',
    entity_type: 'aite_outcome',
    entity_id: params.outcomeId,
    metadata: {
      model_version: params.modelVersion,
      concept_id: params.conceptId,
      arm_id: params.armId,
      obs_count: updated.obs_count,
      applied_reward: updated.applied_reward,
    },
  })
  if (audErr) throw audErr
}

/**
 * Idempotent, recoverable outcome recording (zero schema change):
 *   1. Persist `aura.aite_outcomes` FIRST (never lose reward event).
 *   2. Update LinUCB strictly via FastAPI + record `aite_linucb_updated` audit log.
 *   3. On replay with same idempotencyKey:
 *        - If audit marker exists -> return duplicate=true, no double-update.
 *        - If audit marker missing (previous FastAPI outage) -> recover update cleanly!
 */
export async function recordInterventionOutcome(params: {
  userId: string
  decisionId: string
  outcomeType: OutcomeType
  preMastery?: number | null
  postMastery?: number | null
  reward: number
  attemptId?: string | null
  passedThreshold?: boolean | null
  idempotencyKey: string
  details?: Record<string, unknown>
}): Promise<AiteOutcomeResult> {
  const db = getAuraAdmin()

  // Verify decision ownership
  const { data: decision, error: dErr } = await db
    .from('aite_decisions')
    .select('id, user_id, concept_id, model_version, chosen_arm, context_x')
    .eq('id', params.decisionId)
    .maybeSingle()

  if (dErr) throw dErr
  if (!decision || decision.user_id !== params.userId) {
    throw new AuraEngineError('Decision not found.', 404)
  }

  const contextVector = Array.isArray((decision.context_x as any)?.vector)
    ? ((decision.context_x as any).vector as number[])
    : null

  if (!contextVector || contextVector.length !== 10) {
    throw new AuraEngineError('Decision context vector is missing or invalid.', 422)
  }

  // Step 1: Check existing outcome by idempotency_key (or persist new row FIRST)
  const { data: existingOutcome } = await db
    .from('aite_outcomes')
    .select('id, decision_id, outcome_type, reward')
    .eq('idempotency_key', params.idempotencyKey)
    .eq('user_id', params.userId)
    .maybeSingle()

  let outcomeRow = existingOutcome
  let isReplay = Boolean(existingOutcome)

  if (!outcomeRow) {
    const { data: inserted, error: insErr } = await db
      .from('aite_outcomes')
      .insert({
        decision_id: decision.id,
        user_id: params.userId,
        concept_id: decision.concept_id,
        outcome_type: params.outcomeType,
        pre_mastery: params.preMastery ?? null,
        post_mastery: params.postMastery ?? null,
        reward: params.reward,
        attempt_id: params.attemptId ?? null,
        passed_threshold: params.passedThreshold ?? null,
        idempotency_key: params.idempotencyKey,
        details: params.details ?? {},
      })
      .select('id, decision_id, outcome_type, reward')
      .single()

    if (insErr) throw insErr
    outcomeRow = inserted
  } else {
    // Check whether LinUCB update already completed for this outcome
    const { data: audit } = await db
      .from('system_audit_logs')
      .select('id')
      .eq('action', 'aite_linucb_updated')
      .eq('entity_type', 'aite_outcome')
      .eq('entity_id', outcomeRow.id)
      .limit(1)
      .maybeSingle()

    if (audit) {
      return {
        outcomeId: outcomeRow.id,
        decisionId: outcomeRow.decision_id,
        duplicate: true,
        recovered: false,
        banditUpdated: true,
        reward: Number(outcomeRow.reward),
        outcomeType: outcomeRow.outcome_type as OutcomeType,
      }
    }
  }

  // Step 2: Update LinUCB strictly via FastAPI (outcome already safely persisted!)
  await applyBanditUpdateAndAudit({
    userId: params.userId,
    outcomeId: outcomeRow.id,
    modelVersion: decision.model_version,
    conceptId: decision.concept_id,
    armId: decision.chosen_arm as ArmId,
    contextVector,
    reward: Number(outcomeRow.reward),
    outcomeType: outcomeRow.outcome_type as OutcomeType,
  })

  return {
    outcomeId: outcomeRow.id,
    decisionId: outcomeRow.decision_id,
    duplicate: isReplay,
    recovered: isReplay,
    banditUpdated: true,
    reward: Number(outcomeRow.reward),
    outcomeType: outcomeRow.outcome_type as OutcomeType,
  }
}
