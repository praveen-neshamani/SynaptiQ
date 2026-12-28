import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/guards'
import { loadCourseCurriculum } from '@/lib/pkg/curriculum-server'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function GET(req: Request) {
  const { user, error } = await requireAuth()
  if (error) return error

  const url = new URL(req.url)
  const courseId = url.searchParams.get('courseId')?.trim() || 'dsa-101'
  const chapterId = url.searchParams.get('chapterId')?.trim() || null

  const isAdmin = user.roles.includes('admin')
  const isFaculty = user.roles.includes('faculty') && user.courseIds.includes(courseId)

  try {
    const data = await loadCourseCurriculum(courseId, { includeDrafts: isAdmin || isFaculty })
    if (!data.course) {
      return NextResponse.json({ error: 'Course not found.' }, { status: 404 })
    }
    if (!isAdmin && !data.course.isPublished && !user.courseIds.includes(courseId)) {
      return NextResponse.json({ error: 'Forbidden: course access denied.' }, { status: 403 })
    }

    const concepts = chapterId
      ? data.concepts.filter((c) => c.chapterId === chapterId)
      : data.concepts

    return NextResponse.json({
      courseId,
      chapterId,
      concepts,
      prerequisites: data.prerequisites.filter((p) =>
        concepts.some((c) => c.id === p.conceptId)
      ),
    })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/concepts] Failed:', err)
    return NextResponse.json({ error: 'Failed to load concepts.' }, { status: 500 })
  }
}
