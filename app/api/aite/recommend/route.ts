import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient, isAdminConfigError } from '@/lib/supabase/admin'
import { enforceRateLimit, verifyMutationRequest } from '@/lib/api/security'
import { InterventionModality } from '@/lib/courses/types'
import {
  AITE_CATALOG_VERSION,
  AITE_POLICY_VERSION,
  MAX_INTERVENTION_ROUNDS,
  runAiteDecision,
} from '@/lib/aite/engine'
import { AiteDecision, AiteEpisode, BanditArmState } from '@/lib/aite/types'
import { getEligibleTaggedResources } from '@/lib/aite/content-catalog'
import {
  buildRemediation,
  evaluateTriggerLocally,
  normalizeTriggerEvaluation,
} from '@/lib/aite/knowledge'
import { buildRuleSelection, type AiteRuleSelection } from '@/lib/aite/diagnosis'
import { loadDiagnosisContext } from '@/lib/aite/diagnosis-server'

function attachLocalTrigger(decision: AiteDecision, conceptId: string, courseId: string): AiteDecision {
  const trigger = evaluateTriggerLocally({
    conceptId,
    courseId,
    state: null,
    prerequisiteStates: {},
  })
  decision.trigger = trigger
  decision.triggered = trigger.shouldTrigger
  decision.remediation = buildRemediation(trigger)
  return decision
}

function normalizeEpisode(data: unknown): AiteEpisode | null {
  if (!data) return null
  if (Array.isArray(data)) return (data[0] as AiteEpisode) || null
  if (typeof data === 'object') return data as AiteEpisode
  return null
}

function isMissingSchemaError(message: string): boolean {
  return /does not exist|schema cache|42883|PGRST202|could not find the function/i.test(message)
}

function rpcFailure(
  fallbackMessage: string,
  error: { message: string; code?: string }
): NextResponse {
  const missingSchema = isMissingSchemaError(error.message)
  const status = missingSchema
    ? 503
    : error.code === '42501'
      ? 403
      : error.code === '22023'
        ? 400
        : error.code === '54000'
          ? 429
          : 500
  return NextResponse.json(
    {
      error: missingSchema
        ? `${fallbackMessage} Apply lib/db/schema.sql in Supabase SQL Editor.`
        : error.message || fallbackMessage,
      detail: error.message,
    },
    { status }
  )
}

