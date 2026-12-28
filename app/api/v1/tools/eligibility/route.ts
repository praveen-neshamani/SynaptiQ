import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { checkRateLimit } from '@/lib/api/rate-limit'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'
import { callToolEligibility, parseRuntimeSignals } from '@/lib/tools/server'
import { TOOL_CATEGORIES, type ToolCategory } from '@/lib/tools/types'

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireAuth()
  if (error) return error

  if (!checkRateLimit(`${user.id}:tools-eligibility`, 60, 60_000)) {
    return NextResponse.json({ error: 'Too many requests.' }, { status: 429 })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const conceptId = typeof body.conceptId === 'string' ? body.conceptId.trim() : ''
  if (!conceptId) {
    return NextResponse.json({ error: 'conceptId is required.' }, { status: 400 })
  }

  let tools: ToolCategory[] = []
  if (body.tools !== undefined) {
    if (!Array.isArray(body.tools)) {
      return NextResponse.json({ error: 'tools must be an array.' }, { status: 400 })
    }
    for (const item of body.tools) {
      if (
        typeof item !== 'string' ||
        !(TOOL_CATEGORIES as readonly string[]).includes(item)
      ) {
        return NextResponse.json({ error: 'Unsupported tool category.' }, { status: 400 })
      }
    }
    tools = Array.from(new Set(body.tools as ToolCategory[]))
  }

  try {
    const { eligibility } = await callToolEligibility({
      userId: user.id,
      conceptId,
      runtimeSignals: parseRuntimeSignals(body.runtimeSignals),
      tools,
    })
    return NextResponse.json(eligibility)
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('[api/v1/tools/eligibility] Failed:', err)
    return NextResponse.json({ error: 'Failed to evaluate tool eligibility.' }, { status: 500 })
  }
}
