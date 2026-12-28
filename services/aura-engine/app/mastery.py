from __future__ import annotations

import math
from datetime import datetime, timezone

from app.models import (
    CalibrationFlag,
    EvidenceDirection,
    MasteryEstimateRequest,
    MasteryEstimateResponse,
    MasteryModelParams,
    MasteryStatus,
)

PROB_MIN = 0.01
PROB_MAX = 0.99


def clamp_prob(p: float) -> float:
    return max(PROB_MIN, min(PROB_MAX, p))


def apply_forgetting_decay(
    p0: float,
    elapsed_days: float,
    decay_lambda: float,
    p_inf: float,
) -> float:
    """P_t = P_inf + (P_0 - P_inf) * exp(-lambda * dt)."""
    if elapsed_days <= 0 or decay_lambda <= 0:
        return clamp_prob(p0)
    decayed = p_inf + (p0 - p_inf) * math.exp(-decay_lambda * elapsed_days)
    return round(clamp_prob(decayed), 5)


def difficulty_weight(
    difficulty: str,
    is_correct: bool,
    params: MasteryModelParams,
) -> float:
    if difficulty == "easy":
        return params.weight_easy_correct if is_correct else params.weight_easy_incorrect
    if difficulty == "hard":
        return params.weight_hard_correct if is_correct else params.weight_hard_incorrect
    return params.weight_medium_correct if is_correct else params.weight_medium_incorrect


def compute_calibration_flag(
    confidence_pre: float | None,
    is_correct: bool | None,
) -> CalibrationFlag:
    """Selective confidence informs diagnosis only — never mastery probability (§7.5)."""
    if confidence_pre is None or is_correct is None:
        return "not_collected"
    if confidence_pre >= 0.70 and not is_correct:
        return "overconfident"
    if confidence_pre <= 0.35 and is_correct:
        return "underconfident"
    return "aligned"


def resolve_status(
    posterior: float,
    current_status: MasteryStatus,
    threshold: float,
    is_confirmation_pass: bool,
    retained_on_revision: bool,
    hints_reveal_count: int,
    had_new_evidence: bool,
) -> MasteryStatus:
    """
    §7.8 Confirmation Rule:
      - posterior >= 0.85 makes learner ELIGIBLE for confirmation only.
      - 'confirmed' requires confirmation pass + zero reveal hints + retention check.
    """
    if posterior >= threshold:
        if (
            current_status == "confirmed"
            or (is_confirmation_pass and retained_on_revision and hints_reveal_count == 0)
        ):
            return "confirmed"
        return "eligible_for_confirmation"

    if current_status == "confirmed" and had_new_evidence:
        return "needs_revision"

    return "learning" if had_new_evidence else current_status


