import { InterventionModality, QuestionDifficultyType } from '@/lib/courses/types'

/**
 * AITE Phase 2 — Deterministic difficulty diagnosis, rule-based intervention
 * selection, and previous-intervention history.
 *
 * Keep these constants in sync with lib/db/schema.sql:
 *   diagnosis policy = aite-diagnosis-v1, selection policy = aite-selection-v1
 *   mastered-deficit threshold = 0.80 (diagnose a category only when accuracy
 *   is below the mastery target and at least one item was missed)
 *   difficulty -> intervention rules: aite_difficulty_intervention_rules
 */
export const AITE_DIAGNOSIS_POLICY_VERSION = 'aite-diagnosis-v1'
export const AITE_SELECTION_POLICY_VERSION = 'aite-selection-v1'
export const DIAGNOSIS_ACCURACY_THRESHOLD = 0.8

export type DifficultyType = QuestionDifficultyType

export type DiagnosisStatus = 'insufficient_evidence' | 'no_deficit' | 'diagnosed'
export type AssessmentDifficulty = 'easy' | 'medium' | 'hard'

export const DIFFICULTY_TYPES: DifficultyType[] = [
  'conceptual',
  'recall',
  'visualization',
  'procedural',
  'programming',
  'application',
]

export const DIFFICULTY_LABELS: Record<DifficultyType, string> = {
  conceptual: 'Conceptual understanding',
  visualization: 'Visualization',
  procedural: 'Procedural steps',
  programming: 'Programming / code',
  recall: 'Recall',
  application: 'Application',
}

export const INTERVENTION_LABELS: Record<InterventionModality, string> = {
  video: 'Video review',
  simulation: 'Interactive simulation',
  visual_tracer: 'Worked visual tracer',
  flashcards: 'Flashcards / retrieval',
  compiler: 'Compiler playground',
  ai_tutor: 'Alternative explanation (AI tutor)',
}

/**
 * Rule-based mapping from diagnosed difficulty category to candidate
 * intervention modalities. Mirrored in public.aite_difficulty_intervention_rules.
 */
export const DIFFICULTY_INTERVENTION_MAP: Record<DifficultyType, InterventionModality[]> = {
  conceptual: ['ai_tutor', 'simulation'],
  visualization: ['visual_tracer', 'simulation'],
  procedural: ['visual_tracer', 'flashcards'],
  programming: ['compiler', 'ai_tutor'],
  recall: ['flashcards', 'ai_tutor'],
  application: ['compiler', 'simulation'],
}

export interface DifficultyCategoryStat {
  difficultyType: DifficultyType
  attempts: number
  correctCount: number
  errorCount: number
  accuracy: number
}

export interface AiteDifficultyDiagnosis {
  conceptId: string
  courseId: string
  difficultyType: DifficultyType | null
  status: DiagnosisStatus
  confidence: number
  evidenceCount: number
  errorCount: number
  accuracy: number
  categoryStats: DifficultyCategoryStat[]
  policyVersion: string
  updatedAt?: string
}

export interface AiteRuleSelection {
  policyVersion: string
  difficultyType: DifficultyType | null
  preferredModalities: InterventionModality[]
  previousIntervention: InterventionModality | null
  avoidedRepeat: boolean
  candidateModalities: InterventionModality[]
  availableModalities?: InterventionModality[]
  explanation: string
}

export interface InterventionHistoryEntry {
  id: number
  courseId: string
  conceptId: string
  episodeId: number | null
  decisionEventId: number | null
  outcomeEventId: number | null
  submissionId: string | null
  intervention: InterventionModality
  difficultyType: DifficultyType | null
  preScore: number | null
  postScore: number
  scoreChange: number | null
  assessmentDifficulty: AssessmentDifficulty | null
  assessmentItemCount: number | null
  timeSpentSeconds: number
  attemptCount: number
  round: number
  masteryAchieved: boolean
  experimentGroup: 'control' | 'aite' | null
  createdAt: string
}

export interface DiagnosisDifficultyCount {
  difficultyType: DifficultyType
  count: number
  share: number
}

