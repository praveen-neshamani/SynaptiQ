import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { updateMasteryFromPersistedResponse } from '@/lib/mastery/server'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireAuth()
  if (error) return error

  let body: { responseId?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const responseId = typeof body.responseId === 'string' ? body.responseId.trim() : ''
  if (!responseId) {
    return NextResponse.json({ error: 'responseId is required.' }, { status: 400 })
  }

  try {
    const result = await updateMasteryFromPersistedResponse({
      userId: user.id,
      responseId,
    })
    if ('errorStatus' in result && result.errorStatus) {
      return NextResponse.json({ error: result.error }, { status: result.errorStatus })
    }
    return NextResponse.json(result, { status: result.duplicate ? 200 : 201 })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('[api/v1/mastery/recompute] Failed:', err)
    return NextResponse.json({ error: 'Failed to recompute mastery.' }, { status: 500 })
  }
}
