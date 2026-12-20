import { getPhasedQuizQuestions } from './phased-quizzes'
import { PublicQuizQuestion, QuizPhase, QuizQuestion } from './types'

/**
 * Server-only quiz bank access.
 * The answer keys (correctIndex + explanation) in lib/courses/phased-quizzes.ts
 * must never be imported into a client component.
 */
export function getServerQuizQuestions(
  conceptId: string,
  phase: QuizPhase
): QuizQuestion[] {
  const questions = getPhasedQuizQuestions(conceptId, phase, [])
  return questions.map((q, idx) => ({
    ...q,
    id: q.id || `${conceptId}-${phase}-${idx + 1}`,
    conceptId,
    phase,
  }))
}

export function toPublicQuizQuestion(q: QuizQuestion): PublicQuizQuestion {
  const { correctIndex: _correctIndex, explanation: _explanation, ...publicFields } = q
  return publicFields
}

export function gradeQuizAnswers(
  questions: QuizQuestion[],
  answers: Record<string, number>
): { correctCount: number; total: number; score: number; results: Array<{ questionId: string; correctIndex: number; selectedIndex: number; isCorrect: boolean }> } {
  let correctCount = 0
  const results = questions.map((q) => {
    const questionId = String(q.id)
    const raw = answers[questionId]
    const selectedIndex =
      typeof raw === 'number' && Number.isInteger(raw) ? raw : -1
    const isCorrect = selectedIndex === q.correctIndex
    if (isCorrect) correctCount += 1
    return { questionId, correctIndex: q.correctIndex, selectedIndex, isCorrect }
  })
  const total = questions.length
  const score = total > 0 ? Number((correctCount / total).toFixed(4)) : 0
  return { correctCount, total, score, results }
}
