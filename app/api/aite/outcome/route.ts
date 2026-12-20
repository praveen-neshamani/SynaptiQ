import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient, isAdminConfigError } from '@/lib/supabase/admin'
import { enforceRateLimit, verifyMutationRequest } from '@/lib/api/security'
import { MASTERY_THRESHOLD } from '@/lib/aite/engine'
import { QuizPhase } from '@/lib/courses/types'
import { getServerQuizQuestions, gradeQuizAnswers } from '@/lib/courses/quiz-server'
import {
  buildRemediation,
  evaluateTriggerLocally,
  normalizeKnowledgeState,
  normalizeTriggerEvaluation,
  type AiteTriggerEvaluation,
  type ConceptKnowledgeState,
} from '@/lib/aite/knowledge'
import {
  buildRuleSelection,
  diagnoseDifficultyFromResponses,
  normalizeDiagnosis,
  normalizeInterventionHistoryEntry,
  type AiteDifficultyDiagnosis,
  type InterventionHistoryEntry,
} from '@/lib/aite/diagnosis'
import { loadDiagnosisContext } from '@/lib/aite/diagnosis-server'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isMissingSchemaError(message: string): boolean {
  return /does not exist|schema cache|42883|PGRST202|could not find the function/i.test(message)
}

function rpcStatus(error: { message: string; code?: string }): number {
  if (isMissingSchemaError(error.message)) return 503
  if (error.code === '42501') return 403
  if (error.code === '22023') return 400
  if (error.code === '23505') return 409
  if (error.code === '54000') return 429
  return 500
}

