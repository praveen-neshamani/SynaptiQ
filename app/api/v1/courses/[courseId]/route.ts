import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/guards'
import { loadCourseCurriculum } from '@/lib/pkg/curriculum-server'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function GET(
  _req: Request,
  context: { params: { courseId: string } }
) {
  const { user, error } = await requireAuth()
  if (error) return error

  const courseId = context.params.courseId?.trim()
  if (!courseId) {
    return NextResponse.json({ error: 'courseId is required.' }, { status: 400 })
  }

  const isAdmin = user.roles.includes('admin')
  const isFaculty = user.roles.includes('faculty') && user.courseIds.includes(courseId)
  const includeDrafts = isAdmin || isFaculty

  try {
    const data = await loadCourseCurriculum(courseId, { includeDrafts })
    if (!data.course) {
      return NextResponse.json({ error: 'Course not found.' }, { status: 404 })
    }

    const canView =
      isAdmin ||
      data.course.isPublished ||
      user.courseIds.includes(courseId)

    if (!canView) {
      return NextResponse.json({ error: 'Forbidden: course access denied.' }, { status: 403 })
    }

    return NextResponse.json(data)
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/courses/[courseId]] Failed:', err)
    return NextResponse.json({ error: 'Failed to load course curriculum.' }, { status: 500 })
  }
}
