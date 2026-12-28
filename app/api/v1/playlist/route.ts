import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { advancePlaylist, startOrResumePlaylist } from '@/lib/playlist/server'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireAuth()
  if (error) return error

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const action = body.action === 'advance' ? 'advance' : body.action === 'start_or_resume' ? 'start_or_resume' : null
  if (!action) {
    return NextResponse.json(
      { error: 'action ("start_or_resume" | "advance") is required.' },
      { status: 400 }
    )
  }

  try {
    if (action === 'start_or_resume') {
      const courseId = typeof body.courseId === 'string' ? body.courseId.trim() : 'dsa-101'
      const conceptId = typeof body.conceptId === 'string' ? body.conceptId.trim() : ''
      if (!conceptId) {
        return NextResponse.json({ error: 'conceptId is required.' }, { status: 400 })
      }
      const result = await startOrResumePlaylist({
        userId: user.id,
        courseId,
        conceptId,
      })
      return NextResponse.json(result, { status: result.duplicate ? 200 : 201 })
    }

    const playlistId = typeof body.playlistId === 'string' ? body.playlistId.trim() : ''
    const idempotencyKey =
      typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim().slice(0, 128) : ''
    if (!playlistId || !idempotencyKey) {
      return NextResponse.json(
        { error: 'playlistId and idempotencyKey are required for action="advance".' },
        { status: 400 }
      )
    }

    const diagnosisResult =
      body.diagnosisResult === 'prerequisite_gap' ||
      body.diagnosisResult === 'target_concept_difficulty' ||
      body.diagnosisResult === 'inconclusive'
        ? body.diagnosisResult
        : null

    const confirmedGapConceptIds = Array.isArray(body.confirmedGapConceptIds)
      ? body.confirmedGapConceptIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : []

    const result = await advancePlaylist({
      userId: user.id,
      playlistId,
      idempotencyKey,
      completedActivityId:
        typeof body.completedActivityId === 'string' && body.completedActivityId.trim()
          ? body.completedActivityId.trim()
          : null,
      diagnosisResult,
      confirmedGapConceptIds,
    })

    return NextResponse.json(result, { status: result.duplicate ? 200 : 201 })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json(
        {
          error:
            err.statusCode === 503
              ? 'Adaptive service is temporarily unavailable. Your playlist and progress are saved; please retry safely.'
              : err.message,
          detail: err.message,
          retryable: err.statusCode === 503,
          progressPreserved: true,
        },
        { status: err.statusCode }
      )
    }
    console.error('[api/v1/playlist] Failed:', err)
    return NextResponse.json({ error: 'Failed to process playlist request.' }, { status: 500 })
  }
}
