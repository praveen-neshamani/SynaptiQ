import { NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth/options'
import type { AuraRole, AuthenticatedUser } from '@/lib/auth/types'

export async function getAuraSession(): Promise<AuthenticatedUser | null> {
  const session = await getServerSession(authOptions)
  if (!session?.user?.id || !session.user.email) return null

  return {
    id: session.user.id,
    email: session.user.email,
    displayName: session.user.name || session.user.email.split('@')[0],
    avatarUrl: session.user.image ?? null,
    isActive: true,
    roles: session.user.roles ?? ['student'],
    primaryRole: session.user.primaryRole ?? 'student',
    courseIds: session.user.courseIds ?? [],
  }
}

export async function requireAuth(): Promise<
  { user: AuthenticatedUser; error?: never } | { user?: never; error: NextResponse }
> {
  const user = await getAuraSession()
  if (!user) {
    return {
      error: NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      ),
    }
  }
  return { user }
}

export async function requireRole(
  allowedRoles: AuraRole[],
  options?: { courseId?: string }
): Promise<
  { user: AuthenticatedUser; error?: never } | { user?: never; error: NextResponse }
> {
  const { user, error } = await requireAuth()
  if (error) return { error }

  const hasRole = user.roles.some((r) => allowedRoles.includes(r))
  if (!hasRole) {
    return {
      error: NextResponse.json(
        { error: 'Forbidden: insufficient role permissions.' },
        { status: 403 }
      ),
    }
  }

  if (
    options?.courseId &&
    !user.roles.includes('admin') &&
    !user.courseIds.includes(options.courseId)
  ) {
    return {
      error: NextResponse.json(
        { error: 'Forbidden: not assigned to or enrolled in this course.' },
        { status: 403 }
      ),
    }
  }

  return { user }
}

/**
 * Basic same-origin guard for cookie-authenticated POST/PUT/DELETE routes.
 */
export function isSameOriginRequest(req: Request): boolean {
  const secFetchSite = req.headers.get('sec-fetch-site')
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false
  }
  const origin = req.headers.get('origin')
  if (!origin) return true
  const hostHeader = req.headers.get('x-forwarded-host') || req.headers.get('host') || ''
  const host = hostHeader.split(',')[0]?.trim()
  if (!host) return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}
