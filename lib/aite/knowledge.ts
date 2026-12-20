/**
 * AITE Phase 1 — Knowledge tracing (BKT-lite), prerequisite graph, and
 * prerequisite-aware trigger rules.
 *
 * Keep these constants in sync with the SQL trigger/RPCs in lib/db/schema.sql:
 *   p_init = 0.25, p_transit = 0.15, p_slip = 0.10, p_guess = 0.20
 *   mastery threshold = 0.80, prerequisite threshold = 0.60, trigger ceiling = 0.95
 *   knowledge model version = bkt-lite-v1, trigger policy = aite-trigger-v1
 */
export const AITE_KNOWLEDGE_MODEL_VERSION = 'bkt-lite-v1'
export const AITE_TRIGGER_POLICY_VERSION = 'aite-trigger-v1'

export const BKT_P_INIT = 0.25
export const BKT_P_TRANSIT = 0.15
export const BKT_P_SLIP = 0.1
export const BKT_P_GUESS = 0.2

export const KNOWLEDGE_MASTERY_THRESHOLD = 0.8
export const PREREQUISITE_READY_THRESHOLD = 0.6
export const TRIGGER_CEILING = 0.95

export type PrerequisiteStatusValue = 'ready' | 'deficit' | 'unassessed'
export type TriggerRecommendedAction = 'intervene' | 'remediate_prerequisite' | 'no_trigger'
export type KnowledgeLastPhase = 'pre' | 'post' | 'delayed'

export interface ConceptKnowledgeState {
  conceptId: string
  courseId: string
  pKnow: number
  opportunities: number
  correctCount: number
  lastPhase: KnowledgeLastPhase | null
  modelVersion: string
  updatedAt?: string
}

export interface PrerequisiteEvaluation {
  conceptId: string
  label: string
  courseId: string
  status: PrerequisiteStatusValue
  pKnow: number | null
  opportunities: number
}

export interface AiteTriggerEvaluation {
  conceptId: string
  courseId: string
  modelVersion: string
  triggerPolicyVersion: string
  pKnow: number
  estimatedMastery: number
  opportunities: number
  correctCount: number
  masteryThreshold: number
  prerequisiteThreshold: number
  prerequisites: PrerequisiteEvaluation[]
  prerequisiteDeficits: string[]
  shouldTrigger: boolean
  recommendedAction: TriggerRecommendedAction
  remediationConceptId: string | null
  remediationCourseId: string | null
  reason: string
}

export interface AiteRemediation {
  conceptId: string
  label: string
  courseId: string
  path: string
}

export interface ConceptKnowledgeSummary {
  conceptId: string
  courseId: string
  learners: number
  avgEstimatedMastery: number
  avgOpportunities: number
  masteryRate: number
  needsSupportRate: number
  prerequisiteDeficitCount: number
}

export interface ConceptPrerequisiteDeficit {
  conceptId: string
  prerequisiteConceptId: string
  prerequisiteCourseId: string
  learnersWithDeficit: number
}

export interface ConceptPrerequisiteEdge {
  conceptId: string
  prerequisiteConceptId: string
  courseId: string
  prerequisiteCourseId: string
}

export interface AiteKnowledgeAnalytics {
  modelVersion: string
  triggerPolicyVersion: string
  masteryThreshold: number
  prerequisiteThreshold: number
  totalTrackedStates: number
  learnersTracked: number
  avgEstimatedMastery: number
  masteryRate: number
  needsSupportRate: number
  concepts: ConceptKnowledgeSummary[]
  prerequisiteDeficits: ConceptPrerequisiteDeficit[]
  prerequisiteGraph: ConceptPrerequisiteEdge[]
}

export const CONCEPT_LABELS: Record<string, string> = {
  bfs: 'Breadth-First Search (BFS)',
  dfs: 'Depth-First Search (DFS)',
  bst: 'Binary Search Tree (BST)',
  insertion_sort: 'Insertion Sort',
  max_min_heap: 'Min / Max Heap',
  fund_queue: 'Queue Fundamentals',
  fund_stack: 'Stack Fundamentals',
  fund_tree: 'Tree Fundamentals',
}

export const CONCEPT_COURSES: Record<string, string> = {
  bfs: 'tree-graph-traversals',
  dfs: 'tree-graph-traversals',
  bst: 'tree-graph-traversals',
  insertion_sort: 'sorting-searching',
  max_min_heap: 'sorting-searching',
  fund_queue: 'tree-graph-traversals',
  fund_stack: 'tree-graph-traversals',
  fund_tree: 'tree-graph-traversals',
}

/**
 * Prerequisite graph mirrored from public.concept_prerequisites.
 * Unassessed prerequisites are surfaced as unknown but do not block AITE.
 */
export const CONCEPT_PREREQUISITE_GRAPH: Record<string, string[]> = {
  bfs: ['fund_queue'],
  dfs: ['fund_stack'],
  bst: ['fund_tree'],
  max_min_heap: ['fund_tree'],
}

