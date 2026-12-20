import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { wilsonConfidenceInterval } from '@/lib/aite/engine'
import {
  AITE_KNOWLEDGE_MODEL_VERSION,
  AITE_TRIGGER_POLICY_VERSION,
  KNOWLEDGE_MASTERY_THRESHOLD,
  PREREQUISITE_READY_THRESHOLD,
  type AiteKnowledgeAnalytics,
  type ConceptKnowledgeSummary,
  type ConceptPrerequisiteDeficit,
  type ConceptPrerequisiteEdge,
} from '@/lib/aite/knowledge'
import {
  buildDiagnosisAnalytics,
  normalizeDiagnosis,
  normalizeInterventionHistoryEntry,
  type AiteDifficultyDiagnosis,
  type AiteDiagnosisAnalytics,
  type InterventionHistoryEntry,
} from '@/lib/aite/diagnosis'

export interface GroupStats {
  n: number
  rate: number
  lower: number
  upper: number
}

export interface ModalityEffectRow {
  conceptId: string
  arm: string
  pulls: number
  trials: number
  successes: number
  masteryRate: number
  ciLower: number
  ciUpper: number
  avgPostScore: number
  delayedTrials: number
  delayedSuccesses: number
  delayedRetentionRate: number
  delayedCiLower: number
  delayedCiUpper: number
}

interface OutcomeEventRow {
  concept_id: string
  experiment_group: 'control' | 'aite'
  round: number
  quiz_phase: string
  chosen_arm: string
  mastery_achieved: boolean
  reward: number | null
}

interface BanditRow {
  concept_id: string
  arm: string
  alpha: number
  beta: number
  pulls: number
  total_reward: number
  trials: number | null
  successes: number | null
  delayed_trials: number | null
  delayed_successes: number | null
}

interface KnowledgeStateRow {
  user_id: string
  concept_id: string
  course_id: string | null
  p_know: number | string
  opportunities: number | null
  correct_count: number | null
  last_phase: string | null
  model_version: string | null
  updated_at: string | null
}

interface PrerequisiteRow {
  concept_id: string
  prerequisite_concept_id: string
  course_id: string | null
  prerequisite_course_id: string | null
}

function round4(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Number(value.toFixed(4))
}

