import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { selectAndPersistIntervention } from '@/lib/aite/server'
import { parseRuntimeSignals } from '@/lib/tools/server'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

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

  const conceptId = typeof body.conceptId === 'string' ? body.conceptId.trim() : ''
  const playlistId =
    typeof body.playlistId === 'string' && body.playlistId.trim() ? body.playlistId.trim() : null
  const sessionId =
    typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim() : null
  const idempotencyKey =
    typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 128)
      : null

  if (!conceptId) {
    return NextResponse.json({ error: 'conceptId is required.' }, { status: 400 })
  }

  const rawSignals =
    body.runtimeSignals && typeof body.runtimeSignals === 'object'
      ? (body.runtimeSignals as Record<string, unknown>)
      : {}

  try {
    const decision = await selectAndPersistIntervention({
      userId: user.id, // derived strictly from authenticated session
      conceptId,
      playlistId,
      sessionId,
      idempotencyKey,
      runtimeSignals: parseRuntimeSignals(rawSignals),
    })

    return NextResponse.json(decision, { status: decision.duplicate ? 200 : 201 })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('[api/v1/interventions] Failed:', err)
    return NextResponse.json({ error: 'Failed to select intervention.' }, { status: 500 })
  }
}
