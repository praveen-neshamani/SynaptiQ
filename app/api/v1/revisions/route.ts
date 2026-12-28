import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { completeRevision, listRevisionsForUser } from '@/lib/playlist/server'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function GET() {
  const { user, error } = await requireAuth()
  if (error) return error

  try {
    const data = await listRevisionsForUser(user.id)
    return NextResponse.json(data)
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/revisions GET] Failed:', err)
    return NextResponse.json({ error: 'Failed to load revision schedules.' }, { status: 500 })
  }
}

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

  const scheduleId = typeof body.scheduleId === 'string' ? body.scheduleId.trim() : ''
  const attemptId = typeof body.attemptId === 'string' ? body.attemptId.trim() : ''
  const idempotencyKey =
    typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim().slice(0, 128) : ''

  if (!scheduleId || !attemptId || !idempotencyKey) {
    return NextResponse.json(
      { error: 'scheduleId, attemptId, and idempotencyKey are required.' },
      { status: 400 }
    )
  }

  try {
    const result = await completeRevision({
      userId: user.id,
      scheduleId,
      attemptId,
      idempotencyKey,
    })
    return NextResponse.json(result, { status: result.duplicate ? 200 : 201 })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('[api/v1/revisions POST] Failed:', err)
    return NextResponse.json({ error: 'Failed to complete revision.' }, { status: 500 })
  }
}
