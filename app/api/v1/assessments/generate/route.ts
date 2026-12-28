import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireRole } from '@/lib/auth/guards'
import { checkRateLimit } from '@/lib/api/rate-limit'
import { AuraEngineError } from '@/lib/mastery/estimator'
import { AuraConfigError } from '@/lib/supabase/aura-admin'
import {
  loadGroundingContext,
  persistGeneratedDraftQuestions,
  requestGeneratedAssessment,
} from '@/lib/tools/server'

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireRole(['faculty', 'admin'])
  if (error) return error

  if (!checkRateLimit(`${user.id}:assessments-generate`, 10, 60_000)) {
    return NextResponse.json({ error: 'Too many generation requests.' }, { status: 429 })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const conceptId = typeof body.conceptId === 'string' ? body.conceptId.trim() : ''
  const assessmentId =
    typeof body.assessmentId === 'string' && body.assessmentId.trim()
      ? body.assessmentId.trim()
      : null
  const count = body.count === undefined ? 3 : Number(body.count)
  const difficulty =
    body.difficulty === undefined
      ? 'medium'
      : body.difficulty === 'easy' || body.difficulty === 'medium' || body.difficulty === 'hard'
        ? body.difficulty
        : null

  if (!conceptId) {
    return NextResponse.json({ error: 'conceptId is required.' }, { status: 400 })
  }
  if (!Number.isInteger(count) || count < 1 || count > 5) {
    return NextResponse.json({ error: 'count must be an integer from 1 to 5.' }, { status: 400 })
  }
  if (difficulty === null) {
    return NextResponse.json(
      { error: 'difficulty must be "easy", "medium", or "hard".' },
      { status: 400 }
    )
  }

  try {
    const grounding = await loadGroundingContext(conceptId)
    if (
      !user.roles.includes('admin') &&
      !user.courseIds.includes(grounding.concept.courseId)
    ) {
      return NextResponse.json(
        { error: 'Forbidden: not assigned to this course.' },
        { status: 403 }
      )
    }

    const generation = await requestGeneratedAssessment({
      concept_id: grounding.concept.id,
      concept_title: grounding.concept.title,
      concept_description: grounding.concept.description,
      objectives: grounding.objectives,
      context_chunks: grounding.chunks,
      count,
      difficulty,
    })

    const questions = await persistGeneratedDraftQuestions({
      conceptId,
      assessmentId,
      generation,
    })

    return NextResponse.json(
      {
        conceptId,
        difficulty,
        count: questions.length,
        questions,
        modelUsed: generation.model_used,
        fallbackLevel: generation.fallback_level,
        promptVersion: generation.prompt_version,
        reviewRequired: true,
        questionStatus: 'draft',
      },
      { status: 201 }
    )
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    if (err instanceof AuraEngineError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode })
    }
    console.error('[api/v1/assessments/generate] Failed:', err)
    return NextResponse.json(
      { error: 'Failed to generate draft assessment questions.' },
      { status: 500 }
    )
  }
}
