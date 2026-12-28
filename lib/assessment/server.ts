import { getAuraAdmin } from '@/lib/supabase/aura-admin'
import {
  gradeObjectiveResponse,
  shouldPromptConfidence,
  stripAnswerKey,
  summarizeAttemptScore,
} from '@/lib/assessment/grading'
import { executeAgainstJudge0, type TestCaseRow } from '@/lib/assessment/judge0'
import type {
  AssessmentCategory,
  AssessmentPhase,
  AssessmentSummary,
  CodeLanguage,
  HintDefinition,
  SanitizedQuestion,
} from '@/lib/assessment/types'

export async function listAssessments(params: {
  courseId?: string
  category?: string
  phase?: string
  includeDrafts: boolean
}): Promise<AssessmentSummary[]> {
  const db = getAuraAdmin()

  let query = db
    .from('assessments')
    .select('id, course_id, chapter_id, category, title, phase, config, review_status')
    .order('course_id', { ascending: true })
    .order('category', { ascending: true })
    .order('id', { ascending: true })

  if (params.courseId) query = query.eq('course_id', params.courseId)
  if (params.category) query = query.eq('category', params.category)
  if (params.phase) query = query.eq('phase', params.phase)
  if (!params.includeDrafts) query = query.eq('review_status', 'approved')

  const { data: rows, error } = await query
  if (error) throw error

  const ids = (rows ?? []).map((r: any) => r.id as string)
  const counts = new Map<string, number>()

  if (ids.length > 0) {
    const { data: aqRows, error: aqErr } = await db
      .from('assessment_questions')
      .select('assessment_id')
      .in('assessment_id', ids)
    if (aqErr) throw aqErr
    for (const aq of aqRows ?? []) {
      counts.set(aq.assessment_id, (counts.get(aq.assessment_id) ?? 0) + 1)
    }
  }

  return (rows ?? []).map((r: any) => ({
    id: r.id,
    courseId: r.course_id,
    chapterId: r.chapter_id ?? null,
    category: r.category as AssessmentCategory,
    title: r.title,
    phase: (r.phase ?? null) as AssessmentPhase | null,
    config: (r.config ?? {}) as Record<string, unknown>,
    questionCount: counts.get(r.id) ?? 0,
  }))
}

