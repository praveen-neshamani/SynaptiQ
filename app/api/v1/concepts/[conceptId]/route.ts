import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/guards'
import { loadConceptDetail } from '@/lib/pkg/curriculum-server'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function GET(
  _req: Request,
  context: { params: { conceptId: string } }
) {
  const { user, error } = await requireAuth()
  if (error) return error

  const conceptId = context.params.conceptId?.trim()
  if (!conceptId) {
    return NextResponse.json({ error: 'conceptId is required.' }, { status: 400 })
  }

  const isAdmin = user.roles.includes('admin')
  const isFacultyAny = user.roles.includes('faculty')

  try {
    // Load with includeDrafts only if admin/faculty; double-check course scope below.
    const detail = await loadConceptDetail(conceptId, {
      includeDrafts: isAdmin || isFacultyAny,
    })

    if (!detail.concept) {
      return NextResponse.json({ error: 'Concept not found.' }, { status: 404 })
    }

    const canViewDrafts =
      isAdmin || (isFacultyAny && user.courseIds.includes(detail.concept.courseId))

    if (!canViewDrafts) {
      detail.resources = detail.resources.filter((r) => r.reviewStatus === 'approved')
    }

    return NextResponse.json(detail)
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/concepts/[conceptId]] Failed:', err)
    return NextResponse.json({ error: 'Failed to load concept.' }, { status: 500 })
  }
}