function buildKnowledgeAnalytics(
  knowledgeRows: KnowledgeStateRow[],
  prerequisiteRows: PrerequisiteRow[]
): AiteKnowledgeAnalytics {
  const prerequisiteGraph: ConceptPrerequisiteEdge[] = prerequisiteRows.map((row) => ({
    conceptId: row.concept_id,
    prerequisiteConceptId: row.prerequisite_concept_id,
    courseId: row.course_id || 'tree-graph-traversals',
    prerequisiteCourseId: row.prerequisite_course_id || 'tree-graph-traversals',
  }))

  const prerequisitesByConcept = new Map<string, ConceptPrerequisiteEdge[]>()
  for (const edge of prerequisiteGraph) {
    const list = prerequisitesByConcept.get(edge.conceptId) || []
    list.push(edge)
    prerequisitesByConcept.set(edge.conceptId, list)
  }

  const stateByLearnerConcept = new Map<string, KnowledgeStateRow>()
  for (const row of knowledgeRows) {
    stateByLearnerConcept.set(`${row.user_id}|${row.concept_id}`, row)
  }

  interface ConceptAccumulator {
    conceptId: string
    courseId: string
    learners: number
    pSum: number
    opportunitiesSum: number
    mastered: number
    support: number
    deficitLearners: number
  }

  const conceptAcc = new Map<string, ConceptAccumulator>()
  const deficitCounts = new Map<
    string,
    {
      conceptId: string
      prerequisiteConceptId: string
      prerequisiteCourseId: string
      learnersWithDeficit: number
    }
  >()
  const learners = new Set<string>()
  let totalPKnow = 0
  let totalMastered = 0
  let totalSupport = 0

  for (const row of knowledgeRows) {
    learners.add(row.user_id)
    const pKnow = Math.min(1, Math.max(0, Number(row.p_know) || 0))
    const opportunities = Number(row.opportunities) || 0
    totalPKnow += pKnow
    if (pKnow >= KNOWLEDGE_MASTERY_THRESHOLD) totalMastered += 1
    if (pKnow < PREREQUISITE_READY_THRESHOLD) totalSupport += 1

    const acc = conceptAcc.get(row.concept_id) || {
      conceptId: row.concept_id,
      courseId: row.course_id || 'tree-graph-traversals',
      learners: 0,
      pSum: 0,
      opportunitiesSum: 0,
      mastered: 0,
      support: 0,
      deficitLearners: 0,
    }
    acc.learners += 1
    acc.pSum += pKnow
    acc.opportunitiesSum += opportunities
    if (pKnow >= KNOWLEDGE_MASTERY_THRESHOLD) acc.mastered += 1
    if (pKnow < PREREQUISITE_READY_THRESHOLD) acc.support += 1

    let hasDeficit = false
    for (const edge of prerequisitesByConcept.get(row.concept_id) || []) {
      const prerequisiteState = stateByLearnerConcept.get(
        `${row.user_id}|${edge.prerequisiteConceptId}`
      )
      if (!prerequisiteState) continue
      const prerequisiteP = Math.min(1, Math.max(0, Number(prerequisiteState.p_know) || 0))
      if (prerequisiteP >= PREREQUISITE_READY_THRESHOLD) continue
      hasDeficit = true
      const deficitKey = `${row.concept_id}|${edge.prerequisiteConceptId}`
      const deficit = deficitCounts.get(deficitKey) || {
        conceptId: row.concept_id,
        prerequisiteConceptId: edge.prerequisiteConceptId,
        prerequisiteCourseId: edge.prerequisiteCourseId,
        learnersWithDeficit: 0,
      }
      deficit.learnersWithDeficit += 1
      deficitCounts.set(deficitKey, deficit)
    }
    if (hasDeficit) acc.deficitLearners += 1
    conceptAcc.set(row.concept_id, acc)
  }

  const totalTrackedStates = knowledgeRows.length
  const concepts: ConceptKnowledgeSummary[] = Array.from(conceptAcc.values())
    .map((acc) => ({
      conceptId: acc.conceptId,
      courseId: acc.courseId,
      learners: acc.learners,
      avgEstimatedMastery: round4(acc.pSum / acc.learners),
      avgOpportunities: round4(acc.opportunitiesSum / acc.learners),
      masteryRate: round4(acc.mastered / acc.learners),
      needsSupportRate: round4(acc.support / acc.learners),
      prerequisiteDeficitCount: acc.deficitLearners,
    }))
    .sort((a, b) => a.conceptId.localeCompare(b.conceptId))

  const prerequisiteDeficits: ConceptPrerequisiteDeficit[] = Array.from(deficitCounts.values()).sort(
    (a, b) =>
      b.learnersWithDeficit - a.learnersWithDeficit ||
      a.conceptId.localeCompare(b.conceptId) ||
      a.prerequisiteConceptId.localeCompare(b.prerequisiteConceptId)
  )

  return {
    modelVersion: AITE_KNOWLEDGE_MODEL_VERSION,
    triggerPolicyVersion: AITE_TRIGGER_POLICY_VERSION,
    masteryThreshold: KNOWLEDGE_MASTERY_THRESHOLD,
    prerequisiteThreshold: PREREQUISITE_READY_THRESHOLD,
    totalTrackedStates,
    learnersTracked: learners.size,
    avgEstimatedMastery: totalTrackedStates ? round4(totalPKnow / totalTrackedStates) : 0,
    masteryRate: totalTrackedStates ? round4(totalMastered / totalTrackedStates) : 0,
    needsSupportRate: totalTrackedStates ? round4(totalSupport / totalTrackedStates) : 0,
    concepts,
    prerequisiteDeficits,
    prerequisiteGraph,
  }
}

function toGroupStats(events: OutcomeEventRow[]): GroupStats {
  const successes = events.filter((e) => e.mastery_achieved).length
  const ci = wilsonConfidenceInterval(successes, events.length)
  return { n: events.length, ...ci }
}

