import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/guards'
import { listCoursesForUser } from '@/lib/pkg/curriculum-server'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function GET() {
  const { user, error } = await requireAuth()
  if (error) return error

  try {
    const courses = await listCoursesForUser({
      isAdmin: user.roles.includes('admin'),
      courseIds: user.courseIds,
    })
    return NextResponse.json({ courses })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/courses] Failed:', err)
    return NextResponse.json({ error: 'Failed to load courses.' }, { status: 500 })
  }
}