export interface InterventionEffectivenessRow {
  intervention: InterventionModality
  n: number
  avgPreScore: number
  avgPostScore: number
  avgScoreChange: number
  masteryRate: number
  avgTimeSpentSeconds: number
  avgAttempts: number
}

export interface AssessmentDifficultyEffectRow {
  assessmentDifficulty: AssessmentDifficulty
  n: number
  avgScoreChange: number
  masteryRate: number
}

export interface AiteDiagnosisAnalytics {
  diagnosisPolicyVersion: string
  selectionPolicyVersion: string
  totalDiagnoses: number
  diagnosedCount: number
  insufficientEvidenceCount: number
  noDeficitCount: number
  difficultyCounts: DiagnosisDifficultyCount[]
  interventionEffectiveness: InterventionEffectivenessRow[]
  assessmentDifficultyEffects: AssessmentDifficultyEffectRow[]
  recentHistory: InterventionHistoryEntry[]
  caveat: string
}

const DIFFICULTY_SET = new Set<string>(DIFFICULTY_TYPES)
const ASSESSMENT_DIFFICULTY_SET = new Set<string>(['easy', 'medium', 'hard'])
const MODALITY_SET = new Set<string>([
  'video',
  'simulation',
  'visual_tracer',
  'flashcards',
  'compiler',
  'ai_tutor',
])

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function round4(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Number(value.toFixed(4))
}

export function isDifficultyType(value: unknown): value is DifficultyType {
  return typeof value === 'string' && DIFFICULTY_SET.has(value)
}

export function isInterventionModality(value: unknown): value is InterventionModality {
  return typeof value === 'string' && MODALITY_SET.has(value)
}

export function difficultyLabel(difficultyType: DifficultyType | string | null | undefined): string {
  if (!difficultyType) return 'Not diagnosed'
  return DIFFICULTY_LABELS[difficultyType as DifficultyType] || String(difficultyType)
}

export function interventionLabel(modality: InterventionModality | string): string {
  return INTERVENTION_LABELS[modality as InterventionModality] || String(modality).replace('_', ' ')
}

export function getPreferredModalities(
  difficultyType: DifficultyType | null | undefined
): InterventionModality[] {
  if (!difficultyType) return []
  return [...(DIFFICULTY_INTERVENTION_MAP[difficultyType] || [])]
}

/**
 * Explainable rule-based selection:
 * 1. Start from the modalities mapped to the diagnosed difficulty.
 * 2. If there is more than one candidate, drop the previous intervention so
 *    the same method is not blindly repeated.
 * 3. Intersect with modalities actually available for this concept/episode.
 * 4. If the rule candidates were all exhausted, fall back to the full mapped
 *    list, then to all episode-eligible modalities.
 */
export function selectRuleEligibleArms(
  availableArms: InterventionModality[],
  difficultyType: DifficultyType | null | undefined,
  previousIntervention: InterventionModality | null | undefined
): InterventionModality[] {
  if (!difficultyType) return [...availableArms]
  const preferred = getPreferredModalities(difficultyType)
  if (preferred.length === 0) return [...availableArms]

  const candidates =
    preferred.length > 1 && previousIntervention && preferred.includes(previousIntervention)
      ? preferred.filter((modality) => modality !== previousIntervention)
      : preferred

  let filtered = availableArms.filter((modality) => candidates.includes(modality))
  if (filtered.length === 0) {
    filtered = availableArms.filter((modality) => preferred.includes(modality))
  }
  if (filtered.length === 0) {
    filtered = [...availableArms]
  }
  return filtered
}

