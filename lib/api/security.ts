import { NextResponse } from 'next/server'

interface RateLimitBucket {
  count: number
  resetAt: number
}

const RATE_LIMIT_BUCKETS = new Map<string, RateLimitBucket>()

function firstHeaderValue(value: string | null): string | null {
  if (!value) return null
  const first = value.split(',')[0]?.trim()
  return first || null
}

function expectedRequestOrigin(req: Request): string | null {
  const host =
    firstHeaderValue(req.headers.get('x-forwarded-host')) ||
    firstHeaderValue(req.headers.get('host'))
  if (!host) {
    try {
      return new URL(req.url).origin
    } catch {
      return null
    }
  }

  let protocol = firstHeaderValue(req.headers.get('x-forwarded-proto'))
  if (!protocol) {
    try {
      protocol = new URL(req.url).protocol.replace(':', '')
    } catch {
      protocol = 'https'
    }
  }
  return `${protocol}://${host}`
}

/**
 * Defense-in-depth guard for cookie-authenticated mutation routes:
 * - rejects cross-site browser requests when Origin / Sec-Fetch-Site is present,
 * - requires a JSON request body so cross-site HTML form submissions cannot hit
 *   the endpoint as a "simple" request.
 */
export function verifyMutationRequest(req: Request): NextResponse | null {
  const fetchSite = firstHeaderValue(req.headers.get('sec-fetch-site'))
  if (fetchSite && fetchSite !== 'same-origin') {
    return NextResponse.json({ error: 'Cross-site mutation blocked.' }, { status: 403 })
  }

  const origin = req.headers.get('origin')
  if (origin) {
    const expected = expectedRequestOrigin(req)
    if (!expected) {
      return NextResponse.json({ error: 'Request origin could not be verified.' }, { status: 403 })
    }
    try {
      if (new URL(origin).origin !== new URL(expected).origin) {
        return NextResponse.json({ error: 'Cross-origin mutation blocked.' }, { status: 403 })
      }
    } catch {
      return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 })
    }
  }

  const contentType = req.headers.get('content-type') || ''
  if (!/^application\/json(?:\s*;|$)/i.test(contentType.trim())) {
    return NextResponse.json(
      { error: 'Content-Type must be application/json.' },
      { status: 415 }
    )
  }

  return null
}

function requestIdentity(req: Request, userId?: string | null): string {
  if (userId) return `user:${userId}`
  const forwardedFor = firstHeaderValue(req.headers.get('x-forwarded-for'))
  const realIp = firstHeaderValue(req.headers.get('x-real-ip'))
  const ip = forwardedFor || realIp || 'unknown'
  return `ip:${ip}`
}

function pruneExpiredBuckets(now: number): void {
  if (RATE_LIMIT_BUCKETS.size <= 5000) return
  for (const [key, bucket] of RATE_LIMIT_BUCKETS) {
    if (bucket.resetAt <= now) RATE_LIMIT_BUCKETS.delete(key)
  }
}

/**
 * Best-effort in-process rate limiting for route handlers. The authoritative
 * limits live in the SQL RPCs because serverless instances are ephemeral.
 */
export function enforceRateLimit(params: {
  req: Request
  scope: string
  userId?: string | null
  limit: number
  windowMs: number
}): NextResponse | null {
  const now = Date.now()
  pruneExpiredBuckets(now)
  const key = `${params.scope}:${requestIdentity(params.req, params.userId)}`
  const existing = RATE_LIMIT_BUCKETS.get(key)

  if (!existing || existing.resetAt <= now) {
    RATE_LIMIT_BUCKETS.set(key, { count: 1, resetAt: now + params.windowMs })
    return null
  }

  if (existing.count >= params.limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000))
    return NextResponse.json(
      { error: 'Too many requests. Please slow down and try again.' },
      { status: 429, headers: { 'Retry-After': String(retryAfterSeconds) } }
    )
  }

  existing.count += 1
  return null
}
