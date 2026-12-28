export type AssessmentCategory =
  | 'objective'
  | 'programming'
  | 'application'
  | 'diagnostic'
  | 'adaptive'

export type AssessmentPhase =
  | 'pre'
  | 'post'
  | 'confirmation'
  | 'revision'
  | 'practice'
  | 'diagnostic'

export type ItemFormat = 'mcq' | 'multi_select' | 'true_false' | 'code' | 'scenario'
export type HintKind = 'nudge' | 'reveal'
export type CodeLanguage = 'python' | 'java' | 'c' | 'cpp'

export interface HintDefinition {
  level: number
  kind: HintKind
  text: string
}

export interface AssessmentSummary {
  id: string
  courseId: string
  chapterId: string | null
  category: AssessmentCategory
  title: string
  phase: AssessmentPhase | null
  config: Record<string, unknown>
  questionCount: number
}

/**
 * Browser-safe question payload (correct_answer and hint texts are NEVER included).
 */
export interface SanitizedQuestion {
  id: string
  seqOrder: number
  category: AssessmentCategory
  itemFormat: ItemFormat
  difficulty: 'easy' | 'medium' | 'hard'
  difficultyType: string
  phasePool: string | null
  prompt: string
  options: string[] | null
  expectedTimeSec: number
  hintLevels: Array<{ level: number; kind: HintKind }>
  concepts: Array<{ conceptId: string; isPrimary: boolean; isPrereqProbe: boolean }>
  publicTestCases?: Array<{ stdin: string; expectedOut: string; timeLimitMs: number; memoryKb: number }>
  privateTestCaseCount?: number
  promptConfidence: boolean
}

export interface PublicTestCaseResult {
  index: number
  passed: boolean
  status: string
  actualOut: string
  expectedOut: string
  runtimeMs: number | null
}

export interface AttemptSummary {
  answeredCount: number
  correctCount: number
  incorrectCount: number
  skippedCount: number
  totalQuestions: number
  score: number | null
}