export function buildRuleSelection(
  difficultyType: DifficultyType | null | undefined,
  previousIntervention: InterventionModality | null | undefined,
  availableModalities?: InterventionModality[]
): AiteRuleSelection {
  const effectiveDifficulty = difficultyType || null
  const preferred = getPreferredModalities(effectiveDifficulty)
  const previous = previousIntervention || null

  if (!effectiveDifficulty || preferred.length === 0) {
    const available = availableModalities ? [...availableModalities] : undefined
    return {
      policyVersion: AITE_SELECTION_POLICY_VERSION,
      difficultyType: null,
      preferredModalities: [],
      previousIntervention: previous,
      avoidedRepeat: false,
      candidateModalities: available || [],
      availableModalities: available,
      explanation:
        'No diagnosed difficulty category yet; the pooled bandit selects from all episode-eligible modalities.',
    }
  }

  const avoidedRepeat = preferred.length > 1 && Boolean(previous && preferred.includes(previous))
  const candidates = avoidedRepeat
    ? preferred.filter((modality) => modality !== previous)
    : [...preferred]
  const available = availableModalities
    ? selectRuleEligibleArms(availableModalities, effectiveDifficulty, previous)
    : undefined

  const preferredText = preferred.map(interventionLabel).join(', ')
  const candidateText = candidates.map(interventionLabel).join(', ')
  const explainParts = [
    `Diagnosed ${difficultyLabel(effectiveDifficulty).toLowerCase()} difficulty.`,
    `Rule candidates: ${preferredText}.`,
  ]
  if (avoidedRepeat && previous) {
    explainParts.push(
      `Avoiding repeat of previous intervention (${interventionLabel(previous)}); remaining: ${candidateText}.`
    )
  } else if (previous) {
    explainParts.push(`Previous intervention was ${interventionLabel(previous)}.`)
  }
  if (available && available.length > 0) {
    explainParts.push(`Eligible after episode exclusions: ${available.map(interventionLabel).join(', ')}.`)
  }

  return {
    policyVersion: AITE_SELECTION_POLICY_VERSION,
    difficultyType: effectiveDifficulty,
    preferredModalities: preferred,
    previousIntervention: previous,
    avoidedRepeat,
    candidateModalities: candidates,
    availableModalities: available,
    explanation: explainParts.join(' '),
  }
}

interface ItemOutcomeLike {
  difficultyType?: DifficultyType | string | null
  isCorrect: boolean
}

/**
 * Pure deterministic diagnosis mirroring public.aite_diagnose_difficulty.
 * Diagnoses the weakest metadata category with accuracy below the mastery
 * target and at least one incorrect response; otherwise reports no_deficit or
 * insufficient_evidence.
 */
export function diagnoseDifficultyFromResponses(
  conceptId: string,
  courseId: string,
  responses: ItemOutcomeLike[]
): AiteDifficultyDiagnosis {
  const stats = new Map<
    DifficultyType,
    { attempts: number; correctCount: number; errorCount: number }
  >()
  for (const response of responses) {
    if (!isDifficultyType(response.difficultyType)) continue
    const current = stats.get(response.difficultyType) || {
      attempts: 0,
      correctCount: 0,
      errorCount: 0,
    }
    current.attempts += 1
    if (response.isCorrect) current.correctCount += 1
    else current.errorCount += 1
    stats.set(response.difficultyType, current)
  }

  const categoryStats: DifficultyCategoryStat[] = DIFFICULTY_TYPES.filter((type) =>
    stats.has(type)
  ).map((difficultyType) => {
    const stat = stats.get(difficultyType)!
    return {
      difficultyType,
      attempts: stat.attempts,
      correctCount: stat.correctCount,
      errorCount: stat.errorCount,
      accuracy: round4(stat.correctCount / Math.max(stat.attempts, 1)),
    }
  })

  if (categoryStats.length === 0) {
    return {
      conceptId,
      courseId,
      difficultyType: null,
      status: 'insufficient_evidence',
      confidence: 0,
      evidenceCount: 0,
      errorCount: 0,
      accuracy: 0,
      categoryStats: [],
      policyVersion: AITE_DIAGNOSIS_POLICY_VERSION,
    }
  }

  const candidates = categoryStats.filter(
    (stat) =>
      stat.errorCount > 0 && stat.correctCount / Math.max(stat.attempts, 1) < DIAGNOSIS_ACCURACY_THRESHOLD
  )
  const priority = (type: DifficultyType) => DIFFICULTY_TYPES.indexOf(type)
  candidates.sort((a, b) => {
    const accA = a.correctCount / Math.max(a.attempts, 1)
    const accB = b.correctCount / Math.max(b.attempts, 1)
    if (Math.abs(accA - accB) > 1e-9) return accA - accB
    if (a.errorCount !== b.errorCount) return b.errorCount - a.errorCount
    return priority(a.difficultyType) - priority(b.difficultyType)
  })

  if (candidates.length === 0) {
    return {
      conceptId,
      courseId,
      difficultyType: null,
      status: 'no_deficit',
      confidence: 0,
      evidenceCount: categoryStats.reduce((sum, stat) => sum + stat.attempts, 0),
      errorCount: categoryStats.reduce((sum, stat) => sum + stat.errorCount, 0),
      accuracy: round4(
        categoryStats.reduce((sum, stat) => sum + stat.correctCount, 0) /
          Math.max(
            categoryStats.reduce((sum, stat) => sum + stat.attempts, 0),
            1
          )
      ),
      categoryStats,
      policyVersion: AITE_DIAGNOSIS_POLICY_VERSION,
    }
  }

  const weakest = candidates[0]
  return {
    conceptId,
    courseId,
    difficultyType: weakest.difficultyType,
    status: 'diagnosed',
    confidence: round4(1 - weakest.accuracy),
    evidenceCount: weakest.attempts,
    errorCount: weakest.errorCount,
    accuracy: weakest.accuracy,
    categoryStats,
    policyVersion: AITE_DIAGNOSIS_POLICY_VERSION,
  }
}