function computeDevGrade(
  conceptId: string,
  phase: QuizPhase,
  answersRaw: unknown
):
  | {
      ok: true
      score: number
      masteryAchieved: boolean
      correctCount: number
      total: number
      responses: Array<{
        difficultyType?: string
        isCorrect: boolean
      }>
    }
  | { ok: false; error: string } {
  if (!answersRaw || typeof answersRaw !== 'object' || Array.isArray(answersRaw)) {
    return { ok: false, error: 'Graded answer selections (answers map) are required in dev mode.' }
  }
  const answers = answersRaw as Record<string, unknown>
  const questions = getServerQuizQuestions(conceptId, phase)
  if (questions.length === 0) {
    return { ok: false, error: `No tagged ${phase} questions exist for concept '${conceptId}'.` }
  }

  // Accept answers keyed either by question id or by zero-based question index.
  const answersByQuestionId: Record<string, number> = {}
  questions.forEach((question, index) => {
    const questionId = String(question.id)
    const byId = answers[questionId]
    const byIndex = answers[String(index)]
    const value = typeof byId === 'number' ? byId : byIndex
    if (typeof value === 'number' && Number.isInteger(value)) {
      answersByQuestionId[questionId] = value
    }
  })

  const graded = gradeQuizAnswers(questions, answersByQuestionId)
  const questionById = new Map(questions.map((question) => [String(question.id), question]))
  return {
    ok: true,
    score: graded.score,
    masteryAchieved: graded.score >= MASTERY_THRESHOLD,
    correctCount: graded.correctCount,
    total: graded.total,
    responses: graded.results.map((result) => ({
      difficultyType: questionById.get(result.questionId)?.difficultyType,
      isCorrect: result.isCorrect,
    })),
  }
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
      scope: 'aite:outcome',
      userId: user?.id,
      limit: 60,
      windowMs: 60_000,
    })
    if (limited) return limited

    // Phase 0: the client sends identifiers and (for dev only) answers, never
    // scores, rounds, arms, or propensities. In production the RPC grades from
    // the server-recorded quiz attempt.
    const body = (await req.json()) as {
      courseId?: string
      conceptId?: string
      phase?: QuizPhase
      attemptId?: string | null
      answers?: Record<string, number>
      submissionId?: string
      eventId?: number | null
    }

    const {
      courseId = 'tree-graph-traversals',
      conceptId,
      phase,
      attemptId,
      answers,
      submissionId,
      eventId = null,
    } = body

    if (!conceptId || !phase || !['pre', 'post', 'delayed'].includes(phase)) {
      return NextResponse.json(
        { error: 'Valid conceptId and quiz phase (pre | post | delayed) are required.' },
        { status: 400 }
      )
    }
    if (typeof conceptId !== 'string' || conceptId.length > 120) {
      return NextResponse.json({ error: 'Invalid conceptId.' }, { status: 400 })
    }
    if (typeof courseId !== 'string' || courseId.length > 80) {
      return NextResponse.json({ error: 'Invalid courseId.' }, { status: 400 })
    }

    if (!submissionId || typeof submissionId !== 'string' || submissionId.length < 8) {
      return NextResponse.json(
        { error: 'A unique submissionId is required for idempotent outcome logging.' },
        { status: 400 }
      )
    }
    if (submissionId.length > 120) {
      return NextResponse.json({ error: 'submissionId is too long.' }, { status: 400 })
    }

    if (phase === 'post' && (typeof eventId !== 'number' || !Number.isInteger(eventId))) {
      return NextResponse.json(
        { error: 'A valid decision eventId is required to record a post-intervention outcome.' },
        { status: 400 }
      )
    }

    const attemptIdValue = typeof attemptId === 'string' ? attemptId.trim() : ''
    if (attemptIdValue && !UUID_RE.test(attemptIdValue)) {
      return NextResponse.json({ error: 'Invalid quiz attemptId.' }, { status: 400 })
    }

    let admin = null
    if (user) {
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
    }

    if (user && admin) {
      if (!attemptIdValue) {
        return NextResponse.json(
          {
            error:
              'A server-issued quiz attemptId is required to record an AITE outcome. Reload the quiz and try again.',
          },
          { status: 400 }
        )
      }

      const { data, error } = await admin.rpc('aite_log_outcome', {
        p_user_id: user.id,
        p_course_id: courseId,
        p_concept_id: conceptId,
        p_phase: phase,
        p_submission_id: submissionId,
        p_attempt_id: attemptIdValue,
        p_episode_id: null,
        p_decision_event_id: phase === 'post' ? eventId : null,
      })

      if (error) {
        const status = rpcStatus(error)
        return NextResponse.json(
          {
            error:
              status === 503
                ? 'AITE outcome was NOT saved. Apply lib/db/schema.sql in Supabase SQL Editor and retry.'
                : error.message || 'Could not record the AITE outcome.',
            detail: error.message,
          },
          { status }
        )
      }

      const result = (data || {}) as {
        recorded?: boolean
        duplicate?: boolean
        eventId?: number
        score?: number
        masteryAchieved?: boolean
        round?: number
        experimentGroup?: 'control' | 'aite'
        episodeId?: number | null
        correctCount?: number | null
        totalQuestions?: number | null
        difficultyDiagnosis?: unknown
        interventionHistoryId?: number | null
      }

      // Phase 1: read back the server-owned knowledge state and trigger
      // evaluation updated by aite_log_outcome. Phase 2: read back the
      // persisted diagnosis + latest intervention history entry.
      // Non-blocking if any of these snapshots are unavailable.
      let knowledgeState: ConceptKnowledgeState | null = null
      let trigger: AiteTriggerEvaluation | null = null
      let difficultyDiagnosis: AiteDifficultyDiagnosis | null =
        normalizeDiagnosis(result.difficultyDiagnosis)
      let interventionHistory: InterventionHistoryEntry | null = null
      try {
        const { data: stateRow } = await admin
          .from('concept_knowledge_state')
          .select(
            'concept_id, course_id, p_know, opportunities, correct_count, last_phase, model_version, updated_at'
          )
          .eq('user_id', user.id)
          .eq('concept_id', conceptId)
          .maybeSingle()
        knowledgeState = normalizeKnowledgeState(stateRow)

        const { data: triggerData, error: triggerError } = await admin.rpc(
          'aite_evaluate_trigger',
          {
            p_user_id: user.id,
            p_course_id: courseId,
            p_concept_id: conceptId,
          }
        )
        if (!triggerError) trigger = normalizeTriggerEvaluation(triggerData)
      } catch {
        // Best-effort snapshot; the outcome itself was already persisted.
      }

      try {
        const context = await loadDiagnosisContext(admin, {
          userId: user.id,
          courseId,
          conceptId,
          historyLimit: 10,
        })
        if (!difficultyDiagnosis) difficultyDiagnosis = context.diagnosis
        interventionHistory =
          context.interventionHistory.find(
            (entry) =>
              entry.conceptId === conceptId &&
              (result.interventionHistoryId === null ||
                result.interventionHistoryId === undefined ||
                entry.id === result.interventionHistoryId)
          ) ??
          context.interventionHistory.find((entry) => entry.conceptId === conceptId) ??
          null
      } catch {
        // Diagnosis/history read-back is optional and never blocks the outcome.
      }

      return NextResponse.json({
        recorded: result.recorded ?? true,
        duplicate: Boolean(result.duplicate),
        experimentGroup: result.experimentGroup ?? 'control',
        phase,
        score: Number(result.score ?? 0),
        masteryAchieved: Boolean(result.masteryAchieved),
        correctCount: result.correctCount ?? null,
        totalQuestions: result.totalQuestions ?? null,
        round: result.round ?? 0,
        episodeId: result.episodeId ?? null,
        eventId: result.eventId ?? null,
        knowledgeState,
        difficultyDiagnosis,
        interventionHistoryId: result.interventionHistoryId ?? interventionHistory?.id ?? null,
        interventionHistory,
        ruleSelection: buildRuleSelection(
          difficultyDiagnosis?.difficultyType ?? null,
          interventionHistory?.intervention ?? null
        ),
        trigger,
        remediation: trigger ? buildRemediation(trigger) : null,
      })
    }

    // Dev-only fallback: no authenticated user or no configured service key.
    const graded = computeDevGrade(conceptId, phase, answers)
    if (!graded.ok) {
      return NextResponse.json({ error: graded.error }, { status: 400 })
    }

    const devTrigger = evaluateTriggerLocally({
      conceptId,
      courseId,
      state: null,
      prerequisiteStates: {},
    })
    const devDiagnosis = diagnoseDifficultyFromResponses(conceptId, courseId, graded.responses)

    return NextResponse.json({
      recorded: false,
      duplicate: false,
      experimentGroup: 'control',
      phase,
      score: graded.score,
      masteryAchieved: graded.masteryAchieved,
      correctCount: graded.correctCount,
      totalQuestions: graded.total,
      round: 0,
      episodeId: null,
      eventId: null,
      knowledgeState: null,
      difficultyDiagnosis: devDiagnosis,
      interventionHistoryId: null,
      interventionHistory: null,
      ruleSelection: buildRuleSelection(devDiagnosis.difficultyType ?? null, null),
      trigger: devTrigger,
      remediation: buildRemediation(devTrigger),
      persistenceWarning: user
        ? 'Dev mode: Supabase service credential is not configured, so the outcome was not persisted.'
        : 'Dev mode: no authenticated user, so the outcome was not persisted.',
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to record AITE outcome'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
