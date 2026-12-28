import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { requestHintAndLog } from '@/lib/assessment/server'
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

  const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : ''
  const attemptId = typeof body.attemptId === 'string' && body.attemptId.trim() ? body.attemptId.trim() : null
  const level = typeof body.level === 'number' && Number.isInteger(body.level) && body.level >= 1 ? body.level : 1

  if (!questionId) {
    return NextResponse.json({ error: 'questionId is required.' }, { status: 400 })
  }

  try {
    const hint = await requestHintAndLog({
      userId: user.id,
      attemptId,
      questionId,
      level,
    })
    if (!hint) {
      return NextResponse.json({ error: 'Hint level not found for this question.' }, { status: 404 })
    }
    return NextResponse.json({ hint })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/submissions/hints] Failed:', err)
    return NextResponse.json({ error: 'Failed to retrieve hint.' }, { status: 500 })
  }
}