def estimate_mastery(req: MasteryEstimateRequest) -> MasteryEstimateResponse:
    params = req.params
    now = req.now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)

    elapsed_days = 0.0
    if req.last_evidence_at is not None:
        last_dt = req.last_evidence_at
        if last_dt.tzinfo is None:
            last_dt = last_dt.replace(tzinfo=timezone.utc)
        elapsed_days = max(0.0, (now - last_dt).total_seconds() / 86400.0)

    eff_lambda = (
        req.decay_lambda
        if req.decay_lambda is not None
        else params.forgetting_default_lambda
    )
    prior = clamp_prob(req.prior_prob if req.prior_evidence_count > 0 else params.prior_default)
    decayed_prior = apply_forgetting_decay(
        p0=prior,
        elapsed_days=elapsed_days,
        decay_lambda=eff_lambda,
        p_inf=params.forgetting_p_inf,
    )

    # §7.7 Skipped question invariant: NEVER treated as incorrect, NEVER reduces mastery.
    if req.response_status == "skipped" or req.is_correct is None:
        status = req.current_status if req.prior_evidence_count > 0 else "unseen"
        return MasteryEstimateResponse(
            user_id=req.user_id,
            concept_id=req.concept_id,
            prior_prob=round(prior, 5),
            decayed_prior_prob=decayed_prior,
            posterior_prob=decayed_prior,
            status=status,
            evidence_weight=0.0,
            hint_factor=1.0,
            rapid_guess_flagged=False,
            direction="neutral",
            calibration_flag="not_collected",
            eligible_for_confirmation=decayed_prior >= params.mastery_eligible_threshold,
            elapsed_days=round(elapsed_days, 4),
            model_version=req.model_version,
            rationale="Skipped item logged separately; no mastery penalty applied.",
        )

    base_w = difficulty_weight(req.difficulty, req.is_correct, params)

    # §7.3 Hint adjustment (applied once per attempt; nudge vs reveal distinguished)
    eff_hints = req.hints_nudge_count * 1.0 + req.hints_reveal_count * params.reveal_hint_multiplier
    hint_factor = math.exp(-params.hint_decay_lambda_h * eff_hints) if eff_hints > 0 else 1.0

    if req.is_correct:
        eff_weight = base_w * hint_factor
    else:
        # Incorrect despite hints provides mildly stronger negative evidence (capped).
        hint_penalty_boost = min(1.5, 1.0 + 0.15 * eff_hints)
        eff_weight = base_w * hint_penalty_boost

    # §7.4 Response time guard: long response times NEVER penalize mastery.
    # Ultra-rapid correct clicks damp positive evidence weight gently.
    rapid_guess_flagged = False
    if req.response_time_ms is not None:
        min_plausible_ms = max(1500, int(req.expected_time_sec * 150))
        if req.response_time_ms < min_plausible_ms:
            rapid_guess_flagged = True
            if req.is_correct:
                eff_weight *= 0.5

    # Tempered Bayes' rule: P(K|E) proportional to P(K) * [P(E|K)/P(E|~K)]^eff_weight
    p_e_given_k = (
        params.p_correct_given_known
        if req.is_correct
        else (1.0 - params.p_correct_given_known)
    )
    p_e_given_not_k = (
        params.p_correct_given_unknown
        if req.is_correct
        else (1.0 - params.p_correct_given_unknown)
    )

    lik_k = math.pow(p_e_given_k, eff_weight)
    lik_not_k = math.pow(p_e_given_not_k, eff_weight)
    denom = decayed_prior * lik_k + (1.0 - decayed_prior) * lik_not_k
    posterior = round(clamp_prob((decayed_prior * lik_k) / denom), 5)

    direction: EvidenceDirection = "positive" if req.is_correct else "negative"
    calibration_flag = compute_calibration_flag(req.confidence_pre, req.is_correct)
    next_status = resolve_status(
        posterior=posterior,
        current_status=req.current_status,
        threshold=params.mastery_eligible_threshold,
        is_confirmation_pass=req.is_confirmation_pass,
        retained_on_revision=req.retained_on_revision,
        hints_reveal_count=req.hints_reveal_count,
        had_new_evidence=True,
    )

    notes = [
        f"{'Correct' if req.is_correct else 'Incorrect'} ({req.difficulty}) weighted {eff_weight:.3f}",
    ]
    if eff_hints > 0:
        notes.append(f"hints={req.hints_nudge_count} nudge/{req.hints_reveal_count} reveal")
    if rapid_guess_flagged:
        notes.append("rapid-guess damped")
    if next_status == "eligible_for_confirmation":
        notes.append("eligible for confirmation (not auto-confirmed)")

    return MasteryEstimateResponse(
        user_id=req.user_id,
        concept_id=req.concept_id,
        prior_prob=round(prior, 5),
        decayed_prior_prob=decayed_prior,
        posterior_prob=posterior,
        status=next_status,
        evidence_weight=round(eff_weight, 4),
        hint_factor=round(hint_factor, 4),
        rapid_guess_flagged=rapid_guess_flagged,
        direction=direction,
        calibration_flag=calibration_flag,
        eligible_for_confirmation=posterior >= params.mastery_eligible_threshold,
        elapsed_days=round(elapsed_days, 4),
        model_version=req.model_version,
        rationale="; ".join(notes),
    )
