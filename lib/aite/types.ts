export type ArmId =
  | 'simulator'
  | 'flashcards'
  | 'ai_tutor'
  | 'game'
  | 'tracer'
  | 'solved_example'
  | 'code_debug_complete'
  | 'podcast'
  | 'text_learning'
  | 'feynman'

export type OutcomeType = 'immediate' | 'delayed' | 'abandoned' | 'rapid_skip'

export interface AiteSelectResult {
  decisionId: string
  duplicate: boolean
  modelVersion: string
  routingMode: string
  chosenArm: ArmId
  eligibleArms: ArmId[]
  propensity: number
  resourceId: string | null
  contextFeatures: Record<string, number>
  ucbScores: Record<string, number>
  fatiguePenalties: Record<string, number>
  tierDetails: Record<string, unknown>
  reason: string
}

export interface AiteOutcomeResult {
  outcomeId: string
  decisionId: string
  duplicate: boolean
  recovered: boolean
  banditUpdated: boolean
  reward: number
  outcomeType: OutcomeType
}
