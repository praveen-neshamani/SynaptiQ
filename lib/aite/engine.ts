import { createHash } from 'crypto'
import { InterventionModality, TaggedLearningResource } from '@/lib/courses/types'
import { getEligibleTaggedResources } from './content-catalog'
import { AiteDecision, BanditArmState, ExperimentGroup } from './types'

export const MAX_INTERVENTION_ROUNDS = 3
export const DEFAULT_BANDIT_EPSILON = 0.2
export const MASTERY_THRESHOLD = 0.8 // >= 80% on unseen quiz items
export const AITE_POLICY_VERSION = 'aite-phase0-v1'
export const AITE_CATALOG_VERSION = 'catalog-2026-12-17'

/**
 * MetaPolicy: Deterministic sticky hash assignment of (userId, conceptId)
 * to either 'control' (status-quo re-watch) or 'aite' (adaptive bandit).
 */
export function assignExperimentGroup(userId: string, conceptId: string): ExperimentGroup {
  const digest = createHash('md5').update(`${userId}|${conceptId}`).digest('hex')
  const lastByte = parseInt(digest.slice(-2), 16)
  return lastByte % 2 === 1 ? 'aite' : 'control'
}

/**
 * ConceptPolicy: Pooled per-concept epsilon-greedy bandit over Beta posteriors.
 * - Random tie-breaking among max-mean arms eliminates index-0 ordering bias.
 * - Closed-form exact propensity calculation supports unbiased IPS auditing.
 */
export function selectArmEpsilonGreedy(
  eligibleArms: InterventionModality[],
  banditStates: Map<InterventionModality, BanditArmState>,
  eps: number = DEFAULT_BANDIT_EPSILON
): { arm: InterventionModality; propensity: number; meanEstimate: number } {
  if (eligibleArms.length === 0) {
    return { arm: 'ai_tutor', propensity: 1.0, meanEstimate: 0.5 }
  }

  const means: Record<string, number> = {}
  let maxMean = -1
  for (const arm of eligibleArms) {
    const st = banditStates.get(arm) || { arm, alpha: 1, beta: 1, pulls: 0 }
    const m = st.alpha / Math.max(st.alpha + st.beta, 1)
    means[arm] = m
    if (m > maxMean) maxMean = m
  }

  // Uniform random tie-breaking across all arms tied for best mean
  const topArms = eligibleArms.filter((a) => Math.abs(means[a] - maxMean) < 1e-9)
  const exploitArm = topArms[Math.floor(Math.random() * topArms.length)]

  const explore = Math.random() < eps
  const chosenArm = explore
    ? eligibleArms[Math.floor(Math.random() * eligibleArms.length)]
    : exploitArm

  const isTop = topArms.includes(chosenArm)
  const propensity =
    eps / eligibleArms.length + (1 - eps) * (isTop ? 1 / topArms.length : 0)

  return {
    arm: chosenArm,
    propensity: Number(propensity.toFixed(6)),
    meanEstimate: means[chosenArm],
  }
}

export function runAiteDecision(params: {
  userId: string
  conceptId: string
  round: number
  excludedArms: InterventionModality[]
  banditStates: Map<InterventionModality, BanditArmState>
  eps?: number
  experimentGroup?: ExperimentGroup
  /** Phase 2: restrict AITE selection to rule-filtered eligible modalities. */
  allowedArms?: InterventionModality[]
}): AiteDecision {
  const {
    userId,
    conceptId,
    round,
    excludedArms,
    banditStates,
    eps = DEFAULT_BANDIT_EPSILON,
    experimentGroup: assignedGroup,
    allowedArms,
  } = params
  const experimentGroup = assignedGroup || assignExperimentGroup(userId, conceptId)

  // Guardrail 1: Escalate to faculty if student exceeded max intervention rounds
  if (round >= MAX_INTERVENTION_ROUNDS) {
    return {
      conceptId,
      experimentGroup,
      round,
      chosenArm: 'ai_tutor',
      propensity: 1.0,
      eligibleArms: [],
      excludedArms,
      escalatedToFaculty: true,
      reason: `Reached maximum ${MAX_INTERVENTION_ROUNDS} automated intervention rounds without mastery. Escalated for instructor support.`,
      resource: null,
    }
  }

  // Control condition: status-quo video review (when not yet excluded; otherwise fallback cleanly)
  if (experimentGroup === 'control') {
    const allTagged = getEligibleTaggedResources(conceptId, [])
    const videoRes = allTagged.find((r) => r.modality === 'video') || allTagged[0] || null
    return {
      conceptId,
      experimentGroup: 'control',
      round,
      chosenArm: videoRes?.modality || 'video',
      propensity: 1.0,
      eligibleArms: [videoRes?.modality || 'video'],
      excludedArms,
      escalatedToFaculty: false,
      reason: 'Control baseline: revisit the lecture video before re-testing on fresh questions.',
      resource: videoRes,
    }
  }

  // Experimental AITE condition:
  // - Always exclude 'video' because the student already watched the lecture video before failing the pre-test.
  // - Exclude any modality that already failed in THIS stuck episode (episode-only exclusion).
  const episodeExcluded: InterventionModality[] = excludedArms.includes('video')
    ? excludedArms
    : ['video', ...excludedArms]

  const eligibleResources = getEligibleTaggedResources(conceptId, episodeExcluded)
  const resourceMap = new Map<InterventionModality, TaggedLearningResource>()
  for (const res of eligibleResources) {
    if (!resourceMap.has(res.modality)) resourceMap.set(res.modality, res)
  }

  let eligibleArms = Array.from(resourceMap.keys())
  if (allowedArms && allowedArms.length > 0) {
    const ruleEligible = eligibleArms.filter((arm) => allowedArms.includes(arm))
    if (ruleEligible.length > 0) eligibleArms = ruleEligible
  }
  if (eligibleArms.length === 0) {
    return {
      conceptId,
      experimentGroup: 'aite',
      round,
      chosenArm: 'ai_tutor',
      propensity: 1.0,
      eligibleArms: [],
      excludedArms: episodeExcluded,
      escalatedToFaculty: true,
      reason: 'All tagged intervention modalities for this concept were attempted. Escalated to instructor.',
      resource: null,
    }
  }

  const { arm, propensity, meanEstimate } = selectArmEpsilonGreedy(eligibleArms, banditStates, eps)
  const chosenResource = resourceMap.get(arm) || null

  return {
    conceptId,
    experimentGroup: 'aite',
    round,
    chosenArm: arm,
    propensity,
    eligibleArms,
    excludedArms: episodeExcluded,
    escalatedToFaculty: false,
    reason: `Selected '${arm.replace('_', ' ')}' (pooled mastery gain est. ${Math.round(meanEstimate * 100)}%, excluding ${episodeExcluded.length} prior/failed modality/modalities).`,
    resource: chosenResource,
  }
}

/**
 * 95% Wilson score confidence interval for binomial proportions (safe for small N).
 */
export function wilsonConfidenceInterval(
  successes: number,
  total: number,
  z = 1.96
): { rate: number; lower: number; upper: number } {
  if (total <= 0) return { rate: 0, lower: 0, upper: 0 }
  const p = successes / total
  const z2 = z * z
  const denom = 1 + z2 / total
  const center = (p + z2 / (2 * total)) / denom
  const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom
  return {
    rate: Number(p.toFixed(4)),
    lower: Number(Math.max(0, center - half).toFixed(4)),
    upper: Number(Math.min(1, center + half).toFixed(4)),
  }
}