export function normalizeDiagnosis(raw: unknown): AiteDifficultyDiagnosis | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const conceptId = asString(value.conceptId ?? value.concept_id)
  if (!conceptId) return null

  const rawStats = value.categoryStats ?? value.category_stats
  const categoryStats: DifficultyCategoryStat[] = Array.isArray(rawStats)
    ? rawStats
        .map((entry) => {
          const item = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>
          const difficultyType = item.difficultyType ?? item.difficulty_type
          if (!isDifficultyType(difficultyType)) return null
          const attempts = asNumber(item.attempts)
          const correctCount = asNumber(item.correctCount ?? item.correct_count)
          const errorCount = asNumber(item.errorCount ?? item.error_count, attempts - correctCount)
          return {
            difficultyType,
            attempts,
            correctCount,
            errorCount,
            accuracy: asNumber(
              item.accuracy,
              attempts > 0 ? correctCount / attempts : 0
            ),
          }
        })
        .filter((entry): entry is DifficultyCategoryStat => entry !== null)
    : []

  const rawDifficulty = value.difficultyType ?? value.difficulty_type
  const difficultyType = isDifficultyType(rawDifficulty) ? rawDifficulty : null
  const rawStatus = value.status
  const status: DiagnosisStatus =
    rawStatus === 'diagnosed' || rawStatus === 'no_deficit' || rawStatus === 'insufficient_evidence'
      ? rawStatus
      : difficultyType
        ? 'diagnosed'
        : 'insufficient_evidence'

  const updatedRaw = value.updatedAt ?? value.updated_at

  return {
    conceptId,
    courseId: asString(value.courseId ?? value.course_id, 'tree-graph-traversals'),
    difficultyType,
    status,
    confidence: asNumber(value.confidence),
    evidenceCount: asNumber(value.evidenceCount ?? value.evidence_count),
    errorCount: asNumber(value.errorCount ?? value.error_count),
    accuracy: asNumber(value.accuracy),
    categoryStats,
    policyVersion: asString(
      value.policyVersion ?? value.policy_version,
      AITE_DIAGNOSIS_POLICY_VERSION
    ),
    updatedAt: typeof updatedRaw === 'string' ? updatedRaw : undefined,
  }
}

