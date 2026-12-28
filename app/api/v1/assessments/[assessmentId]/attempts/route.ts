import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { createOrResumeAttempt } from '@/lib/assessment/server'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function POST(
  req: Request,
  context: { params: { assessmentId: string } }
) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireAuth()
  if (error) return error

  const assessmentId = context.params.assessmentId?.trim()
  if (!assessmentId) {
    return NextResponse.json({ error: 'assessmentId is required.' }, { status: 400 })
  }

  let conceptId: string | null = null
  try {
    const body = await req.json().catch(() => ({}))
    if (typeof body?.conceptId === 'string' && body.conceptId.trim()) {
      conceptId = body.conceptId.trim()
    }
  } catch {
    // optional body
  }

  try {
    const attempt = await createOrResumeAttempt({
      userId: user.id,
      assessmentId,
      conceptId,
    })
    if (!attempt) {
      return NextResponse.json({ error: 'Assessment not found or not approved.' }, { status: 404 })
    }
    return NextResponse.json({ attempt }, { status: 201 })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/assessments/attempts] Failed:', err)
    return NextResponse.json({ error: 'Failed to create assessment attempt.' }, { status: 500 })
  }
}
