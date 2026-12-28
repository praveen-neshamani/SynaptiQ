import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { checkRateLimit } from '@/lib/api/rate-limit'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'
import {
  assertToolHardEligible,
  loadGroundingContext,
  openTutorStream,
  parseRuntimeSignals,
  requestTutorReply,
} from '@/lib/tools/server'

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireAuth()
  if (error) return error

  if (!checkRateLimit(`${user.id}:tutor`, 30, 60_000)) {
    return NextResponse.json({ error: 'Too many tutor requests. Please wait.' }, { status: 429 })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const conceptId = typeof body.conceptId === 'string' ? body.conceptId.trim() : ''
  const message = typeof body.message === 'string' ? body.message.trim() : ''
  const mode = body.mode === 'hint' ? 'hint' : body.mode === undefined ? 'chat' : null
  const stream = body.stream === true

  if (!conceptId) {
    return NextResponse.json({ error: 'conceptId is required.' }, { status: 400 })
  }
  if (!message || message.length > 2000) {
    return NextResponse.json(
      { error: 'message must be 1-2000 characters.' },
      { status: 400 }
    )
  }
  if (mode === null) {
    return NextResponse.json({ error: 'mode must be "chat" or "hint".' }, { status: 400 })
  }

  let history: Array<{ role: 'learner' | 'tutor'; content: string }> = []
  if (body.history !== undefined) {
    if (!Array.isArray(body.history) || body.history.length > 10) {
      return NextResponse.json(
        { error: 'history must be an array of at most 10 turns.' },
        { status: 400 }
      )
    }
    for (const turn of body.history) {
      if (typeof turn !== 'object' || turn === null) {
        return NextResponse.json({ error: 'Invalid history turn.' }, { status: 400 })
      }
      const role = (turn as Record<string, unknown>).role
      const content = (turn as Record<string, unknown>).content
      if (
        (role !== 'learner' && role !== 'tutor') ||
        typeof content !== 'string' ||
        !content.trim() ||
        content.length > 1500
      ) {
        return NextResponse.json({ error: 'Invalid history turn.' }, { status: 400 })
      }
      history.push({ role, content: content.trim() })
    }
  }

  try {
    await assertToolHardEligible({
      userId: user.id,
      conceptId,
      tool: 'ai_tutor',
      runtimeSignals: parseRuntimeSignals(body.runtimeSignals),
    })

    const grounding = await loadGroundingContext(conceptId)
    const payload = {
      concept_id: grounding.concept.id,
      concept_title: grounding.concept.title,
      concept_description: grounding.concept.description,
      objectives: grounding.objectives,
      context_chunks: grounding.chunks,
      learner_message: message,
      history,
      mode,
    }

    if (stream) {
      const upstream = await openTutorStream(payload)
      return new Response(upstream.body, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        },
      })
    }

    const reply = await requestTutorReply(payload)
    return NextResponse.json(reply)
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('[api/v1/tutor] Failed:', err)
    return NextResponse.json({ error: 'Failed to generate tutor response.' }, { status: 500 })
  }
}
