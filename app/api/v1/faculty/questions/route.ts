import { NextResponse } from 'next/server'
import { requireRole } from '@/lib/auth/guards'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'
import { listFacultyQuestions } from '@/lib/tools/server'

export async function GET(req: Request) {
  const { user, error } = await requireRole(['faculty', 'admin'])
  if (error) return error

  const url = new URL(req.url)
  const status = url.searchParams.get('status')?.trim() || 'draft'

  try {
    const questions = await listFacultyQuestions({
      isAdmin: user.roles.includes('admin'),
      courseIds: user.courseIds,
      status,
    })
    return NextResponse.json({ questions })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('[api/v1/faculty/questions] Failed:', err)
    return NextResponse.json({ error: 'Failed to load questions.' }, { status: 500 })
  }
}
