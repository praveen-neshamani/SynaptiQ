import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getToken } from 'next-auth/jwt'

function getHomeForRoles(roles: string[]): string {
  return roles.includes('admin') || roles.includes('faculty')
    ? '/faculty/analytics'
    : '/dashboard'
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl

  const token = await getToken({
    req,
    secret: process.env.NEXTAUTH_SECRET,
  })

  const isAuthenticated = Boolean(token?.userId)
  const roles = Array.isArray(token?.roles) ? (token.roles as string[]) : []
  const isFacultyOrAdmin = roles.includes('faculty') || roles.includes('admin')

  // Defense-in-depth for future /api/v1/* endpoints (route handlers also enforce RBAC)
  if (pathname.startsWith('/api/v1/')) {
    if (!isAuthenticated) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
    }
    if (pathname.startsWith('/api/v1/faculty/') && !isFacultyOrAdmin) {
      return NextResponse.json({ error: 'Forbidden: faculty or admin role required.' }, { status: 403 })
    }
    return NextResponse.next()
  }

  // Redirect already-signed-in users away from /login to their role home
  if (pathname === '/login') {
    if (isAuthenticated) {
      return NextResponse.redirect(new URL(getHomeForRoles(roles), req.url))
    }
    return NextResponse.next()
  }

  // Protected routes require a valid NextAuth JWT tied to aura.users.id
  const isFacultyRoute =
    pathname.startsWith('/faculty') || pathname.startsWith('/faculty-dashboard')
  const isStudentRoute =
    pathname.startsWith('/dashboard') || pathname.startsWith('/learn')

  if (isFacultyRoute || isStudentRoute) {
    if (!isAuthenticated) {
      const loginUrl = new URL('/login', req.url)
      loginUrl.searchParams.set('callbackUrl', `${pathname}${search}`)
      return NextResponse.redirect(loginUrl)
    }

    if (isFacultyRoute && !isFacultyOrAdmin) {
      return NextResponse.redirect(new URL('/dashboard', req.url))
    }
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    '/login',
    '/dashboard/:path*',
    '/learn/:path*',
    '/faculty/:path*',
    '/faculty-dashboard/:path*',
    '/api/v1/:path*',
  ],
}
