import type { SupabaseClient } from '@supabase/supabase-js'
import { InterventionModality } from '@/lib/courses/types'
import { getEligibleTaggedResources } from './content-catalog'
import {
  AITE_DIAGNOSIS_POLICY_VERSION,
  AITE_SELECTION_POLICY_VERSION,
  buildRuleSelection,
  normalizeDiagnosis,
  normalizeInterventionHistoryEntry,
  type AiteDifficultyDiagnosis,
  type AiteRuleSelection,
  type InterventionHistoryEntry,
} from './diagnosis'

export interface DiagnosisContext {
  diagnosis: AiteDifficultyDiagnosis | null
  diagnoses: AiteDifficultyDiagnosis[]
  interventionHistory: InterventionHistoryEntry[]
  previousIntervention: InterventionModality | null
  ruleSelection: AiteRuleSelection | null
}

/**
 * Server-only loader for Phase 2 diagnosis + intervention history. Uses the
 * service-role client, so callers MUST pass a verified user id.
 * Missing Phase 2 schema degrades to an empty context rather than crashing
 * the Phase 0/1 learning loop.
 */
export async function loadDiagnosisContext(
  admin: SupabaseClient,
  params: {
    userId: string
    courseId: string
    conceptId?: string | null
    historyLimit?: number
  }
): Promise<DiagnosisContext> {
  const { userId, courseId, conceptId, historyLimit = 50 } = params
  const diagnoses: AiteDifficultyDiagnosis[] = []
  const interventionHistory: InterventionHistoryEntry[] = []
  let previousIntervention: InterventionModality | null = null

  try {
    const { data, error } = await admin
      .from('concept_difficulty_diagnosis')
      .select(
        'concept_id, course_id, difficulty_type, status, confidence, evidence_count, error_count, accuracy, category_stats, policy_version, updated_at'
      )
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(200)
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const normalized = normalizeDiagnosis(row)
        if (normalized) diagnoses.push(normalized)
      }
    }
  } catch {
    // Phase 2 schema may not be applied yet; degrade gracefully.
  }

  try {
    const { data, error } = await admin
      .from('aite_intervention_history')
      .select(
        'id, course_id, concept_id, episode_id, decision_event_id, outcome_event_id, submission_id, intervention, difficulty_type, pre_score, post_score, score_change, assessment_difficulty, assessment_item_count, time_spent_seconds, attempt_count, round, mastery_achieved, experiment_group, created_at'
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(historyLimit)
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const normalized = normalizeInterventionHistoryEntry(row)
        if (normalized) interventionHistory.push(normalized)
      }
    }
  } catch {
    // Append-only history is optional for Phase 0/1 flows.
  }

  if (conceptId) {
    try {
      const { data, error } = await admin
        .from('aite_intervention_history')
        .select(
          'id, course_id, concept_id, episode_id, decision_event_id, outcome_event_id, submission_id, intervention, difficulty_type, pre_score, post_score, score_change, assessment_difficulty, assessment_item_count, time_spent_seconds, attempt_count, round, mastery_achieved, experiment_group, created_at'
        )
        .eq('user_id', userId)
        .eq('concept_id', conceptId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(1)
      if (!error && Array.isArray(data) && data[0]) {
        const previous = normalizeInterventionHistoryEntry(data[0])
        if (previous) previousIntervention = previous.intervention
      }
    } catch {
      // Best-effort previous-intervention lookup.
    }
  }

  const diagnosis = conceptId
    ? diagnoses.find((entry) => entry.conceptId === conceptId) ?? null
    : null

  let ruleSelection: AiteRuleSelection | null = null
  if (conceptId) {
    const availableModalities = Array.from(
      new Set(
        getEligibleTaggedResources(conceptId, ['video']).map((resource) => resource.modality)
      )
    )
    ruleSelection = buildRuleSelection(
      diagnosis?.difficultyType ?? null,
      previousIntervention,
      availableModalities
    )
  }

  return {
    diagnosis,
    diagnoses,
    interventionHistory,
    previousIntervention,
    ruleSelection,
  }
}

export const AITE_DIAGNOSIS_POLICY = AITE_DIAGNOSIS_POLICY_VERSION
export const AITE_SELECTION_POLICY = AITE_SELECTION_POLICY_VERSION
