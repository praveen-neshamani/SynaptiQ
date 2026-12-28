import { getAuraAdmin } from '@/lib/supabase/aura-admin'
import { AuraEngineError } from '@/lib/mastery/estimator'

export async function loadActiveAiteConfig() {
  const db = getAuraAdmin()
  const { data, error } = await db
    .from('aite_model_versions')
    .select(
      'version, alpha, warmup_obs, discount_gamma, cooldown_turns, max_consecutive_passive, tie_epsilon, parameters'
    )
    .eq('is_active', true)
    .limit(1)
    .maybeSingle()

  if (error) throw error
  if (!data) {
    throw new AuraEngineError('No active AITE model version found in aura.aite_model_versions.', 503)
  }

  const p = (data.parameters ?? {}) as Record<string, unknown>
  return {
    model_version: data.version as string,
    alpha: Number(data.alpha),
    warmup_obs: Number(data.warmup_obs),
    tier0_max_obs_exclusive: Number(p.tier0_max_obs_exclusive ?? 3),
    discount_gamma: Number(data.discount_gamma),
    cooldown_turns: Number(data.cooldown_turns),
    max_consecutive_passive: Number(data.max_consecutive_passive),
    tie_epsilon: Number(data.tie_epsilon),
    fatigue_penalty_weight: Number(p.fatigue_penalty_weight ?? 0.05),
    eps_greedy_tier1: Number(p.eps_greedy_tier1 ?? 0.2),
    passive_arms: Array.isArray(p.passive_arms)
      ? (p.passive_arms as string[])
      : ['podcast', 'text_learning', 'solved_example'],
    fallback_arms: Array.isArray(p.fallback_arms)
      ? (p.fallback_arms as string[])
      : ['ai_tutor', 'text_learning'],
  }
}
