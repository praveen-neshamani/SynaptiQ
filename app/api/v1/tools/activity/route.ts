import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { checkRateLimit } from '@/lib/api/rate-limit'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'
import { logToolActivity } from '@/lib/tools/server'
import { TOOL_ACTIVITY_EVENTS, type ToolActivityEvent } from '@/lib/tools/types'

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireAuth()
  if (error) return error

  if (!checkRateLimit(`${user.id}:tools-activity`, 120, 60_000)) {
    return NextResponse.json({ error: 'Too many requests.' }, { status: 429 })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const conceptId = typeof body.conceptId === 'string' ? body.conceptId.trim() : ''
  const resourceId =
    typeof body.resourceId === 'string' && body.resourceId.trim()
      ? body.resourceId.trim()
      : null
  const eventType = typeof body.eventType === 'string' ? body.eventType.trim() : ''
  if (!conceptId) {
    return NextResponse.json({ error: 'conceptId is required.' }, { status: 400 })
  }
  if (!(TOOL_ACTIVITY_EVENTS as readonly string[]).includes(eventType)) {
    return NextResponse.json({ error: 'Unsupported tool activity event type.' }, { status: 400 })
  }

  const durationMs =
    typeof body.durationMs === 'number' && Number.isFinite(body.durationMs)
      ? Math.floor(body.durationMs)
      : null
  if (durationMs !== null && (durationMs < 0 || durationMs > 24 * 60 * 60 * 1000)) {
    return NextResponse.json({ error: 'durationMs is out of range.' }, { status: 400 })
  }

  const rawPayload = body.payload ?? {}
  if (typeof rawPayload !== 'object' || rawPayload === null || Array.isArray(rawPayload)) {
    return NextResponse.json({ error: 'payload must be a JSON object.' }, { status: 400 })
  }
  const payload = rawPayload as Record<string, unknown>
  if (JSON.stringify(payload).length > 8000) {
    return NextResponse.json({ error: 'payload is too large.' }, { status: 400 })
  }

  try {
    const created = await logToolActivity({
      userId: user.id, // strictly session-derived; body userId is ignored
      conceptId,
      resourceId,
      eventType: eventType as ToolActivityEvent,
      durationMs,
      payload,
    })
    return NextResponse.json(
      { id: created.id, createdAt: created.createdAt, masteryUnaffected: true },
      { status: 201 }
    )
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('[api/v1/tools/activity] Failed:', err)
    return NextResponse.json({ error: 'Failed to record tool activity.' }, { status: 500 })
  }
}