export function normalizeRuleSelection(raw: unknown): AiteRuleSelection | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const toModalities = (input: unknown): InterventionModality[] =>
    Array.isArray(input)
      ? input.filter((entry): entry is InterventionModality => isInterventionModality(entry))
      : []
  const difficultyRaw = value.difficultyType ?? value.difficulty_type
  const previousRaw = value.previousIntervention ?? value.previous_intervention
  const availableRaw = value.availableModalities ?? value.available_modalities
  return {
    policyVersion: asString(
      value.policyVersion ?? value.policy_version,
      AITE_SELECTION_POLICY_VERSION
    ),
    difficultyType: isDifficultyType(difficultyRaw) ? difficultyRaw : null,
    preferredModalities: toModalities(value.preferredModalities ?? value.preferred_modalities),
    previousIntervention: isInterventionModality(previousRaw) ? previousRaw : null,
    avoidedRepeat: Boolean(value.avoidedRepeat ?? value.avoided_repeat),
    candidateModalities: toModalities(value.candidateModalities ?? value.candidate_modalities),
    availableModalities:
      availableRaw === undefined || availableRaw === null
        ? undefined
        : toModalities(availableRaw),
    explanation: asString(value.explanation),
  }
}

export function normalizeInterventionHistoryEntry(raw: unknown): InterventionHistoryEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  const conceptId = asString(value.conceptId ?? value.concept_id)
  const interventionRaw = value.intervention
  if (!conceptId || !isInterventionModality(interventionRaw)) return null

  const difficultyRaw = value.difficultyType ?? value.difficulty_type
  const assessmentRaw = value.assessmentDifficulty ?? value.assessment_difficulty
  const groupRaw = value.experimentGroup ?? value.experiment_group
  const preRaw = value.preScore ?? value.pre_score
  const scoreChangeRaw = value.scoreChange ?? value.score_change
  const numberOrNull = (...candidates: unknown[]): number | null => {
    for (const candidate of candidates) {
      if (candidate === undefined) continue
      if (candidate === null) return null
      const parsed = Number(candidate)
      return Number.isFinite(parsed) ? parsed : null
    }
    return null
  }

  return {
    id: asNumber(value.id),
    courseId: asString(value.courseId ?? value.course_id, 'tree-graph-traversals'),
    conceptId,
    episodeId: numberOrNull(value.episodeId, value.episode_id),
    decisionEventId: numberOrNull(value.decisionEventId, value.decision_event_id),
    outcomeEventId: numberOrNull(value.outcomeEventId, value.outcome_event_id),
    submissionId:
      typeof (value.submissionId ?? value.submission_id) === 'string'
        ? String(value.submissionId ?? value.submission_id)
        : null,
    intervention: interventionRaw,
    difficultyType: isDifficultyType(difficultyRaw) ? difficultyRaw : null,
    preScore: preRaw === null || preRaw === undefined ? null : asNumber(preRaw),
    postScore: asNumber(value.postScore ?? value.post_score),
    scoreChange:
      scoreChangeRaw === null || scoreChangeRaw === undefined ? null : asNumber(scoreChangeRaw),
    assessmentDifficulty:
      typeof assessmentRaw === 'string' && ASSESSMENT_DIFFICULTY_SET.has(assessmentRaw)
        ? (assessmentRaw as AssessmentDifficulty)
        : null,
    assessmentItemCount: numberOrNull(value.assessmentItemCount, value.assessment_item_count),
    timeSpentSeconds: asNumber(value.timeSpentSeconds ?? value.time_spent_seconds),
    attemptCount: Math.max(1, asNumber(value.attemptCount ?? value.attempt_count, 1)),
    round: asNumber(value.round),
    masteryAchieved: Boolean(value.masteryAchieved ?? value.mastery_achieved),
    experimentGroup: groupRaw === 'control' || groupRaw === 'aite' ? groupRaw : null,
    createdAt: asString(value.createdAt ?? value.created_at),
  }
}