export async function loadSanitizedAssessment(assessmentId: string): Promise<{
  assessment: AssessmentSummary | null
  questions: SanitizedQuestion[]
}> {
  const db = getAuraAdmin()

  const { data: aRow, error: aErr } = await db
    .from('assessments')
    .select('id, course_id, chapter_id, category, title, phase, config, review_status')
    .eq('id', assessmentId)
    .maybeSingle()

  if (aErr) throw aErr
  if (!aRow) return { assessment: null, questions: [] }

  const { data: aqRows, error: aqErr } = await db
    .from('assessment_questions')
    .select('question_id, seq_order')
    .eq('assessment_id', assessmentId)
    .order('seq_order', { ascending: true })

  if (aqErr) throw aqErr

  const qIds = (aqRows ?? []).map((r: any) => r.question_id as string)
  if (qIds.length === 0) {
    return {
      assessment: {
        id: aRow.id,
        courseId: aRow.course_id,
        chapterId: aRow.chapter_id ?? null,
        category: aRow.category,
        title: aRow.title,
        phase: aRow.phase ?? null,
        config: (aRow.config ?? {}) as Record<string, unknown>,
        questionCount: 0,
      },
      questions: [],
    }
  }

  const [qRes, qcmRes, tcRes] = await Promise.all([
    // NEVER select correct_answer in browser-facing loaders
    db
      .from('question_bank')
      .select(
        'id, category, item_format, difficulty, difficulty_type, phase_pool, prompt, options, expected_time_sec, hints'
      )
      .in('id', qIds),
    db
      .from('question_concept_map')
      .select('question_id, concept_id, is_primary, is_prereq_probe')
      .in('question_id', qIds),
    db
      .from('programming_test_cases')
      .select('question_id, stdin, expected_out, is_private, time_limit_ms, memory_kb')
      .in('question_id', qIds),
  ])

  if (qRes.error) throw qRes.error
  if (qcmRes.error) throw qcmRes.error
  if (tcRes.error) throw tcRes.error

  const qMap = new Map<string, any>((qRes.data ?? []).map((q: any) => [q.id, q]))
  const conceptsByQ = new Map<
    string,
    Array<{ conceptId: string; isPrimary: boolean; isPrereqProbe: boolean }>
  >()
  for (const row of qcmRes.data ?? []) {
    const list = conceptsByQ.get(row.question_id) ?? []
    list.push({
      conceptId: row.concept_id,
      isPrimary: Boolean(row.is_primary),
      isPrereqProbe: Boolean(row.is_prereq_probe),
    })
    conceptsByQ.set(row.question_id, list)
  }

  const publicTcByQ = new Map<
    string,
    Array<{ stdin: string; expectedOut: string; timeLimitMs: number; memoryKb: number }>
  >()
  const privateCountByQ = new Map<string, number>()
  for (const tc of tcRes.data ?? []) {
    if (tc.is_private) {
      privateCountByQ.set(tc.question_id, (privateCountByQ.get(tc.question_id) ?? 0) + 1)
    } else {
      const list = publicTcByQ.get(tc.question_id) ?? []
      list.push({
        stdin: tc.stdin,
        expectedOut: tc.expected_out,
        timeLimitMs: Number(tc.time_limit_ms),
        memoryKb: Number(tc.memory_kb),
      })
      publicTcByQ.set(tc.question_id, list)
    }
  }

  const config = (aRow.config ?? {}) as Record<string, unknown>
  const questions: SanitizedQuestion[] = []
  ;(aqRows ?? []).forEach((aq: any, idx: number) => {
    const qRow = qMap.get(aq.question_id)
    if (!qRow) return
    questions.push(
      stripAnswerKey({
        row: qRow,
        seqOrder: Number(aq.seq_order),
        concepts: conceptsByQ.get(qRow.id) ?? [],
        promptConfidence: shouldPromptConfidence({
          category: aRow.category,
          phase: aRow.phase ?? null,
          questionIndex: idx,
          config,
        }),
        ...(qRow.item_format === 'code'
          ? {
              publicTestCases: publicTcByQ.get(qRow.id) ?? [],
              privateTestCaseCount: privateCountByQ.get(qRow.id) ?? 0,
            }
          : {}),
      })
    )
  })

  return {
    assessment: {
      id: aRow.id,
      courseId: aRow.course_id,
      chapterId: aRow.chapter_id ?? null,
      category: aRow.category,
      title: aRow.title,
      phase: aRow.phase ?? null,
      config,
      questionCount: questions.length,
    },
    questions,
  }
}

export async function createOrResumeAttempt(params: {
  userId: string
  assessmentId: string
  conceptId?: string | null
}) {
  const db = getAuraAdmin()

  const { data: assessment, error: aErr } = await db
    .from('assessments')
    .select('id, phase, review_status')
    .eq('id', params.assessmentId)
    .maybeSingle()
  if (aErr) throw aErr
  if (!assessment || assessment.review_status !== 'approved') return null

  const { data: existing } = await db
    .from('assessment_attempts')
    .select('*')
    .eq('user_id', params.userId)
    .eq('assessment_id', params.assessmentId)
    .eq('status', 'in_progress')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (existing) return existing

  const { count } = await db
    .from('assessment_questions')
    .select('question_id', { count: 'exact', head: true })
    .eq('assessment_id', params.assessmentId)

  const { data: created, error: createErr } = await db
    .from('assessment_attempts')
    .insert({
      user_id: params.userId,
      assessment_id: params.assessmentId,
      concept_id: params.conceptId ?? null,
      phase: assessment.phase ?? null,
      status: 'in_progress',
      total_questions: count ?? 0,
      expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
    })
    .select('*')
    .single()

  if (createErr) throw createErr
  return created
}