export async function POST(req: Request) {
  try {
    const guard = verifyMutationRequest(req)
    if (guard) return guard

    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const limited = enforceRateLimit({
      req,
      scope: 'aite:recommend',
      userId: user?.id,
      limit: 60,
      windowMs: 60_000,
    })
    if (limited) return limited

    // Phase 0: the client only supplies identifiers. Round, exclusions,
    // experiment group, and propensity are server-owned.
    const body = (await req.json()) as {
      courseId?: string
      conceptId?: string
    }
    const { courseId = 'tree-graph-traversals', conceptId } = body

    if (!conceptId || typeof conceptId !== 'string') {
      return NextResponse.json({ error: 'conceptId is required' }, { status: 400 })
    }
    if (conceptId.length > 120 || typeof courseId !== 'string' || courseId.length > 80) {
      return NextResponse.json({ error: 'Invalid courseId or conceptId' }, { status: 400 })
    }

    // Local/dev fallback when no authenticated user exists. Production requires auth.
    if (!user?.id) {
      const decision = runAiteDecision({
        userId: 'dev-anonymous-student',
        conceptId,
        round: 0,
        excludedArms: [],
        banditStates: new Map(),
      })
      decision.persistenceWarning = 'Dev mode: no authenticated user, so the decision was not persisted.'
      decision.assignmentProbability = 0.5
      decision.policyVersion = AITE_POLICY_VERSION
      decision.catalogVersion = AITE_CATALOG_VERSION
      decision.resourceId = decision.resource?.id ?? null
      decision.diagnosis = null
      decision.ruleSelection = buildRuleSelection(null, null)
      return NextResponse.json(attachLocalTrigger(decision, conceptId, courseId))
    }

    let admin
    try {
      admin = getAdminClient()
    } catch (err) {
      if (isAdminConfigError(err)) {
        if (process.env.NODE_ENV === 'production') {
          return NextResponse.json({ error: err.message }, { status: 503 })
        }
        const decision = runAiteDecision({
          userId: user.id,
          conceptId,
          round: 0,
          excludedArms: [],
          banditStates: new Map(),
        })
        decision.persistenceWarning = `Dev mode: ${err.message}`
        decision.policyVersion = AITE_POLICY_VERSION
        decision.catalogVersion = AITE_CATALOG_VERSION
        decision.resourceId = decision.resource?.id ?? null
        decision.diagnosis = null
        decision.ruleSelection = buildRuleSelection(null, null)
        return NextResponse.json(attachLocalTrigger(decision, conceptId, courseId))
      }
      throw err
    }

    // Service-role client bypasses RLS, so all queries below must be scoped by
    // the verified user id (never a request-body user id).
    //
    // Phase 2: load the server-owned difficulty diagnosis and the learner's
    // previous-intervention history for this concept. Both degrade gracefully
    // if the Phase 2 schema has not been applied yet.
    const diagnosisContext = await loadDiagnosisContext(admin, {
      userId: user.id,
      courseId,
      conceptId,
    })
    const diagnosis = diagnosisContext.diagnosis

    // Phase 1: evaluate the prerequisite-aware trigger from server-owned
    // knowledge state before starting or resuming an intervention episode.
    const { data: triggerData, error: triggerError } = await admin.rpc(
      'aite_evaluate_trigger',
      {
        p_user_id: user.id,
        p_course_id: courseId,
        p_concept_id: conceptId,
      }
    )

    if (triggerError) {
      return rpcFailure('AITE trigger evaluation failed.', triggerError)
    }

    const triggerEvaluation = normalizeTriggerEvaluation(triggerData)
    if (!triggerEvaluation) {
      return NextResponse.json(
        { error: 'Could not evaluate the prerequisite-aware AITE trigger.' },
        { status: 500 }
      )
    }
    const remediation = buildRemediation(triggerEvaluation)

    if (!triggerEvaluation.shouldTrigger) {
      const holdDecision: AiteDecision = {
        conceptId,
        experimentGroup: 'control',
        round: 0,
        chosenArm: 'ai_tutor',
        propensity: 1,
        eligibleArms: [],
        excludedArms: [],
        escalatedToFaculty: false,
        reason: triggerEvaluation.reason,
        resource: null,
        episodeId: null,
        assignmentProbability: 0.5,
        policyVersion: AITE_POLICY_VERSION,
        catalogVersion: AITE_CATALOG_VERSION,
        resourceId: null,
        eventId: null,
        triggered: false,
        trigger: triggerEvaluation,
        remediation,
        diagnosis,
        ruleSelection: diagnosisContext.ruleSelection,
      }
      return NextResponse.json(holdDecision)
    }

    const banditStates = new Map<InterventionModality, BanditArmState>()
    const { data: rows, error: banditError } = await admin
      .from('concept_bandit_state')
      .select('arm, alpha, beta, pulls')
      .eq('concept_id', conceptId)

    if (banditError) {
      return NextResponse.json(
        {
          error:
            'AITE persistence unavailable: concept_bandit_state could not be read. Apply lib/db/schema.sql in Supabase.',
          detail: banditError.message,
        },
        { status: isMissingSchemaError(banditError.message) ? 503 : 500 }
      )
    }
    if (rows) {
      for (const r of rows) {
        const arm = r.arm as InterventionModality
        banditStates.set(arm, {
          arm,
          alpha: Number(r.alpha) || 1,
          beta: Number(r.beta) || 1,
          pulls: Number(r.pulls) || 0,
        })
      }
    }

    // Server-owned episode: round, failed-arm exclusions, and sticky assignment.
    const { data: episodeData, error: episodeError } = await admin.rpc(
      'aite_start_or_resume_episode',
      {
        p_user_id: user.id,
        p_course_id: courseId,
        p_concept_id: conceptId,
        p_policy_version: AITE_POLICY_VERSION,
        p_catalog_version: AITE_CATALOG_VERSION,
      }
    )

    if (episodeError) {
      return rpcFailure(
        'AITE persistence unavailable: aite_start_or_resume_episode failed.',
        episodeError
      )
    }

    const episode = normalizeEpisode(episodeData)
    if (!episode) {
      return NextResponse.json(
        { error: 'Could not start or resume an AITE episode.' },
        { status: 500 }
      )
    }

    const episodeExcluded = (episode.failed_arms || []) as InterventionModality[]
    const episodeExcludedWithVideo: InterventionModality[] = episodeExcluded.includes('video')
      ? episodeExcluded
      : ['video', ...episodeExcluded]

    // Phase 2 rule-based eligibility: restrict AITE's episode-eligible arms to
    // the modalities mapped to the diagnosed difficulty and avoid repeating
    // the previous intervention when an alternative mapped modality exists.
    // SQL aite_log_decision recomputes the same eligible set and propensity.
    const episodeAvailableArms = Array.from(
      new Set(
        getEligibleTaggedResources(conceptId, episodeExcludedWithVideo).map(
          (resource) => resource.modality
        )
      )
    )
    const ruleSelection: AiteRuleSelection | null =
      episode.experiment_group === 'aite'
        ? buildRuleSelection(
            diagnosis?.difficultyType ?? null,
            diagnosisContext.previousIntervention,
            episodeAvailableArms
          )
        : null
    const allowedArms =
      ruleSelection && ruleSelection.difficultyType
        ? ruleSelection.availableModalities
        : undefined

    if (episode.status === 'escalated' || episode.rounds_used >= MAX_INTERVENTION_ROUNDS) {
      if (episode.status === 'active') {
        const { error: escalateError } = await admin.rpc('aite_escalate_episode', {
          p_user_id: user.id,
          p_episode_id: episode.id,
          p_reason: 'Automated intervention round limit reached.',
        })
        if (escalateError) {
          return rpcFailure('AITE escalation could not be persisted.', escalateError)
        }
      }
      return NextResponse.json({
        conceptId,
        experimentGroup: episode.experiment_group,
        round: episode.rounds_used,
        chosenArm: 'ai_tutor',
        propensity: 1,
        eligibleArms: [],
        excludedArms: episodeExcluded,
        escalatedToFaculty: true,
        reason: 'This concept has been escalated to faculty after the automated intervention limit.',
        resource: null,
        episodeId: episode.id,
        assignmentProbability: Number(episode.assignment_probability),
        policyVersion: episode.policy_version,
        catalogVersion: episode.catalog_version,
        resourceId: null,
        eventId: null,
        triggered: triggerEvaluation.shouldTrigger,
        trigger: triggerEvaluation,
        remediation: null,
        diagnosis,
        ruleSelection,
      } satisfies AiteDecision)
    }

    const decision = runAiteDecision({
      userId: user.id,
      conceptId,
      round: Number(episode.rounds_used) || 0,
      excludedArms: episodeExcluded,
      banditStates,
      experimentGroup: episode.experiment_group,
      allowedArms,
    })

    decision.episodeId = episode.id
    decision.assignmentProbability = Number(episode.assignment_probability)
    decision.policyVersion = episode.policy_version
    decision.catalogVersion = episode.catalog_version
    decision.resourceId = decision.resource?.id ?? null
    decision.triggered = triggerEvaluation.shouldTrigger
    decision.trigger = triggerEvaluation
    decision.remediation = remediation
    decision.diagnosis = diagnosis
    decision.ruleSelection = ruleSelection

    if (decision.escalatedToFaculty) {
      const { error: escalateError } = await admin.rpc('aite_escalate_episode', {
        p_user_id: user.id,
        p_episode_id: episode.id,
        p_reason: decision.reason,
      })
      if (escalateError) {
        return rpcFailure('AITE escalation could not be persisted.', escalateError)
      }
      return NextResponse.json(decision)
    }

    // Append the decision through the RPC. The RPC recomputes propensity from
    // the pooled bandit state; neither the client nor this route supplies it.
    const { data: loggedData, error: logError } = await admin.rpc('aite_log_decision', {
      p_user_id: user.id,
      p_episode_id: episode.id,
      p_chosen_arm: decision.chosenArm,
      p_resource_id: decision.resource?.id ?? null,
      p_reason: decision.reason,
      p_quiz_phase: 'post',
    })

    if (logError) {
      return rpcFailure('AITE decision could NOT be logged.', logError)
    }

    const logged = (loggedData || {}) as {
      eventId?: number
      round?: number
      chosenArm?: InterventionModality
      eligibleArms?: InterventionModality[]
      excludedArms?: InterventionModality[]
      propensity?: number
      assignmentProbability?: number
      policyVersion?: string
      catalogVersion?: string
      reused?: boolean
      resourceId?: string | null
      reason?: string | null
    }

    decision.eventId = logged.eventId ?? null
    decision.round = typeof logged.round === 'number' ? logged.round : decision.round
    if (logged.chosenArm) decision.chosenArm = logged.chosenArm
    if (Array.isArray(logged.eligibleArms)) decision.eligibleArms = logged.eligibleArms
    if (Array.isArray(logged.excludedArms)) decision.excludedArms = logged.excludedArms
    if (typeof logged.propensity === 'number') decision.propensity = logged.propensity
    if (typeof logged.assignmentProbability === 'number') {
      decision.assignmentProbability = logged.assignmentProbability
    }
    if (logged.policyVersion) decision.policyVersion = logged.policyVersion
    if (logged.catalogVersion) decision.catalogVersion = logged.catalogVersion

    // A repeated recommend call resumes the already-logged sticky decision.
    // Re-align the presentational resource/reason with the stored arm instead
    // of whatever arm the fresh client-side draw happened to pick.
    if (logged.reused) {
      const matchedResource =
        getEligibleTaggedResources(conceptId, decision.excludedArms).find(
          (resource) => resource.modality === decision.chosenArm
        ) ?? null
      decision.resource = matchedResource
      decision.resourceId = matchedResource?.id ?? logged.resourceId ?? null
      if (typeof logged.reason === 'string') decision.reason = logged.reason
    }

    // Log a server-owned trigger_fired event once per fresh triggered decision.
    if (triggerEvaluation.shouldTrigger && !logged.reused && !decision.escalatedToFaculty) {
      try {
        const { data: triggerEventId, error: triggerLogError } = await admin.rpc(
          'aite_log_resource_event',
          {
            p_user_id: user.id,
            p_episode_id: episode.id,
            p_event_type: 'trigger_fired',
            p_resource_id: decision.resource?.id ?? null,
            p_arm: decision.chosenArm,
            p_hint_level: null,
            p_metadata: {
              modelVersion: triggerEvaluation.modelVersion,
              triggerPolicyVersion: triggerEvaluation.triggerPolicyVersion,
              estimatedMastery: triggerEvaluation.estimatedMastery,
              recommendedAction: triggerEvaluation.recommendedAction,
              prerequisiteDeficits: triggerEvaluation.prerequisiteDeficits,
            },
          }
        )
        if (!triggerLogError && triggerEventId !== null && triggerEventId !== undefined) {
          const triggerEventNumber = Number(triggerEventId)
          if (Number.isFinite(triggerEventNumber)) decision.triggerEventId = triggerEventNumber
        }
      } catch {
        // Trigger telemetry must never block an intervention decision.
      }
    }

    return NextResponse.json(decision)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to compute AITE decision'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
