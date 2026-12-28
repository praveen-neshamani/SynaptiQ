import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { runDiagnosticEvaluation } from '@/lib/diagnostics/server'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireAuth()
  if (error) return error

  let body: { targetConceptId?: unknown; playlistId?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const targetConceptId =
    typeof body.targetConceptId === 'string' ? body.targetConceptId.trim() : ''
  const playlistId =
    typeof body.playlistId === 'string' && body.playlistId.trim()
      ? body.playlistId.trim()
      : null

  if (!targetConceptId) {
    return NextResponse.json({ error: 'targetConceptId is required.' }, { status: 400 })
  }

  try {
    const diagnosis = await runDiagnosticEvaluation({
      userId: user.id,
      targetConceptId,
      playlistId,
    })
    return NextResponse.json(diagnosis)
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('[api/v1/diagnostics] Failed:', err)
    return NextResponse.json({ error: 'Diagnostic evaluation failed.' }, { status: 500 })
  }
}
