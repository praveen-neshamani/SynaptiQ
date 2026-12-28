export type MasteryStatus =
  | 'unseen'
  | 'learning'
  | 'eligible_for_confirmation'
  | 'confirmed'
  | 'needs_revision'

export type EvidenceDirection = 'positive' | 'negative' | 'neutral'
export type CalibrationFlag = 'aligned' | 'overconfident' | 'underconfident' | 'not_collected'

export interface MasteryEstimateInput {
  userId: string
  conceptId: string
  priorProb: number
  priorEvidenceCount: number
  currentStatus: MasteryStatus
  lastEvidenceAt: string | null
  responseStatus: 'answered' | 'skipped'
  isCorrect: boolean | null
  difficulty: 'easy' | 'medium' | 'hard'
  hintsNudgeCount: number
  hintsRevealCount: number
  responseTimeMs: number | null
  expectedTimeSec: number
  confidencePre: number | null
  decayLambda: number | null
  isConfirmationPass?: boolean
  retainedOnRevision?: boolean
  modelVersion?: string
}

export interface MasteryEstimateOutput {
  source: 'fastapi'
  userId: string
  conceptId: string
  priorProb: number
  decayedPriorProb: number
  posteriorProb: number
  status: MasteryStatus
  evidenceWeight: number
  hintFactor: number
  rapidGuessFlagged: boolean
  direction: EvidenceDirection
  calibrationFlag: CalibrationFlag
  eligibleForConfirmation: boolean
  elapsedDays: number
  modelVersion: string
  rationale: string
}
