import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { checkRateLimit } from '@/lib/api/rate-limit'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'
import {
  assertToolHardEligible,
  loadGroundingContext,
  parseRuntimeSignals,
  requestFeynmanEvaluation,
} from '@/lib/tools/server'

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireAuth()
  if (error) return error

  if (!checkRateLimit(`${user.id}:feynman`, 20, 60_000)) {
    return NextResponse.json({ error: 'Too many Feynman requests.' }, { status: 429 })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const conceptId = typeof body.conceptId === 'string' ? body.conceptId.trim() : ''
  const explanation = typeof body.explanation === 'string' ? body.explanation.trim() : ''
  if (!conceptId) {
    return NextResponse.json({ error: 'conceptId is required.' }, { status: 400 })
  }
  if (!explanation || explanation.length > 4000) {
    return NextResponse.json(
      { error: 'explanation must be 1-4000 characters.' },
      { status: 400 }
    )
  }

  try {
    await assertToolHardEligible({
      userId: user.id,
      conceptId,
      tool: 'feynman',
      runtimeSignals: parseRuntimeSignals(body.runtimeSignals),
    })

    const grounding = await loadGroundingContext(conceptId)
    const evaluation = await requestFeynmanEvaluation({
      concept_id: grounding.concept.id,
      concept_title: grounding.concept.title,
      concept_description: grounding.concept.description,
      objectives: grounding.objectives,
      context_chunks: grounding.chunks,
      explanation,
    })
    return NextResponse.json(evaluation)
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('[api/v1/feynman] Failed:', err)
    return NextResponse.json({ error: 'Failed to evaluate Feynman explanation.' }, { status: 500 })
  }
}
