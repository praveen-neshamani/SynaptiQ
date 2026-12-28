import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/guards'
import { getLearnerMastery } from '@/lib/mastery/server'
import { AuraConfigError, getAuraAdmin } from '@/lib/supabase/aura-admin'

export async function GET(req: Request) {
  const { user, error } = await requireAuth()
  if (error) return error

  const url = new URL(req.url)
  const requestedUserId = url.searchParams.get('userId')?.trim()
  const conceptId = url.searchParams.get('conceptId')?.trim() || null

  let targetUserId = user.id
  if (requestedUserId && requestedUserId !== user.id) {
    const isAdmin = user.roles.includes('admin')
    const isFaculty = user.roles.includes('faculty')
    if (!isAdmin && !isFaculty) {
      return NextResponse.json(
        { error: 'Forbidden: cannot read another learner mastery state.' },
        { status: 403 }
      )
    }

    if (!isAdmin) {
      if (user.courseIds.length === 0) {
        return NextResponse.json({ error: 'Forbidden: no assigned courses.' }, { status: 403 })
      }
      const db = getAuraAdmin()
      const { data: shared, error: sErr } = await db
        .from('course_memberships')
        .select('course_id')
        .eq('user_id', requestedUserId)
        .in('course_id', user.courseIds)
        .limit(1)
      if (sErr) {
        return NextResponse.json({ error: 'Failed to verify course scope.' }, { status: 500 })
      }
      if (!shared || shared.length === 0) {
        return NextResponse.json(
          { error: 'Forbidden: learner is not enrolled in your assigned courses.' },
          { status: 403 }
        )
      }
    }

    targetUserId = requestedUserId
  }

  try {
    const data = await getLearnerMastery({ userId: targetUserId, conceptId })
    return NextResponse.json(data)
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/mastery] Failed:', err)
    return NextResponse.json({ error: 'Failed to load mastery state.' }, { status: 500 })
  }
}
