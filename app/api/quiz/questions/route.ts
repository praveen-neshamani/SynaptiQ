import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient, isAdminConfigError } from '@/lib/supabase/admin'
import { enforceRateLimit } from '@/lib/api/security'
import { QuizPhase } from '@/lib/courses/types'
import { getServerQuizQuestions, toPublicQuizQuestion } from '@/lib/courses/quiz-server'

function isMissingSchemaError(message: string): boolean {
  return /does not exist|schema cache|42883|PGRST202|could not find the function/i.test(message)
}

function extractAttemptPayload(data: unknown): { attemptId?: string; expiresAt?: string; reused?: boolean } {
  if (!data) return {}
  const value = Array.isArray(data) ? data[0] : data
  if (!value || typeof value !== 'object') return {}
  const record = value as Record<string, unknown>
  return {
    attemptId: typeof record.attemptId === 'string' ? record.attemptId : undefined,
    expiresAt: typeof record.expiresAt === 'string' ? record.expiresAt : undefined,
    reused: typeof record.reused === 'boolean' ? record.reused : undefined,
  }
}

export async function GET(req: Request) {
  try {
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const limited = enforceRateLimit({
      req,
      scope: 'quiz:questions',
      userId: user?.id,
      limit: 120,
      windowMs: 60_000,
    })
    if (limited) return limited

    const { searchParams } = new URL(req.url)
    const conceptId = searchParams.get('conceptId') || ''
    const phase = (searchParams.get('phase') || '') as QuizPhase
    const courseId = searchParams.get('courseId') || 'tree-graph-traversals'

    if (!conceptId || !['pre', 'post', 'delayed'].includes(phase)) {
      return NextResponse.json(
        { error: 'Valid conceptId and phase (pre | post | delayed) are required.' },
        { status: 400 }
      )
    }
    if (courseId.length > 80 || conceptId.length > 120) {
      return NextResponse.json({ error: 'Invalid courseId or conceptId.' }, { status: 400 })
    }

    const questions = getServerQuizQuestions(conceptId, phase)
    if (questions.length === 0) {
      return NextResponse.json(
        { error: 'No tagged questions exist for this concept and phase.' },
        { status: 404 }
      )
    }

    const publicQuestions = questions.map(toPublicQuizQuestion)

    // Dev-only fallback when no authenticated user exists.
    if (!user) {
      return NextResponse.json({
        conceptId,
        phase,
        attemptId: null,
        questions: publicQuestions,
        persistenceWarning: 'Dev mode: no authenticated user, so no server-issued quiz attempt was created.',
      })
    }

    let admin
    try {
      admin = getAdminClient()
    } catch (err) {
      if (isAdminConfigError(err)) {
        if (process.env.NODE_ENV === 'production') {
          return NextResponse.json({ error: err.message }, { status: 503 })
        }
        return NextResponse.json({
          conceptId,
          phase,
          attemptId: null,
          questions: publicQuestions,
          persistenceWarning: `Dev mode: ${err.message}`,
        })
      }
      throw err
    }

    const { data, error } = await admin.rpc('aite_create_or_get_quiz_attempt', {
      p_user_id: user.id,
      p_course_id: courseId,
      p_concept_id: conceptId,
      p_phase: phase,
      p_question_ids: questions.map((q) => q.id),
      p_ttl_seconds: 7200,
    })

    if (error) {
      const status = isMissingSchemaError(error.message)
        ? 503
        : error.code === '42501'
          ? 403
          : error.code === '22023'
            ? 400
            : error.code === '54000'
              ? 429
              : 500
      return NextResponse.json(
        {
          error:
            status === 503
              ? 'Quiz attempt persistence is unavailable. Apply lib/db/schema.sql in Supabase SQL Editor.'
              : error.message || 'Could not create a server quiz attempt.',
          detail: error.message,
        },
        { status }
      )
    }

    const attempt = extractAttemptPayload(data)
    if (!attempt.attemptId) {
      return NextResponse.json(
        { error: 'Quiz attempt RPC did not return an attemptId.' },
        { status: 500 }
      )
    }

    // Keys (correctIndex + explanation) are stripped before sending to the browser.
    return NextResponse.json({
      conceptId,
      phase,
      attemptId: attempt.attemptId,
      expiresAt: attempt.expiresAt ?? null,
      reused: Boolean(attempt.reused),
      questions: publicQuestions,
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load quiz questions'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
