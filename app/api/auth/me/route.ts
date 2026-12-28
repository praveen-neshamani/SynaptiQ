import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/guards'

export async function GET() {
  const { user, error } = await requireAuth()
  if (error) return error

  return NextResponse.json({
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    roles: user.roles,
    primaryRole: user.primaryRole,
    courseIds: user.courseIds,
  })
}