export function conceptLabel(conceptId: string): string {
  return (
    CONCEPT_LABELS[conceptId] ||
    conceptId
      .split('_')
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ')
  )
}

export function getConceptCourseId(conceptId: string): string {
  return CONCEPT_COURSES[conceptId] || 'tree-graph-traversals'
}

export function getPrerequisiteIds(conceptId: string): string[] {
  return CONCEPT_PREREQUISITE_GRAPH[conceptId] || []
}

export function remediationPath(conceptId: string, courseId?: string): string {
  const course = courseId || getConceptCourseId(conceptId)
  return `/learn?course=${encodeURIComponent(course)}&concept=${encodeURIComponent(conceptId)}`
}

/**
 * Single-item BKT posterior + learning transition (reference implementation;
 * the SQL trigger is authoritative for persisted state).
 */
export function bktUpdate(pKnow: number, isCorrect: boolean): number {
  const prior = Math.min(1, Math.max(0, pKnow))
  const posterior = isCorrect
    ? (prior * (1 - BKT_P_SLIP)) /
      Math.max(prior * (1 - BKT_P_SLIP) + (1 - prior) * BKT_P_GUESS, Number.EPSILON)
    : (prior * BKT_P_SLIP) /
      Math.max(prior * BKT_P_SLIP + (1 - prior) * (1 - BKT_P_GUESS), Number.EPSILON)
  const afterLearning = posterior + (1 - posterior) * BKT_P_TRANSIT
  return Math.min(1, Math.max(0, Number(afterLearning.toFixed(5))))
}

/**
 * Mirrors public.aite_evaluate_trigger for dev fallback only. In production
 * the SQL RPC is authoritative.
 */
export function evaluateTriggerLocally(params: {
  conceptId: string
  courseId?: string
  state: ConceptKnowledgeState | null
  prerequisiteStates?: Record<string, ConceptKnowledgeState | null>
}): AiteTriggerEvaluation {
  const { conceptId, state, prerequisiteStates = {} } = params
  const courseId = params.courseId || getConceptCourseId(conceptId)
  const pKnow = state?.pKnow ?? BKT_P_INIT
  const opportunities = state?.opportunities ?? 0
  const correctCount = state?.correctCount ?? 0

  const prerequisiteDeficits: string[] = []
  const prerequisites: PrerequisiteEvaluation[] = getPrerequisiteIds(conceptId).map(
    (prerequisiteId) => {
      const prerequisiteState = prerequisiteStates[prerequisiteId] ?? null
      if (!prerequisiteState) {
        return {
          conceptId: prerequisiteId,
          label: conceptLabel(prerequisiteId),
          courseId: getConceptCourseId(prerequisiteId),
          status: 'unassessed',
          pKnow: null,
          opportunities: 0,
        }
      }
      const ready = prerequisiteState.pKnow >= PREREQUISITE_READY_THRESHOLD
      if (!ready) prerequisiteDeficits.push(prerequisiteId)
      return {
        conceptId: prerequisiteId,
        label: conceptLabel(prerequisiteId),
        courseId: prerequisiteState.courseId || getConceptCourseId(prerequisiteId),
        status: ready ? 'ready' : 'deficit',
        pKnow: prerequisiteState.pKnow,
        opportunities: prerequisiteState.opportunities,
      }
    }
  )

  let shouldTrigger = true
  let recommendedAction: TriggerRecommendedAction = 'intervene'
  let remediationConceptId: string | null = null
  let remediationCourseId: string | null = null
  let reason = `Estimated knowledge ${Math.round(pKnow * 100)}% is below the ${Math.round(
    KNOWLEDGE_MASTERY_THRESHOLD * 100
  )}% mastery target and prerequisites are ready; AITE intervention triggered.`

  if (prerequisiteDeficits.length > 0) {
    shouldTrigger = false
    recommendedAction = 'remediate_prerequisite'
    remediationConceptId = prerequisiteDeficits[0]
    remediationCourseId = getConceptCourseId(remediationConceptId)
    reason = `Estimated prerequisite knowledge for ${conceptLabel(
      remediationConceptId
    )} is below ${Math.round(
      PREREQUISITE_READY_THRESHOLD * 100
    )}%; review the prerequisite before starting an AITE intervention.`
  } else if (pKnow >= TRIGGER_CEILING && opportunities >= 3) {
    shouldTrigger = false
    recommendedAction = 'no_trigger'
    reason = `Estimated knowledge is already high (${Math.round(
      pKnow * 100
    )}%); a repeat intervention is unlikely to add value.`
  }

  return {
    conceptId,
    courseId,
    modelVersion: state?.modelVersion || AITE_KNOWLEDGE_MODEL_VERSION,
    triggerPolicyVersion: AITE_TRIGGER_POLICY_VERSION,
    pKnow,
    estimatedMastery: pKnow,
    opportunities,
    correctCount,
    masteryThreshold: KNOWLEDGE_MASTERY_THRESHOLD,
    prerequisiteThreshold: PREREQUISITE_READY_THRESHOLD,
    prerequisites,
    prerequisiteDeficits,
    shouldTrigger,
    recommendedAction,
    remediationConceptId,
    remediationCourseId,
    reason,
  }
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function normalizeKnowledgeState(raw: unknown): ConceptKnowledgeState | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const conceptId = asString(value.conceptId) || asString(value.concept_id)
  if (!conceptId) return null
  const lastPhaseRaw = value.lastPhase ?? value.last_phase
  const lastPhase: KnowledgeLastPhase | null =
    lastPhaseRaw === 'pre' || lastPhaseRaw === 'post' || lastPhaseRaw === 'delayed'
      ? lastPhaseRaw
      : null
  return {
    conceptId,
    courseId: asString(value.courseId ?? value.course_id, getConceptCourseId(conceptId)),
    pKnow: asNumber(value.pKnow ?? value.p_know),
    opportunities: asNumber(value.opportunities),
    correctCount: asNumber(value.correctCount ?? value.correct_count),
    lastPhase,
    modelVersion: asString(
      value.modelVersion ?? value.model_version,
      AITE_KNOWLEDGE_MODEL_VERSION
    ),
    updatedAt: typeof (value.updatedAt ?? value.updated_at) === 'string'
      ? String(value.updatedAt ?? value.updated_at)
      : undefined,
  }
}