export async function GET() {
  try {
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    if (user) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .maybeSingle()
      if (profile?.role !== 'faculty' && profile?.role !== 'admin') {
        return NextResponse.json({ error: 'Faculty access required' }, { status: 403 })
      }
    }

    let events: OutcomeEventRow[] = []
    let banditRows: BanditRow[] = []
    let knowledgeRows: KnowledgeStateRow[] = []
    let prerequisiteRows: PrerequisiteRow[] = []
    let diagnosisRows: AiteDifficultyDiagnosis[] = []
    let historyRows: InterventionHistoryEntry[] = []

    try {
      const { data: evData } = await supabase
        .from('aite_events')
        .select('concept_id, experiment_group, round, quiz_phase, chosen_arm, mastery_achieved, reward')
        .eq('event_type', 'outcome')

      if (evData) events = evData as OutcomeEventRow[]

      const { data: bData } = await supabase
        .from('concept_bandit_state')
        .select(
          'concept_id, arm, alpha, beta, pulls, total_reward, trials, successes, delayed_trials, delayed_successes'
        )

      if (bData) banditRows = bData as BanditRow[]

      const { data: kData } = await supabase
        .from('concept_knowledge_state')
        .select(
          'user_id, concept_id, course_id, p_know, opportunities, correct_count, last_phase, model_version, updated_at'
        )

      if (kData) knowledgeRows = kData as KnowledgeStateRow[]

      const { data: pData } = await supabase
        .from('concept_prerequisites')
        .select('concept_id, prerequisite_concept_id, course_id, prerequisite_course_id')

      if (pData) prerequisiteRows = pData as PrerequisiteRow[]

      const { data: dData } = await supabase
        .from('concept_difficulty_diagnosis')
        .select(
          'concept_id, course_id, difficulty_type, status, confidence, evidence_count, error_count, accuracy, category_stats, policy_version, updated_at'
        )

      if (dData) {
        for (const row of dData) {
          const normalized = normalizeDiagnosis(row)
          if (normalized) diagnosisRows.push(normalized)
        }
      }

      const { data: hData } = await supabase
        .from('aite_intervention_history')
        .select(
          'id, course_id, concept_id, episode_id, decision_event_id, outcome_event_id, submission_id, intervention, difficulty_type, pre_score, post_score, score_change, assessment_difficulty, assessment_item_count, time_spent_seconds, attempt_count, round, mastery_achieved, experiment_group, created_at'
        )
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(500)

      if (hData) {
        for (const row of hData) {
          const normalized = normalizeInterventionHistoryEntry(row)
          if (normalized) historyRows.push(normalized)
        }
      }
    } catch {
      // Schema not initialized yet — return honest empty telemetry.
    }

    const knowledgeTracing = buildKnowledgeAnalytics(knowledgeRows, prerequisiteRows)
    const diagnosisAnalytics: AiteDiagnosisAnalytics = buildDiagnosisAnalytics(
      diagnosisRows,
      historyRows
    )

    const postEvents = events.filter((e) => e.quiz_phase === 'post')
    // Primary comparison uses each learner/concept's first unseen post-test only,
    // so later rescue rounds do not inflate or dilute the treatment contrast.
    const firstAttemptEvents = postEvents.filter((e) => Number(e.round) === 0)
    const delayedEvents = events.filter((e) => e.quiz_phase === 'delayed')

    const controlFirst = firstAttemptEvents.filter((e) => e.experiment_group === 'control')
    const aiteFirst = firstAttemptEvents.filter((e) => e.experiment_group === 'aite')
    const controlAll = postEvents.filter((e) => e.experiment_group === 'control')
    const aiteAll = postEvents.filter((e) => e.experiment_group === 'aite')
    const controlDelayed = delayedEvents.filter((e) => e.experiment_group === 'control')
    const aiteDelayed = delayedEvents.filter((e) => e.experiment_group === 'aite')

    const postScoreByArm = new Map<string, { total: number; n: number }>()
    for (const e of postEvents) {
      const key = `${e.concept_id}|${e.chosen_arm}`
      const cur = postScoreByArm.get(key) || { total: 0, n: 0 }
      cur.total += Number(e.reward) || 0
      cur.n += 1
      postScoreByArm.set(key, cur)
    }

    const modalityEffects: ModalityEffectRow[] = banditRows.map((row) => {
      const trials = Number(row.trials ?? row.pulls) || 0
      const successes = Math.min(Math.max(Number(row.successes) || 0, 0), trials)
      const ci = wilsonConfidenceInterval(successes, trials)

      const delayedTrials = Number(row.delayed_trials) || 0
      const delayedSuccesses = Math.min(
        Math.max(Number(row.delayed_successes) || 0, 0),
        delayedTrials
      )
      const delayedCi = wilsonConfidenceInterval(delayedSuccesses, delayedTrials)

      const scoreAgg = postScoreByArm.get(`${row.concept_id}|${row.arm}`)

      return {
        conceptId: row.concept_id,
        arm: row.arm,
        pulls: trials,
        trials,
        successes,
        masteryRate: ci.rate,
        ciLower: ci.lower,
        ciUpper: ci.upper,
        avgPostScore:
          scoreAgg && scoreAgg.n > 0 ? Number((scoreAgg.total / scoreAgg.n).toFixed(4)) : 0,
        delayedTrials,
        delayedSuccesses,
        delayedRetentionRate: delayedCi.rate,
        delayedCiLower: delayedCi.lower,
        delayedCiUpper: delayedCi.upper,
      }
    })

    return NextResponse.json({
      totalOutcomes: postEvents.length,
      control: toGroupStats(controlFirst),
      aite: toGroupStats(aiteFirst),
      allRounds: {
        control: toGroupStats(controlAll),
        aite: toGroupStats(aiteAll),
      },
      delayed: {
        control: toGroupStats(controlDelayed),
        aite: toGroupStats(aiteDelayed),
      },
      modalityEffects,
      knowledgeTracing,
      diagnosisAnalytics,
      pilot: true,
      primaryOutcomeLabel: 'First unseen post-test mastery (round 0)',
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load AITE analytics'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
