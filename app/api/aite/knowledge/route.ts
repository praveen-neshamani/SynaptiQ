import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient, isAdminConfigError } from '@/lib/supabase/admin'
import { enforceRateLimit } from '@/lib/api/security'
import {
  AITE_KNOWLEDGE_MODEL_VERSION,
  AITE_TRIGGER_POLICY_VERSION,
  buildRemediation,
  evaluateTriggerLocally,
  normalizeKnowledgeState,
  normalizeTriggerEvaluation,
  type ConceptKnowledgeState,
} from '@/lib/aite/knowledge'
import {
  AITE_DIAGNOSIS_POLICY_VERSION,
  AITE_SELECTION_POLICY_VERSION,
} from '@/lib/aite/diagnosis'
import { loadDiagnosisContext } from '@/lib/aite/diagnosis-server'

function isMissingSchemaError(message: string): boolean {
  return /does not exist|schema cache|42883|PGRST202|could not find the function/i.test(message)
}

export async function GET(req: Request) {
  try {
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const limited = enforceRateLimit({
      req,
      scope: 'aite:knowledge',
      userId: user?.id,
      limit: 120,
      windowMs: 60_000,
    })
    if (limited) return limited

    const { searchParams } = new URL(req.url)
    const conceptId = (searchParams.get('conceptId') || '').trim()
    const courseId = (searchParams.get('courseId') || 'tree-graph-traversals').trim()

    if (conceptId.length > 120 || courseId.length > 80) {
      return NextResponse.json({ error: 'Invalid conceptId or courseId.' }, { status: 400 })
    }

    let admin = null
    if (user) {
      try {
        admin = getAdminClient()
      } catch (err) {
        if (isAdminConfigError(err)) {
          if (process.env.NODE_ENV === 'production') {
            return NextResponse.json({ error: err.message }, { status: 503 })
          }
        } else {
          throw err
        }
      }
    }

    if (user && admin) {
      const { data: stateRows, error: stateError } = await admin
        .from('concept_knowledge_state')
        .select(
          'concept_id, course_id, p_know, opportunities, correct_count, last_phase, model_version, updated_at'
        )
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false })

      if (stateError) {
        const missing = isMissingSchemaError(stateError.message)
        return NextResponse.json(
          {
            error: missing
              ? 'Knowledge tracing unavailable: concept_knowledge_state could not be read. Apply lib/db/schema.sql in Supabase SQL Editor.'
              : stateError.message || 'Could not load knowledge state.',
            detail: stateError.message,
          },
          { status: missing ? 503 : 500 }
        )
      }

      const knowledgeStates: ConceptKnowledgeState[] = []
      for (const row of stateRows || []) {
        const normalized = normalizeKnowledgeState(row)
        if (normalized) knowledgeStates.push(normalized)
      }

      let trigger = null
      if (conceptId) {
        const { data: triggerData, error: triggerError } = await admin.rpc('aite_evaluate_trigger', {
          p_user_id: user.id,
          p_course_id: courseId,
          p_concept_id: conceptId,
        })
        if (triggerError) {
          const missing = isMissingSchemaError(triggerError.message)
          return NextResponse.json(
            {
              error: missing
                ? 'Knowledge tracing unavailable: aite_evaluate_trigger failed. Apply lib/db/schema.sql in Supabase SQL Editor.'
                : triggerError.message || 'Could not evaluate trigger state.',
              detail: triggerError.message,
            },
            { status: missing ? 503 : 500 }
          )
        }
        trigger = normalizeTriggerEvaluation(triggerData)
      }

      const knowledgeState = conceptId
        ? knowledgeStates.find((state) => state.conceptId === conceptId) ?? null
        : null

      // Phase 2: difficulty diagnosis, previous-intervention history, and the
      // explainable rule-selection context. Degrades to empty if unavailable.
      const diagnosisContext = await loadDiagnosisContext(admin, {
        userId: user.id,
        courseId,
        conceptId,
        historyLimit: 25,
      })

      return NextResponse.json({
        conceptId: conceptId || null,
        courseId,
        knowledgeState,
        knowledgeStates,
        trigger,
        remediation: trigger ? buildRemediation(trigger) : null,
        modelVersion: AITE_KNOWLEDGE_MODEL_VERSION,
        triggerPolicyVersion: AITE_TRIGGER_POLICY_VERSION,
        diagnosis: diagnosisContext.diagnosis,
        diagnoses: diagnosisContext.diagnoses,
        interventionHistory: diagnosisContext.interventionHistory,
        previousIntervention: diagnosisContext.previousIntervention,
        ruleSelection: diagnosisContext.ruleSelection,
        diagnosisPolicyVersion: AITE_DIAGNOSIS_POLICY_VERSION,
        selectionPolicyVersion: AITE_SELECTION_POLICY_VERSION,
      })
    }

    // Dev fallback: no authenticated user or no configured service role key.
    if (conceptId) {
      const trigger = evaluateTriggerLocally({
        conceptId,
        courseId,
        state: null,
        prerequisiteStates: {},
      })
      return NextResponse.json({
        conceptId,
        courseId,
        knowledgeState: null,
        knowledgeStates: [],
        trigger,
        remediation: buildRemediation(trigger),
        modelVersion: AITE_KNOWLEDGE_MODEL_VERSION,
        triggerPolicyVersion: AITE_TRIGGER_POLICY_VERSION,
        diagnosis: null,
        diagnoses: [],
        interventionHistory: [],
        previousIntervention: null,
        ruleSelection: null,
        diagnosisPolicyVersion: AITE_DIAGNOSIS_POLICY_VERSION,
        selectionPolicyVersion: AITE_SELECTION_POLICY_VERSION,
        persistenceWarning: user
          ? 'Dev mode: Supabase service credential is not configured, so knowledge state was not loaded from Supabase.'
          : 'Dev mode: no authenticated user, so knowledge state is local only.',
      })
    }

    return NextResponse.json({
      conceptId: null,
      courseId,
      knowledgeState: null,
      knowledgeStates: [],
      trigger: null,
      remediation: null,
      modelVersion: AITE_KNOWLEDGE_MODEL_VERSION,
      triggerPolicyVersion: AITE_TRIGGER_POLICY_VERSION,
      diagnosis: null,
      diagnoses: [],
      interventionHistory: [],
      previousIntervention: null,
      ruleSelection: null,
      diagnosisPolicyVersion: AITE_DIAGNOSIS_POLICY_VERSION,
      selectionPolicyVersion: AITE_SELECTION_POLICY_VERSION,
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load knowledge state'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