export function normalizeTriggerEvaluation(raw: unknown): AiteTriggerEvaluation | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const conceptId = asString(value.conceptId)
  if (!conceptId) return null

  const prerequisitesRaw = Array.isArray(value.prerequisites) ? value.prerequisites : []
  const prerequisites: PrerequisiteEvaluation[] = prerequisitesRaw.map((entry) => {
    const item = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>
    const prerequisiteId = asString(item.conceptId)
    const statusRaw = item.status
    const status: PrerequisiteStatusValue =
      statusRaw === 'ready' || statusRaw === 'deficit' || statusRaw === 'unassessed'
        ? statusRaw
        : 'unassessed'
    const pKnowRaw = item.pKnow
    const pKnow =
      typeof pKnowRaw === 'number' && Number.isFinite(pKnowRaw)
        ? pKnowRaw
        : pKnowRaw === null || pKnowRaw === undefined
          ? null
          : asNumber(pKnowRaw, 0)
    return {
      conceptId: prerequisiteId,
      label: conceptLabel(prerequisiteId),
      courseId: asString(item.courseId, getConceptCourseId(prerequisiteId)),
      status,
      pKnow,
      opportunities: asNumber(item.opportunities),
    }
  })

  const actionRaw = value.recommendedAction
  const recommendedAction: TriggerRecommendedAction =
    actionRaw === 'remediate_prerequisite' || actionRaw === 'no_trigger'
      ? actionRaw
      : 'intervene'

  const pKnow = asNumber(value.pKnow ?? value.estimatedMastery, BKT_P_INIT)
  const remediationConceptId =
    typeof value.remediationConceptId === 'string' ? value.remediationConceptId : null
  const remediationCourseId =
    typeof value.remediationCourseId === 'string' ? value.remediationCourseId : null

  return {
    conceptId,
    courseId: asString(value.courseId, getConceptCourseId(conceptId)),
    modelVersion: asString(value.modelVersion, AITE_KNOWLEDGE_MODEL_VERSION),
    triggerPolicyVersion: asString(value.triggerPolicyVersion, AITE_TRIGGER_POLICY_VERSION),
    pKnow,
    estimatedMastery: asNumber(value.estimatedMastery, pKnow),
    opportunities: asNumber(value.opportunities),
    correctCount: asNumber(value.correctCount),
    masteryThreshold: asNumber(value.masteryThreshold, KNOWLEDGE_MASTERY_THRESHOLD),
    prerequisiteThreshold: asNumber(value.prerequisiteThreshold, PREREQUISITE_READY_THRESHOLD),
    prerequisites,
    prerequisiteDeficits: Array.isArray(value.prerequisiteDeficits)
      ? value.prerequisiteDeficits.filter((item): item is string => typeof item === 'string')
      : [],
    shouldTrigger: Boolean(value.shouldTrigger),
    recommendedAction,
    remediationConceptId,
    remediationCourseId,
    reason: asString(value.reason),
  }
}

export function buildRemediation(evaluation: AiteTriggerEvaluation): AiteRemediation | null {
  if (evaluation.recommendedAction !== 'remediate_prerequisite') return null
  const conceptId = evaluation.remediationConceptId || evaluation.prerequisiteDeficits[0] || null
  if (!conceptId) return null
  const courseId = evaluation.remediationCourseId || getConceptCourseId(conceptId)
  return {
    conceptId,
    label: conceptLabel(conceptId),
    courseId,
    path: remediationPath(conceptId, courseId),
  }
}
