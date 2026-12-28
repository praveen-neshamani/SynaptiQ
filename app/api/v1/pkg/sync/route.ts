import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireRole } from '@/lib/auth/guards'
import { syncPendingOutboxToNeo4j } from '@/lib/pkg/neo4j'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { error } = await requireRole(['faculty', 'admin'])
  if (error) return error

  try {
    const result = await syncPendingOutboxToNeo4j(100)
    const status = result.status === 'neo4j_unconfigured' ? 503 : 200
    return NextResponse.json(result, { status })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/pkg/sync] Failed:', err)
    return NextResponse.json({ error: 'Outbox sync failed.' }, { status: 500 })
  }
}
