import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { recordInterventionOutcome } from '@/lib/aite/server'
import type { OutcomeType } from '@/lib/aite/types'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

const VALID_OUTCOME_TYPES: OutcomeType[] = ['immediate', 'delayed', 'abandoned', 'rapid_skip']

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireAuth()
  if (error) return error

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const decisionId = typeof body.decisionId === 'string' ? body.decisionId.trim() : ''
  const idempotencyKey =
    typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim().slice(0, 128) : ''
  const outcomeType = body.outcomeType as OutcomeType
  const reward = typeof body.reward === 'number' && Number.isFinite(body.reward) ? body.reward : null

  if (!decisionId || !idempotencyKey || !VALID_OUTCOME_TYPES.includes(outcomeType) || reward === null) {
    return NextResponse.json(
      {
        error:
          'decisionId, idempotencyKey, valid outcomeType (immediate|delayed|abandoned|rapid_skip), and numeric reward are required.',
      },
      { status: 400 }
    )
  }

  if (reward < -2 || reward > 2) {
    return NextResponse.json({ error: 'reward must be within [-2, 2].' }, { status: 400 })
  }

  const preMastery =
    typeof body.preMastery === 'number' && body.preMastery >= 0 && body.preMastery <= 1
      ? body.preMastery
      : null
  const postMastery =
    typeof body.postMastery === 'number' && body.postMastery >= 0 && body.postMastery <= 1
      ? body.postMastery
      : null
  const attemptId =
    typeof body.attemptId === 'string' && body.attemptId.trim() ? body.attemptId.trim() : null
  const passedThreshold =
    typeof body.passedThreshold === 'boolean' ? body.passedThreshold : null
  const details =
    body.details && typeof body.details === 'object'
      ? (body.details as Record<string, unknown>)
      : undefined

  try {
    const result = await recordInterventionOutcome({
      userId: user.id, // derived strictly from authenticated session
      decisionId,
      outcomeType,
      preMastery,
      postMastery,
      reward,
      attemptId,
      passedThreshold,
      idempotencyKey,
      details,
    })

    return NextResponse.json(result, { status: result.duplicate ? 200 : 201 })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json(
        { error: err.message, recoverableWithSameIdempotencyKey: true },
        { status: err.statusCode }
      )
    }
    console.error('[api/v1/interventions/outcome] Failed:', err)
    return NextResponse.json(
      { error: 'Failed to record intervention outcome.', recoverableWithSameIdempotencyKey: true },
      { status: 500 }
    )
  }
}