export async function persistQuestionResponse(params: {
  userId: string
  attemptId: string
  questionId: string
  status: 'answered' | 'skipped'
  submittedAnswer?: unknown
  confidencePre?: number | null
  responseTimeMs?: number | null
  idempotencyKey?: string | null
}) {
  const db = getAuraAdmin()

  // Idempotency replay check
  if (params.idempotencyKey) {
    const { data: prior } = await db
      .from('question_responses')
      .select('id, status, is_correct, concept_id, created_at')
      .eq('idempotency_key', params.idempotencyKey)
      .eq('user_id', params.userId)
      .maybeSingle()
    if (prior) return { duplicate: true, response: prior }
  }

  // Verify attempt ownership & active state
  const { data: attempt, error: attErr } = await db
    .from('assessment_attempts')
    .select('id, user_id, assessment_id, status')
    .eq('id', params.attemptId)
    .maybeSingle()

  if (attErr) throw attErr
  if (!attempt || attempt.user_id !== params.userId) {
    return { errorStatus: 404, error: 'Attempt not found.' }
  }
  if (attempt.status !== 'in_progress') {
    return { errorStatus: 409, error: 'Attempt is no longer open for submissions.' }
  }

  // Verify question belongs to attempt's assessment and fetch server-only grading info
  const [aqCheck, qRes, qcmRes, hintRes] = await Promise.all([
    db
      .from('assessment_questions')
      .select('question_id')
      .eq('assessment_id', attempt.assessment_id)
      .eq('question_id', params.questionId)
      .maybeSingle(),
    db
      .from('question_bank')
      .select('id, item_format, correct_answer')
      .eq('id', params.questionId)
      .maybeSingle(),
    db
      .from('question_concept_map')
      .select('concept_id, is_primary')
      .eq('question_id', params.questionId),
    db
      .from('hint_usage_logs')
      .select('hint_kind')
      .eq('user_id', params.userId)
      .eq('attempt_id', params.attemptId)
      .eq('question_id', params.questionId),
  ])

  if (!aqCheck.data || !qRes.data) {
    return { errorStatus: 404, error: 'Question does not belong to this assessment.' }
  }

  const primaryConcept =
    (qcmRes.data ?? []).find((c: any) => c.is_primary)?.concept_id ??
    (qcmRes.data ?? [])[0]?.concept_id ??
    null

  let nudgeCount = 0
  let revealCount = 0
  for (const h of hintRes.data ?? []) {
    if (h.hint_kind === 'nudge') nudgeCount += 1
    else if (h.hint_kind === 'reveal') revealCount += 1
  }

  // Skipped != incorrect (§7.7)
  const isCorrect =
    params.status === 'skipped'
      ? null
      : gradeObjectiveResponse(
          qRes.data.item_format,
          params.submittedAnswer,
          (qRes.data.correct_answer ?? {}) as Record<string, unknown>
        )

  if (params.status === 'answered' && isCorrect === null) {
    return {
      errorStatus: 400,
      error: 'This question requires code execution via /api/v1/submissions/code.',
    }
  }

  const { data: saved, error: saveErr } = await db
    .from('question_responses')
    .upsert(
      {
        attempt_id: params.attemptId,
        user_id: params.userId,
        question_id: params.questionId,
        concept_id: primaryConcept,
        status: params.status,
        submitted_answer: params.status === 'skipped' ? null : (params.submittedAnswer ?? null),
        is_correct: isCorrect,
        confidence_pre: params.confidencePre ?? null,
        response_time_ms: params.responseTimeMs ?? null,
        hints_nudge_count: nudgeCount,
        hints_reveal_count: revealCount,
        idempotency_key: params.idempotencyKey ?? null,
      },
      { onConflict: 'attempt_id,question_id' }
    )
    .select('id, status, is_correct, concept_id, hints_nudge_count, hints_reveal_count, created_at')
    .single()

  if (saveErr) throw saveErr
  return { duplicate: false, response: saved }
}

export async function requestHintAndLog(params: {
  userId: string
  attemptId?: string | null
  questionId: string
  level: number
}) {
  const db = getAuraAdmin()

  const [qRes, qcmRes] = await Promise.all([
    db.from('question_bank').select('id, hints').eq('id', params.questionId).maybeSingle(),
    db
      .from('question_concept_map')
      .select('concept_id, is_primary')
      .eq('question_id', params.questionId),
  ])

  if (qRes.error) throw qRes.error
  if (!qRes.data) return null

  const hints = Array.isArray(qRes.data.hints) ? (qRes.data.hints as HintDefinition[]) : []
  const match = hints.find((h) => Number(h.level) === params.level)
  if (!match) return null

  const primaryConcept =
    (qcmRes.data ?? []).find((c: any) => c.is_primary)?.concept_id ??
    (qcmRes.data ?? [])[0]?.concept_id ??
    null

  await db.from('hint_usage_logs').insert({
    user_id: params.userId,
    attempt_id: params.attemptId ?? null,
    question_id: params.questionId,
    concept_id: primaryConcept,
    hint_level: Number(match.level),
    hint_kind: match.kind,
  })

  return {
    questionId: params.questionId,
    level: Number(match.level),
    kind: match.kind,
    text: match.text,
  }
}

