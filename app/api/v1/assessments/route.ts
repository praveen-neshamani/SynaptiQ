import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/guards'
import { listAssessments } from '@/lib/assessment/server'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function GET(req: Request) {
  const { user, error } = await requireAuth()
  if (error) return error

  const url = new URL(req.url)
  const courseId = url.searchParams.get('courseId')?.trim() || undefined
  const category = url.searchParams.get('category')?.trim() || undefined
  const phase = url.searchParams.get('phase')?.trim() || undefined

  const includeDrafts =
    user.roles.includes('admin') ||
    (user.roles.includes('faculty') && (!courseId || user.courseIds.includes(courseId)))

  try {
    const assessments = await listAssessments({
      courseId,
      category,
      phase,
      includeDrafts,
    })
    return NextResponse.json({ assessments })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/assessments] Failed:', err)
    return NextResponse.json({ error: 'Failed to load assessments.' }, { status: 500 })
  }
}
