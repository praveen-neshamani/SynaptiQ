import { NextResponse } from 'next/server'
import { isSameOriginRequest } from '@/lib/auth/guards'
import { validatePasswordStrength } from '@/lib/auth/password'
import { AuthConflictError, registerStudentUser } from '@/lib/auth/users'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Lightweight per-process rate limit (production should also enforce WAF/edge limits).
const attemptsByIp = new Map<string, { count: number; resetAt: number }>()
const WINDOW_MS = 10 * 60 * 1000
const MAX_ATTEMPTS = 15

function isRateLimited(ip: string): boolean {
  const now = Date.now()
  const entry = attemptsByIp.get(ip)
  if (!entry || now > entry.resetAt) {
    attemptsByIp.set(ip, { count: 1, resetAt: now + WINDOW_MS })
    return false
  }
  entry.count += 1
  return entry.count > MAX_ATTEMPTS
}

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const contentType = req.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    return NextResponse.json({ error: 'Expected application/json body.' }, { status: 415 })
  }

  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'
  if (isRateLimited(ip)) {
    return NextResponse.json(
      { error: 'Too many registration attempts. Please try again later.' },
      { status: 429 }
    )
  }

  let body: { email?: unknown; password?: unknown; displayName?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : undefined

  if (!EMAIL_RE.test(email) || email.length > 254) {
    return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 })
  }

  const pwdError = validatePasswordStrength(password)
  if (pwdError) {
    return NextResponse.json({ error: pwdError }, { status: 400 })
  }

  try {
    const user = await registerStudentUser({ email, password, displayName })
    return NextResponse.json(
      {
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          roles: user.roles,
          primaryRole: user.primaryRole,
          courseIds: user.courseIds,
        },
      },
      { status: 201 }
    )
  } catch (err) {
    if (err instanceof AuthConflictError) {
      return NextResponse.json({ error: err.message }, { status: 409 })
    }
    if (err instanceof AuraConfigError) {
      return NextResponse.json(
        { error: 'Auth database is not configured on the server (missing SUPABASE_SERVICE_ROLE_KEY).' },
        { status: 503 }
      )
    }
    console.error('[auth/register] Failed:', err)
    return NextResponse.json(
      { error: 'Unable to create account right now. Please try again.' },
      { status: 500 }
    )
  }
}
