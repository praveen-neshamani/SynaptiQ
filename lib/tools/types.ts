export const TOOL_CATEGORIES = [
  'simulator',
  'flashcards',
  'ai_tutor',
  'game',
  'tracer',
  'solved_example',
  'code_debug_complete',
  'podcast',
  'text_learning',
  'feynman',
] as const

export type ToolCategory = (typeof TOOL_CATEGORIES)[number]
export type CodeDebugMode = 'spot_errors' | 'fill_missing_code'

export interface ToolContract {
  category: ToolCategory
  purpose: string
  supported_concept_types: string[]
  modes: string[]
  input_contract: Record<string, string>
  output_contract: Record<string, string>
  eligibility_rules: string[]
  assessment_evidence_capture: string[]
  error_states: string[]
}

export interface ToolCatalogResponse {
  categories: ToolCategory[]
  code_debug_modes: CodeDebugMode[]
  tools: ToolContract[]
}

export interface ToolEligibilityEntry {
  category: ToolCategory
  is_eligible: boolean
  eligible_for_selection: boolean
  veto_reason: string | null
  selection_veto_reason: string | null
}

export interface ToolEligibilityResponse {
  concept_id: string
  entries: ToolEligibilityEntry[]
  eligible_tools: ToolCategory[]
  selectable_tools: ToolCategory[]
  fallback_tools: ToolCategory[]
  fallback_used: boolean
}

export interface RuntimeSignals {
  audioCapability?: boolean
  micCapability?: boolean
  activeCoding?: boolean
  highFrustration?: boolean
  strictExamMode?: boolean
  readingFatigue?: boolean
  repeatedBounce?: boolean
  lowConfidenceDip?: boolean
  bandwidthOk?: boolean
  calibrationGap?: number
  errorStreak?: number
  hintRatio?: number
  normResponseTime?: number
  mandatoryRetryArm?: ToolCategory | null
}

export const TOOL_ACTIVITY_EVENTS = [
  'tool_started',
  'simulation_action',
  'tool_completed',
  'flashcard_reviewed',
  'tutor_message',
  'answer_submitted',
  'trace_step_viewed',
  'tool_progress',
  'debug_fix_submitted',
  'podcast_segment_completed',
  'reading_check_submitted',
  'reflection_submitted',
] as const

export type ToolActivityEvent = (typeof TOOL_ACTIVITY_EVENTS)[number]

export interface GroundingChunk {
  source_type: 'concept' | 'objective' | 'resource' | 'question'
  title: string
  content: string
  resource_id?: string | null
  tool_category?: string | null
}

export interface TutorSsePayload {
  delta?: string
  reply?: string
  model_used?: string
  fallback_level?: 'primary' | 'secondary'
  used_fallback?: boolean
  prompt_version?: string
  error?: string
}

export interface FeynmanEvaluationResponse {
  verdict: 'strong' | 'developing' | 'needs_review'
  clarity_score: number
  accuracy_score: number
  missing_concepts: string[]
  misconceptions: string[]
  follow_up_question: string
  feedback: string
  model_used: string
  fallback_level: 'primary' | 'secondary'
  prompt_version: string
}

export interface GeneratedAssessmentResponse {
  concept_id: string
  difficulty: 'easy' | 'medium' | 'hard'
  questions: Array<{
    prompt: string
    options: string[]
    correct_index: number
    difficulty: 'easy' | 'medium' | 'hard'
    explanation: string
  }>
  model_used: string
  fallback_level: 'primary' | 'secondary'
  review_required: boolean
  question_status: 'draft'
  prompt_version: string
}
