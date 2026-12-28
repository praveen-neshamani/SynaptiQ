import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { finalizeAttempt } from '@/lib/assessment/server'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function POST(
  req: Request,
  context: { params: { attemptId: string } }
) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireAuth()
  if (error) return error

  const attemptId = context.params.attemptId?.trim()
  if (!attemptId) {
    return NextResponse.json({ error: 'attemptId is required.' }, { status: 400 })
  }

  try {
    const result = await finalizeAttempt({ userId: user.id, attemptId })
    if ('errorStatus' in result && result.errorStatus) {
      return NextResponse.json({ error: result.error }, { status: result.errorStatus })
    }
    return NextResponse.json(result)
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/assessments/attempts/[attemptId]/submit] Failed:', err)
    return NextResponse.json({ error: 'Failed to submit attempt.' }, { status: 500 })
  }
}
