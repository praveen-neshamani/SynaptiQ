import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireRole } from '@/lib/auth/guards'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'
import { reviewFacultyQuestion } from '@/lib/tools/server'

export async function POST(
  req: Request,
  context: { params: { questionId: string } }
) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireRole(['faculty', 'admin'])
  if (error) return error

  const questionId = context.params.questionId?.trim()
  if (!questionId) {
    return NextResponse.json({ error: 'questionId is required.' }, { status: 400 })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const decision =
    body.decision === 'approve' ? 'approve' : body.decision === 'archive' ? 'archive' : null
  const assessmentId =
    typeof body.assessmentId === 'string' && body.assessmentId.trim()
      ? body.assessmentId.trim()
      : null
  if (!decision) {
    return NextResponse.json(
      { error: 'decision must be "approve" or "archive".' },
      { status: 400 }
    )
  }

  try {
    const question = await reviewFacultyQuestion({
      questionId,
      decision,
      reviewerId: user.id,
      isAdmin: user.roles.includes('admin'),
      courseIds: user.courseIds,
      assessmentId,
    })
    return NextResponse.json({ question })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('[api/v1/faculty/questions/review] Failed:', err)
    return NextResponse.json({ error: 'Failed to review question.' }, { status: 500 })
  }
}
