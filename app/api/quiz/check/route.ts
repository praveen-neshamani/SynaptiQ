import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient, isAdminConfigError } from '@/lib/supabase/admin'
import { enforceRateLimit, verifyMutationRequest } from '@/lib/api/security'
import { QuizPhase } from '@/lib/courses/types'
import { getServerQuizQuestions } from '@/lib/courses/quiz-server'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isMissingSchemaError(message: string): boolean {
  return /does not exist|schema cache|42883|PGRST202|could not find the function/i.test(message)
}

function normalizeRpcObject(data: unknown): Record<string, unknown> {
  if (!data) return {}
  const value = Array.isArray(data) ? data[0] : data
  if (!value || typeof value !== 'object') return {}
  return value as Record<string, unknown>
}

export async function POST(req: Request) {
  try {
    const guard = verifyMutationRequest(req)
    if (guard) return guard

    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const limited = enforceRateLimit({
      req,
      scope: 'quiz:check',
      userId: user?.id,
      limit: 180,
      windowMs: 60_000,
    })
    if (limited) return limited

    const body = await req.json()
    const { attemptId, conceptId, phase, questionId, selectedIndex } = body as {
      attemptId?: string | null
      conceptId?: string
      phase?: QuizPhase
      questionId?: string
      selectedIndex?: number
    }

    if (!conceptId || !phase || !['pre', 'post', 'delayed'].includes(phase) || !questionId) {
      return NextResponse.json({ error: 'Missing quiz grading fields.' }, { status: 400 })
    }
    if (typeof selectedIndex !== 'number' || !Number.isInteger(selectedIndex)) {
      return NextResponse.json({ error: 'selectedIndex must be an integer.' }, { status: 400 })
    }

    const questions = getServerQuizQuestions(conceptId, phase)
    const question = questions.find((q) => q.id === questionId)
    if (!question) {
      return NextResponse.json({ error: 'Question not found.' }, { status: 404 })
    }
    if (selectedIndex < 0 || selectedIndex >= question.options.length) {
      return NextResponse.json({ error: 'Selected option is out of range.' }, { status: 400 })
    }

    const explanation = question.explanation || ''
    const attemptIdValue = typeof attemptId === 'string' ? attemptId.trim() : ''

    if (user) {
      if (!attemptIdValue) {
        if (process.env.NODE_ENV === 'production') {
          return NextResponse.json(
            {
              error:
                'Quiz attemptId is required. Reload the quiz so the server can issue a quiz attempt.',
            },
            { status: 400 }
          )
        }
      } else if (!UUID_RE.test(attemptIdValue)) {
        return NextResponse.json({ error: 'Invalid quiz attemptId.' }, { status: 400 })
      } else {
        let admin = null
        try {
          admin = getAdminClient()
        } catch (err) {
          if (isAdminConfigError(err)) {
            if (process.env.NODE_ENV === 'production') {
              return NextResponse.json({ error: err.message }, { status: 503 })
            }
          } else {
            throw err
          }
        }

        if (admin) {
          const { data, error } = await admin.rpc('aite_record_quiz_answer', {
            p_user_id: user.id,
            p_attempt_id: attemptIdValue,
            p_concept_id: conceptId,
            p_phase: phase,
            p_question_id: questionId,
            p_selected_index: selectedIndex,
            p_correct_index: question.correctIndex,
          })

          if (error) {
            const status = isMissingSchemaError(error.message)
              ? 503
              : error.code === '42501'
                ? 403
                : error.code === '22023'
                  ? 400
                  : 500
            return NextResponse.json(
              {
                error:
                  status === 503
                    ? 'Quiz answer persistence is unavailable. Apply lib/db/schema.sql in Supabase SQL Editor.'
                    : error.message || 'Could not record this answer on the server quiz attempt.',
                detail: error.message,
              },
              { status }
            )
          }

          const result = normalizeRpcObject(data)
          const storedCorrectIndex =
            typeof result.correctIndex === 'number' ? result.correctIndex : question.correctIndex
          const storedSelectedIndex =
            typeof result.selectedIndex === 'number' ? result.selectedIndex : selectedIndex
          const isCorrect =
            typeof result.isCorrect === 'boolean'
              ? result.isCorrect
              : storedSelectedIndex === storedCorrectIndex

          return NextResponse.json({
            questionId,
            attemptId: attemptIdValue,
            selectedIndex: storedSelectedIndex,
            isCorrect,
            correctIndex: storedCorrectIndex,
            correctAnswer: question.options[storedCorrectIndex] ?? question.options[question.correctIndex],
            explanation,
            alreadyAnswered: Boolean(result.alreadyAnswered),
          })
        }
      }
    }

    // Dev-only fallback: no authenticated attempt could be bound.
    return NextResponse.json({
      questionId,
      selectedIndex,
      isCorrect: selectedIndex === question.correctIndex,
      correctIndex: question.correctIndex,
      correctAnswer: question.options[question.correctIndex],
      explanation,
      alreadyAnswered: false,
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to grade answer'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
