import type {
  AssessmentCategory,
  AssessmentPhase,
  AttemptSummary,
  HintDefinition,
  ItemFormat,
  SanitizedQuestion,
} from '@/lib/assessment/types'

/**
 * Determines whether to prompt for selective pre-submit confidence (§7.5):
 * - Always during diagnostic and confirmation evaluations
 * - Every 3rd-4th item in other assessments
 */
export function shouldPromptConfidence(params: {
  category: AssessmentCategory
  phase: AssessmentPhase | null
  questionIndex: number
  config?: Record<string, unknown>
}): boolean {
  if (params.config?.confidence_all === true) return true
  if (params.category === 'diagnostic' || params.phase === 'confirmation') return true
  const everyN = Number(params.config?.confidence_every_n)
  if (Number.isInteger(everyN) && everyN > 0) {
    return (params.questionIndex + 1) % everyN === 0
  }
  return (params.questionIndex + 1) % 3 === 0
}

/**
 * Server-side grading for objective, diagnostic, adaptive, and MCQ-backed scenario items.
 * Returns null if item must be evaluated by Judge0 code runner or rubric LLM evaluator.
 */
export function gradeObjectiveResponse(
  itemFormat: ItemFormat,
  submittedAnswer: unknown,
  correctAnswer: Record<string, unknown>
): boolean | null {
  if (!correctAnswer || typeof correctAnswer !== 'object') return null

  if (itemFormat === 'code') return null

  if (itemFormat === 'mcq' || itemFormat === 'scenario') {
    const expectedIndex = correctAnswer.index
    if (typeof expectedIndex !== 'number') return null
    const chosen =
      typeof submittedAnswer === 'number'
        ? submittedAnswer
        : typeof (submittedAnswer as { index?: unknown } | null)?.index === 'number'
          ? (submittedAnswer as { index: number }).index
          : null
    if (chosen === null) return false
    return chosen === expectedIndex
  }

  if (itemFormat === 'true_false') {
    const expectedVal = correctAnswer.value
    if (typeof expectedVal !== 'boolean') return null
    if (typeof submittedAnswer === 'boolean') return submittedAnswer === expectedVal
    const wrapped = (submittedAnswer as { value?: unknown; index?: unknown } | null)
    if (typeof wrapped?.value === 'boolean') return wrapped.value === expectedVal
    if (typeof wrapped?.index === 'number') return (wrapped.index === 0) === expectedVal
    return false
  }

  if (itemFormat === 'multi_select') {
    const expected = correctAnswer.indices
    if (!Array.isArray(expected)) return null
    const rawList = Array.isArray(submittedAnswer)
      ? submittedAnswer
      : Array.isArray((submittedAnswer as { indices?: unknown } | null)?.indices)
        ? (submittedAnswer as { indices: unknown[] }).indices
        : null
    if (!rawList) return false
    const expSet = new Set(expected.map(Number))
    const gotSet = new Set(rawList.map(Number))
    if (expSet.size !== gotSet.size) return false
    for (const v of expSet) {
      if (!gotSet.has(v)) return false
    }
    return true
  }

  return null
}

/**
 * Summarizes an attempt from persisted responses.
 * CRITICAL INVARIANT (§7.7): skipped questions are NEVER counted as incorrect.
 */
export function summarizeAttemptScore(
  responses: Array<{ status: 'answered' | 'skipped'; is_correct: boolean | null }>,
  totalQuestions: number
): AttemptSummary {
  let answeredCount = 0
  let correctCount = 0
  let incorrectCount = 0
  let skippedCount = 0

  for (const r of responses) {
    if (r.status === 'skipped') {
      skippedCount += 1
      continue
    }
    answeredCount += 1
    if (r.is_correct === true) correctCount += 1
    else if (r.is_correct === false) incorrectCount += 1
  }

  const gradedCount = correctCount + incorrectCount
  const score = gradedCount > 0 ? Number((correctCount / gradedCount).toFixed(4)) : null

  return {
    answeredCount,
    correctCount,
    incorrectCount,
    skippedCount,
    totalQuestions,
    score,
  }
}

/**
 * Strips `correct_answer`, `rubric`, `explanation`, and hint texts before returning
 * a question to the browser.
 */
export function stripAnswerKey(params: {
  row: {
    id: string
    category: AssessmentCategory
    item_format: ItemFormat
    difficulty: 'easy' | 'medium' | 'hard'
    difficulty_type: string
    phase_pool: string | null
    prompt: string
    options: unknown
    expected_time_sec: number
    hints: unknown
  }
  seqOrder: number
  concepts: Array<{ conceptId: string; isPrimary: boolean; isPrereqProbe: boolean }>
  promptConfidence: boolean
  publicTestCases?: Array<{ stdin: string; expectedOut: string; timeLimitMs: number; memoryKb: number }>
  privateTestCaseCount?: number
}): SanitizedQuestion {
  const rawHints = Array.isArray(params.row.hints) ? (params.row.hints as HintDefinition[]) : []
  return {
    id: params.row.id,
    seqOrder: params.seqOrder,
    category: params.row.category,
    itemFormat: params.row.item_format,
    difficulty: params.row.difficulty,
    difficultyType: params.row.difficulty_type,
    phasePool: params.row.phase_pool ?? null,
    prompt: params.row.prompt,
    options: Array.isArray(params.row.options) ? (params.row.options as string[]) : null,
    expectedTimeSec: Number(params.row.expected_time_sec ?? 60),
    hintLevels: rawHints.map((h) => ({ level: Number(h.level), kind: h.kind })),
    concepts: params.concepts,
    promptConfidence: params.promptConfidence,
    ...(params.publicTestCases ? { publicTestCases: params.publicTestCases } : {}),
    ...(typeof params.privateTestCaseCount === 'number'
      ? { privateTestCaseCount: params.privateTestCaseCount }
      : {}),
  }
}
