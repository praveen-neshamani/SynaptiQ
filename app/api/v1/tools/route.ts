import { NextResponse } from 'next/server'
import { requireAuth } from '@/lib/auth/guards'
import { getToolCatalog } from '@/lib/tools/server'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function GET() {
  const { error } = await requireAuth()
  if (error) return error

  try {
    const catalog = await getToolCatalog()
    return NextResponse.json(catalog)
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('[api/v1/tools] Failed:', err)
    return NextResponse.json({ error: 'Failed to load tool catalog.' }, { status: 500 })
  }
}
