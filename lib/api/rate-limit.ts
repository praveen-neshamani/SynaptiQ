const buckets = new Map<string, { count: number; resetAt: number }>()

/**
 * Lightweight per-process request limiter. Serverless instances are ephemeral,
 * so this is defense-in-depth alongside engine token/attempt limits.
 */
export function checkRateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now()
  const current = buckets.get(key)
  if (!current || now > current.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return true
  }
  if (current.count >= max) return false
  current.count += 1
  return true
}
