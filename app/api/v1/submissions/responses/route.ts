import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { persistQuestionResponse } from '@/lib/assessment/server'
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

  const attemptId = typeof body.attemptId === 'string' ? body.attemptId.trim() : ''
  const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : ''
  const status = body.status === 'skipped' ? 'skipped' : body.status === 'answered' ? 'answered' : null
  const confidencePre =
    typeof body.confidencePre === 'number' && body.confidencePre >= 0 && body.confidencePre <= 1
      ? body.confidencePre
      : null
  const responseTimeMs =
    typeof body.responseTimeMs === 'number' && body.responseTimeMs >= 0
      ? Math.round(body.responseTimeMs)
      : null
  const idempotencyKey =
    typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 128)
      : null

  if (!attemptId || !questionId || !status) {
    return NextResponse.json(
      { error: 'attemptId, questionId, and status ("answered" | "skipped") are required.' },
      { status: 400 }
    )
  }

  try {
    const result = await persistQuestionResponse({
      userId: user.id,
      attemptId,
      questionId,
      status,
      submittedAnswer: body.submittedAnswer,
      confidencePre,
      responseTimeMs,
      idempotencyKey,
    })

    if ('errorStatus' in result && result.errorStatus) {
      return NextResponse.json({ error: result.error }, { status: result.errorStatus })
    }

    return NextResponse.json(result, { status: result.duplicate ? 200 : 201 })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/submissions/responses] Failed:', err)
    return NextResponse.json({ error: 'Failed to save question response.' }, { status: 500 })
  }
}