export function buildDiagnosisAnalytics(
  diagnoses: AiteDifficultyDiagnosis[],
  history: InterventionHistoryEntry[]
): AiteDiagnosisAnalytics {
  const difficultyCounts: DiagnosisDifficultyCount[] = DIFFICULTY_TYPES.map((difficultyType) => {
    const count = diagnoses.filter((row) => row.difficultyType === difficultyType).length
    return {
      difficultyType,
      count,
      share: diagnoses.length ? round4(count / diagnoses.length) : 0,
    }
  })

  const interventionAcc = new Map<
    InterventionModality,
    {
      n: number
      preSum: number
      preN: number
      postSum: number
      changeSum: number
      changeN: number
      mastery: number
      timeSum: number
      attemptsSum: number
    }
  >()
  for (const row of history) {
    const acc = interventionAcc.get(row.intervention) || {
      n: 0,
      preSum: 0,
      preN: 0,
      postSum: 0,
      changeSum: 0,
      changeN: 0,
      mastery: 0,
      timeSum: 0,
      attemptsSum: 0,
    }
    acc.n += 1
    acc.postSum += row.postScore
    if (row.preScore !== null) {
      acc.preSum += row.preScore
      acc.preN += 1
    }
    if (row.scoreChange !== null) {
      acc.changeSum += row.scoreChange
      acc.changeN += 1
    }
    if (row.masteryAchieved) acc.mastery += 1
    acc.timeSum += row.timeSpentSeconds
    acc.attemptsSum += row.attemptCount
    interventionAcc.set(row.intervention, acc)
  }

  const interventionEffectiveness: InterventionEffectivenessRow[] = Array.from(
    interventionAcc.entries()
  )
    .map(([intervention, acc]) => ({
      intervention,
      n: acc.n,
      avgPreScore: acc.preN ? round4(acc.preSum / acc.preN) : 0,
      avgPostScore: acc.n ? round4(acc.postSum / acc.n) : 0,
      avgScoreChange: acc.changeN ? round4(acc.changeSum / acc.changeN) : 0,
      masteryRate: acc.n ? round4(acc.mastery / acc.n) : 0,
      avgTimeSpentSeconds: acc.n ? Math.round(acc.timeSum / acc.n) : 0,
      avgAttempts: acc.n ? round4(acc.attemptsSum / acc.n) : 0,
    }))
    .sort((a, b) => b.n - a.n || a.intervention.localeCompare(b.intervention))

  const assessmentAcc = new Map<
    AssessmentDifficulty,
    { n: number; changeSum: number; changeN: number; mastery: number }
  >()
  for (const row of history) {
    if (!row.assessmentDifficulty) continue
    const acc = assessmentAcc.get(row.assessmentDifficulty) || {
      n: 0,
      changeSum: 0,
      changeN: 0,
      mastery: 0,
    }
    acc.n += 1
    if (row.scoreChange !== null) {
      acc.changeSum += row.scoreChange
      acc.changeN += 1
    }
    if (row.masteryAchieved) acc.mastery += 1
    assessmentAcc.set(row.assessmentDifficulty, acc)
  }

  const assessmentDifficultyEffects: AssessmentDifficultyEffectRow[] = (
    ['easy', 'medium', 'hard'] as AssessmentDifficulty[]
  )
    .filter((level) => assessmentAcc.has(level))
    .map((level) => {
      const acc = assessmentAcc.get(level)!
      return {
        assessmentDifficulty: level,
        n: acc.n,
        avgScoreChange: acc.changeN ? round4(acc.changeSum / acc.changeN) : 0,
        masteryRate: acc.n ? round4(acc.mastery / acc.n) : 0,
      }
    })

  return {
    diagnosisPolicyVersion: AITE_DIAGNOSIS_POLICY_VERSION,
    selectionPolicyVersion: AITE_SELECTION_POLICY_VERSION,
    totalDiagnoses: diagnoses.length,
    diagnosedCount: diagnoses.filter((row) => row.status === 'diagnosed').length,
    insufficientEvidenceCount: diagnoses.filter((row) => row.status === 'insufficient_evidence')
      .length,
    noDeficitCount: diagnoses.filter((row) => row.status === 'no_deficit').length,
    difficultyCounts,
    interventionEffectiveness,
    assessmentDifficultyEffects,
    recentHistory: [...history]
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.id - a.id))
      .slice(0, 25),
    caveat:
      'Score improvement after an intervention is correlational and does not by itself prove causation; practice effects, item difficulty, and other learning activities can contribute.',
  }
}
