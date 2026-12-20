import { InterventionModality, QuizPhase, TaggedLearningResource } from '@/lib/courses/types'
import type { AiteRemediation, AiteTriggerEvaluation } from './knowledge'
import type { AiteDifficultyDiagnosis, AiteRuleSelection } from './diagnosis'

export type ExperimentGroup = 'control' | 'aite'
export type AiteEpisodeStatus = 'active' | 'mastered' | 'escalated' | 'abandoned'

export interface BanditArmState {
  arm: InterventionModality
  alpha: number
  beta: number
  pulls: number
}

export interface AiteEpisode {
  id: number
  user_id: string
  course_id: string
  concept_id: string
  experiment_group: ExperimentGroup
  assignment_probability: number
  policy_version: string
  catalog_version: string
  status: AiteEpisodeStatus
  rounds_used: number
  failed_arms: InterventionModality[] | null
  pre_score: number | null
  started_at: string
  ended_at: string | null
  updated_at: string
}

export interface AiteDecision {
  conceptId: string
  experimentGroup: ExperimentGroup
  round: number
  chosenArm: InterventionModality
  propensity: number
  eligibleArms: InterventionModality[]
  excludedArms: InterventionModality[]
  escalatedToFaculty: boolean
  reason: string
  resource: TaggedLearningResource | null
  episodeId?: number | null
  assignmentProbability?: number
  policyVersion?: string
  catalogVersion?: string
  resourceId?: string | null
  eventId?: number | null
  persistenceWarning?: string
  /** Phase 1: trigger-rule outcome (false when prerequisite remediation or hold applies). */
  triggered?: boolean
  trigger?: AiteTriggerEvaluation | null
  triggerEventId?: number | null
  remediation?: AiteRemediation | null
  /** Phase 2: server-owned difficulty diagnosis used to filter eligible interventions. */
  diagnosis?: AiteDifficultyDiagnosis | null
  /** Phase 2: explainable rule-based intervention eligibility context. */
  ruleSelection?: AiteRuleSelection | null
}

export interface AiteOutcomePayload {
  courseId: string
  conceptId: string
  phase: QuizPhase
  attemptId: string
  answers?: Record<string, number>
  submissionId: string
  eventId?: number | null
}

export interface AiteItemResponse {
  itemId: string
  selectedIndex: number
  correctIndex: number
  isCorrect: boolean
  responseTimeMs?: number | null
}
