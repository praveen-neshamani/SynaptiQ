import type { MasteryEstimateInput, MasteryEstimateOutput } from '@/lib/mastery/types'

export class AuraEngineError extends Error {
  statusCode: number
  constructor(message: string, statusCode = 503) {
    super(message)
    this.name = 'AuraEngineError'
    this.statusCode = statusCode
  }
}

/**
 * Calls the standalone stateless FastAPI engine (`services/aura-engine`).
 * Fails loudly with HTTP 503 if unconfigured, unreachable, or returning an error.
 * Persisted learner responses remain safe in PostgreSQL.
 */
export async function estimateMastery(
  input: MasteryEstimateInput
): Promise<MasteryEstimateOutput> {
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
    const res = await fetch(`${baseUrl}/internal/v1/mastery/estimate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        user_id: input.userId,
        concept_id: input.conceptId,
        prior_prob: input.priorProb,
        prior_evidence_count: input.priorEvidenceCount,
        current_status: input.currentStatus,
        last_evidence_at: input.lastEvidenceAt,
        response_status: input.responseStatus,
        is_correct: input.isCorrect,
        difficulty: input.difficulty,
        hints_nudge_count: input.hintsNudgeCount,
        hints_reveal_count: input.hintsRevealCount,
        response_time_ms: input.responseTimeMs,
        expected_time_sec: input.expectedTimeSec,
        confidence_pre: input.confidencePre,
        decay_lambda: input.decayLambda,
        is_confirmation_pass: Boolean(input.isConfirmationPass),
        retained_on_revision: Boolean(input.retainedOnRevision),
        model_version: input.modelVersion || 'bayes-v1-proposed',
      }),
      signal: controller.signal,
    })

    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new AuraEngineError(
        `FastAPI engine error (${res.status}): ${detail.slice(0, 200) || 'unavailable'}`,
        res.status === 401 || res.status === 403 ? 502 : 503
      )
    }

    const d = await res.json()
    return {
      source: 'fastapi',
      userId: d.user_id,
      conceptId: d.concept_id,
      priorProb: d.prior_prob,
      decayedPriorProb: d.decayed_prior_prob,
      posteriorProb: d.posterior_prob,
      status: d.status,
      evidenceWeight: d.evidence_weight,
      hintFactor: d.hint_factor,
      rapidGuessFlagged: Boolean(d.rapid_guess_flagged),
      direction: d.direction,
      calibrationFlag: d.calibration_flag,
      eligibleForConfirmation: Boolean(d.eligible_for_confirmation),
      elapsedDays: d.elapsed_days,
      modelVersion: d.model_version,
      rationale: d.rationale,
    }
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
