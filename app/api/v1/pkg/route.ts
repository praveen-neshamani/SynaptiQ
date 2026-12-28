import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/guards'
import { loadPkgSnapshot } from '@/lib/pkg/curriculum-server'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function GET(req: Request) {
  const { user, error } = await requireAuth()
  if (error) return error

  const url = new URL(req.url)
  const courseId = url.searchParams.get('courseId')?.trim() || 'dsa-101'
  const focusConceptId = url.searchParams.get('conceptId')?.trim() || null
  const confirmedRaw = url.searchParams.get('confirmedGaps') || ''
  const confirmedGapIds = confirmedRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20)

  const includeOpsInfo =
    user.roles.includes('admin') ||
    (user.roles.includes('faculty') && user.courseIds.includes(courseId))

  try {
    const snapshot = await loadPkgSnapshot({
      courseId,
      focusConceptId,
      confirmedGapIds,
      includeOpsInfo,
    })

    if (!snapshot) {
      return NextResponse.json({ error: 'Course PKG not found.' }, { status: 404 })
    }

    return NextResponse.json(snapshot)
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/pkg] Failed:', err)
    return NextResponse.json({ error: 'Failed to load knowledge graph.' }, { status: 500 })
  }
}
