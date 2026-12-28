import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/guards'
import { loadSanitizedAssessment } from '@/lib/assessment/server'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function GET(
  _req: Request,
  context: { params: { assessmentId: string } }
) {
  const { error } = await requireAuth()
  if (error) return error

  const assessmentId = context.params.assessmentId?.trim()
  if (!assessmentId) {
    return NextResponse.json({ error: 'assessmentId is required.' }, { status: 400 })
  }

  try {
    const data = await loadSanitizedAssessment(assessmentId)
    if (!data.assessment) {
      return NextResponse.json({ error: 'Assessment not found.' }, { status: 404 })
    }
    return NextResponse.json(data)
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/assessments/[assessmentId]] Failed:', err)
    return NextResponse.json({ error: 'Failed to load assessment.' }, { status: 500 })
  }
}