export async function persistAndExecuteCode(params: {
  userId: string
  attemptId?: string | null
  questionId: string
  language: CodeLanguage
  sourceCode: string
  idempotencyKey?: string | null
}) {
  const db = getAuraAdmin()

  if (params.idempotencyKey) {
    const { data: prior } = await db
      .from('code_submissions')
      .select(
        'id, execution_status, public_results, private_pass_count, private_total, runtime_ms, memory_kb, stderr_summary, created_at'
      )
      .eq('idempotency_key', params.idempotencyKey)
      .eq('user_id', params.userId)
      .maybeSingle()
    if (prior) return { duplicate: true, serviceUnavailable: false, submission: prior }
  }

  // Step 1: Verify question & test cases exist
  const { data: qRow, error: qErr } = await db
    .from('question_bank')
    .select('id, item_format')
    .eq('id', params.questionId)
    .maybeSingle()
  if (qErr) throw qErr
  if (!qRow || qRow.item_format !== 'code') {
    return { errorStatus: 404, error: 'Programming question not found.' }
  }

  const { data: testCases, error: tcErr } = await db
    .from('programming_test_cases')
    .select('stdin, expected_out, is_private, time_limit_ms, memory_kb')
    .eq('question_id', params.questionId)
    .order('is_private', { ascending: true })
  if (tcErr) throw tcErr

  // Step 2: PERSIST FIRST before calling Judge0 (§11 & §19.4 — zero silent loss!)
  const { data: queued, error: insErr } = await db
    .from('code_submissions')
    .insert({
      user_id: params.userId,
      attempt_id: params.attemptId ?? null,
      question_id: params.questionId,
      language: params.language,
      source_code: params.sourceCode,
      execution_status: 'queued',
      private_total: (testCases ?? []).filter((t: any) => t.is_private).length,
      idempotency_key: params.idempotencyKey ?? null,
    })
    .select('id, created_at')
    .single()
  if (insErr) throw insErr

  // Step 3: Execute via Judge0 (fails gracefully with submission preserved)
  const evalResult = await executeAgainstJudge0({
    language: params.language,
    sourceCode: params.sourceCode,
    testCases: (testCases ?? []) as TestCaseRow[],
  })

  const { data: updated, error: updErr } = await db
    .from('code_submissions')
    .update({
      execution_status: evalResult.executionStatus,
      public_results: evalResult.publicResults,
      private_pass_count: evalResult.privatePassCount,
      private_total: evalResult.privateTotal,
      runtime_ms: evalResult.runtimeMs,
      memory_kb: evalResult.memoryKb,
      stderr_summary: evalResult.stderrSummary,
    })
    .eq('id', queued.id)
    .select(
      'id, execution_status, public_results, private_pass_count, private_total, runtime_ms, memory_kb, stderr_summary, created_at'
    )
    .single()
  if (updErr) throw updErr

  return {
    duplicate: false,
    serviceUnavailable: evalResult.serviceUnavailable,
    submission: updated,
  }
}

export async function finalizeAttempt(params: { userId: string; attemptId: string }) {
  const db = getAuraAdmin()

  const { data: attempt, error: attErr } = await db
    .from('assessment_attempts')
    .select('id, user_id, assessment_id, status, total_questions, score, answered_count, skipped_count')
    .eq('id', params.attemptId)
    .maybeSingle()

  if (attErr) throw attErr
  if (!attempt || attempt.user_id !== params.userId) {
    return { errorStatus: 404, error: 'Attempt not found.' }
  }

  if (attempt.status === 'submitted') {
    return {
      duplicate: true,
      attempt,
      summary: {
        answeredCount: attempt.answered_count,
        skippedCount: attempt.skipped_count,
        totalQuestions: attempt.total_questions,
        score: attempt.score !== null ? Number(attempt.score) : null,
      },
    }
  }

  const { data: responses, error: rErr } = await db
    .from('question_responses')
    .select('status, is_correct')
    .eq('attempt_id', params.attemptId)
  if (rErr) throw rErr

  const summary = summarizeAttemptScore(
    (responses ?? []) as Array<{ status: 'answered' | 'skipped'; is_correct: boolean | null }>,
    Number(attempt.total_questions ?? 0)
  )

  const { data: updated, error: updErr } = await db
    .from('assessment_attempts')
    .update({
      status: 'submitted',
      score: summary.score,
      answered_count: summary.answeredCount,
      skipped_count: summary.skippedCount,
      submitted_at: new Date().toISOString(),
    })
    .eq('id', params.attemptId)
    .select('id, assessment_id, phase, status, score, answered_count, skipped_count, total_questions, submitted_at')
    .single()
  if (updErr) throw updErr

  return { duplicate: false, attempt: updated, summary }
}
