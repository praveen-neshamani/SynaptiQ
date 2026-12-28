from __future__ import annotations

import math

from app.aite_models import (
    CONTEXT_DIM,
    AiteConfig,
    AiteContextInput,
    AiteSelectRequest,
    AiteSelectResponse,
    AiteUpdateRequest,
    AiteUpdateResponse,
    ArmBanditState,
    ArmDefinition,
    ArmId,
    EligibilityEntry,
    RoutingMode,
)


def identity_matrix(d: int = CONTEXT_DIM) -> list[list[float]]:
    return [[1.0 if i == j else 0.0 for j in range(d)] for i in range(d)]


def zero_vector(d: int = CONTEXT_DIM) -> list[float]:
    return [0.0 for _ in range(d)]


def _normalize_matrix(mat: list[list[float]] | None, d: int = CONTEXT_DIM) -> list[list[float]]:
    if (
        mat is None
        or len(mat) != d
        or any(len(row) != d for row in mat)
    ):
        return identity_matrix(d)
    return [[float(v) for v in row] for row in mat]


def _normalize_vector(vec: list[float] | None, d: int = CONTEXT_DIM) -> list[float]:
    if vec is None or len(vec) != d:
        return zero_vector(d)
    return [float(v) for v in vec]


def invert_matrix(mat: list[list[float]]) -> list[list[float]]:
    """Gauss-Jordan elimination with partial pivoting (d=10, zero external deps)."""
    n = len(mat)
    aug = [
        [float(mat[i][j]) for j in range(n)] + [1.0 if i == j else 0.0 for j in range(n)]
        for i in range(n)
    ]

    for col in range(n):
        pivot_row = max(range(col, n), key=lambda r: abs(aug[r][col]))
        if abs(aug[pivot_row][col]) < 1e-12:
            # Ridge regularization guard if matrix ever nears singularity
            aug[col][col] += 1e-6
            pivot_row = col
        if pivot_row != col:
            aug[col], aug[pivot_row] = aug[pivot_row], aug[col]

        pivot = aug[col][col]
        aug[col] = [v / pivot for v in aug[col]]
        for r in range(n):
            if r == col:
                continue
            factor = aug[r][col]
            if factor != 0.0:
                aug[r] = [aug[r][c] - factor * aug[col][c] for c in range(2 * n)]

    return [row[n:] for row in aug]


def _mat_vec(mat: list[list[float]], vec: list[float]) -> list[float]:
    return [sum(row[j] * vec[j] for j in range(len(vec))) for row in mat]


def _dot(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def build_context_vector(ctx: AiteContextInput) -> tuple[list[float], dict[str, float]]:
    """Exact 10-feature context vector from projectdetails (1).md §9.2."""
    recent_window = ctx.recent_arms[:4]
    recent_indicator = len(set(recent_window)) / 4.0 if recent_window else 0.0
    features = {
        "mastery": round(ctx.mastery, 5),
        "calibration_gap": round(ctx.calibration_gap, 5),
        "error_streak": round(min(ctx.error_streak, 5) / 5.0, 5),
        "hint_ratio": round(ctx.hint_ratio, 5),
        "norm_response_time": round(ctx.norm_response_time, 5),
        "concept_is_code": 1.0 if ctx.concept_is_code else 0.0,
        "concept_is_abstract": 1.0 if ctx.concept_is_abstract else 0.0,
        "session_turns": round(min(ctx.session_turns, 20) / 20.0, 5),
        "audio_capability": 1.0 if ctx.audio_capability else 0.0,
        "recent_arm_indicators": round(recent_indicator, 5),
    }
    return list(features.values()), features


def _check_arm_safety_and_eligibility(
    arm: ArmDefinition,
    ctx: AiteContextInput,
    cfg: AiteConfig,
    bypass_cooldown_only: bool = False,
) -> str | None:
    """
    Stage 1: Deterministic hard eligibility & safety filter (§9.4).
    Returns veto_reason string if ineligible, else None.
    """
    aid = arm.arm_id

    # Generic DB-driven thresholds
    if ctx.mastery < arm.min_mastery:
        return f"mastery_below_floor:{arm.min_mastery:.2f}"
    if arm.max_mastery is not None and ctx.mastery > arm.max_mastery:
        return f"mastery_above_ceiling:{arm.max_mastery:.2f}"
    if arm.requires_code and not ctx.concept_is_code:
        return "requires_code_artifact"
    if arm.requires_audio and not ctx.audio_capability:
        return "requires_audio_capability"
    if arm.requires_mic and not ctx.mic_capability:
        return "requires_mic_capability"

    # Tool-specific §9.4 rules
    if aid == "simulator" and not ctx.has_visual_model:
        return "missing_visual_model"
    if aid == "flashcards":
        if not ctx.has_flashcards:
            return "missing_flashcards_content"
        if not ctx.has_seen_concept and ctx.mastery < 0.40:
            return "not_first_time_synthesis"
    if aid == "ai_tutor" and not ctx.ai_tutor_available:
        return "ai_tutor_unavailable"
    if aid == "game":
        if not ctx.has_quest_content:
            return "missing_quest_content"
        if ctx.high_frustration:
            return "veto_high_frustration"
        if ctx.strict_exam_mode:
            return "veto_strict_exam_mode"
    if aid == "tracer":
        if not ctx.has_code_artifact:
            return "missing_code_artifact"
        if not ctx.has_safe_execution:
            return "safe_execution_unavailable"
    if aid == "solved_example" and not ctx.has_worked_trace:
        return "missing_worked_trace"
    if aid == "code_debug_complete":
        if not ctx.has_seen_concept:
            return "veto_unseen_novice"
        if not ctx.has_debug_code_artifact:
            return "missing_code_artifact"
    if aid == "podcast":
        if not ctx.has_audio_asset:
            return "missing_audio_asset"
        if not ctx.bandwidth_ok:
            return "insufficient_bandwidth"
        if ctx.active_coding:
            return "veto_during_active_coding"
    if aid == "text_learning":
        if not ctx.has_text_asset:
            return "missing_text_asset"
        if not ctx.has_text_questions:
            return "missing_text_questions_4_to_5"
        if ctx.reading_fatigue:
            return "veto_reading_fatigue"
        if ctx.repeated_bounce:
            return "veto_repeated_bounce"
    if aid == "feynman":
        if not ctx.nlp_ready:
            return "nlp_not_ready"
        if not ctx.has_seen_concept:
            return "veto_unseen_concept"
        if ctx.low_confidence_dip:
            return "veto_low_confidence_dip"

    if bypass_cooldown_only:
        return None

    # Same-arm cooldown (default 2 turns), unless explicitly marked mandatory retry
    recent_cooldown = ctx.recent_arms[: cfg.cooldown_turns] if cfg.cooldown_turns > 0 else []
    if aid in recent_cooldown and ctx.mandatory_retry_arm != aid:
        return f"cooldown_{cfg.cooldown_turns}_turns"

    # Max consecutive passive arms (default 2)
    is_passive = arm.is_passive or (aid in cfg.passive_arms)
    if is_passive and cfg.max_consecutive_passive > 0:
        recent_slice = ctx.recent_arms[: cfg.max_consecutive_passive]
        if (
            len(recent_slice) >= cfg.max_consecutive_passive
            and all(r in cfg.passive_arms for r in recent_slice)
        ):
            return f"max_consecutive_passive_{cfg.max_consecutive_passive}"

    return None


def _mastery_band_priority(mastery: float) -> list[ArmId]:
    """§9.5 deterministic mastery-band routing order."""
    if mastery < 0.40:
        return ["text_learning", "podcast", "solved_example", "ai_tutor", "simulator", "flashcards", "game", "tracer", "code_debug_complete", "feynman"]
    if mastery < 0.70:
        return ["simulator", "ai_tutor", "game", "solved_example", "tracer", "text_learning", "code_debug_complete", "flashcards", "feynman", "podcast"]
    if mastery < 0.85:
        return ["tracer", "code_debug_complete", "simulator", "ai_tutor", "feynman", "game", "flashcards", "text_learning", "solved_example", "podcast"]
    return ["flashcards", "ai_tutor", "feynman", "code_debug_complete", "tracer", "simulator", "text_learning", "game", "solved_example", "podcast"]


def _lru_rank(arm_id: ArmId, recent_arms: list[ArmId]) -> int:
    """Larger value = less recently used (preferred during tie-break)."""
    try:
        return recent_arms.index(arm_id)
    except ValueError:
        return len(recent_arms) + 100


def _pick_with_tie_break(
    scores: dict[ArmId, float],
    recent_arms: list[ArmId],
    tie_epsilon: float,
) -> tuple[ArmId, list[ArmId]]:
    max_score = max(scores.values())
    tied = [aid for aid, s in scores.items() if (max_score - s) <= tie_epsilon]
    # Prefer least-recently-used arm within tie_epsilon; deterministic alphabetical fallback
    tied_sorted = sorted(tied, key=lambda aid: (-_lru_rank(aid, recent_arms), aid))
    return tied_sorted[0], tied


def select_intervention(req: AiteSelectRequest) -> AiteSelectResponse:
    cfg = req.config
    ctx = req.context
    context_x, context_features = build_context_vector(ctx)

    state_map: dict[ArmId, ArmBanditState] = {s.arm_id: s for s in req.arm_states}
    arm_map: dict[ArmId, ArmDefinition] = {a.arm_id: a for a in req.arms}

    # ── Stage 1: Hard Eligibility & Safety Filter (BEFORE fatigue) ───
    eligibility_logs: list[EligibilityEntry] = []
    eligible_arms: list[ArmId] = []

    for arm in req.arms:
        veto = _check_arm_safety_and_eligibility(arm, ctx, cfg)
        eligibility_logs.append(
            EligibilityEntry(arm_id=arm.arm_id, is_eligible=(veto is None), veto_reason=veto)
        )
        if veto is None:
            eligible_arms.append(arm.arm_id)

    routing_mode: RoutingMode
    fallback_used = False

    if not eligible_arms:
        # §9.4 Safe fallback: AI Tutor or Text — STILL enforces hard safety constraints
        for fb in cfg.fallback_arms:
            fb_def = arm_map.get(fb)
            if fb_def is None:
                continue
            veto = _check_arm_safety_and_eligibility(fb_def, ctx, cfg, bypass_cooldown_only=True)
            if veto is None:
                eligible_arms.append(fb)
        if not eligible_arms:
            raise ValueError(
                "No eligible interventions satisfy hard safety constraints for this context."
            )
        fallback_used = True

    # ── Stage 2: Per-Arm/Context Cold-Start Tiering ──────────────────
    # Per user clarification 3A: warm-up is checked per eligible arm, NOT total decisions.
    per_arm_obs = {aid: (state_map[aid].obs_count if aid in state_map else 0) for aid in eligible_arms}
    min_arm_obs = min(per_arm_obs.values())
    max_arm_obs = max(per_arm_obs.values())

    if fallback_used:
        routing_mode = "fallback"
    elif max_arm_obs < cfg.tier0_max_obs_exclusive:
        routing_mode = "deterministic_tier0"
    elif min_arm_obs < cfg.warmup_obs:
        routing_mode = "eps_greedy_tier1"
    else:
        routing_mode = "linucb_tier2"

    # ── Stage 3: Score Eligible Arms + Apply Fatigue AFTER Eligibility ─
    fatigue_penalties: dict[str, float] = {}
    recent_window = ctx.recent_arms[:4]
    for aid in eligible_arms:
        recent_same = sum(1 for r in recent_window if r == aid)
        fatigue_penalties[aid] = round(cfg.fatigue_penalty_weight * recent_same, 5)

    ucb_scores: dict[ArmId, float] = {}
    propensity = 1.0
    chosen_arm: ArmId
    reason: str

    if routing_mode in ("deterministic_tier0", "fallback"):
        priority = _mastery_band_priority(ctx.mastery)
        ranked = [aid for aid in priority if aid in eligible_arms]
        chosen_arm = ranked[0] if ranked else eligible_arms[0]
        for idx, aid in enumerate(ranked):
            base = float(len(ranked) - idx)
            ucb_scores[aid] = round(base - fatigue_penalties[aid], 5)
        propensity = 1.0
        reason = (
            "Fallback selected safe eligible arm."
            if fallback_used
            else f"Tier 0 (<{cfg.tier0_max_obs_exclusive} obs per arm) deterministic mastery-band routing."
        )

    elif routing_mode == "eps_greedy_tier1":
        # Conservative cohort/concept priors + active/diagnostic guard every 3 steps
        must_prefer_active = (
            len(ctx.recent_arms) >= 2
            and all(r in cfg.passive_arms for r in ctx.recent_arms[:2])
        )
        candidate_pool = eligible_arms
        if must_prefer_active:
            active_pool = [aid for aid in eligible_arms if aid not in cfg.passive_arms]
            if active_pool:
                candidate_pool = active_pool

        for aid in candidate_pool:
            st = state_map.get(aid)
            emp_mean = (st.reward_sum / st.obs_count) if (st and st.obs_count > 0) else 0.0
            warm_prior = st.warm_prior if st else 0.0
            ucb_scores[aid] = round(emp_mean + warm_prior - fatigue_penalties[aid], 5)

        chosen_arm, tied = _pick_with_tie_break(ucb_scores, ctx.recent_arms, cfg.tie_epsilon)
        # Exact logged propensity accounting for eps-greedy share + tie-break share
        eps = cfg.eps_greedy_tier1
        k = len(candidate_pool)
        t = len(tied)
        propensity = round((eps / k) + ((1.0 - eps) / t), 6)
        reason = (
            f"Tier 1 (per-arm obs {min_arm_obs}-{max_arm_obs} < {cfg.warmup_obs}): "
            "conservative prior + controlled exploration"
            + (" (active arm enforced after passive streak)." if must_prefer_active else ".")
        )

    else:
        # Tier 2: Every eligible arm has >= warmup_obs (20) observations -> full LinUCB
        for aid in eligible_arms:
            st = state_map.get(aid)
            a_mat = _normalize_matrix(st.a_matrix if st else None, CONTEXT_DIM)
            b_vec = _normalize_vector(st.b_vector if st else None, CONTEXT_DIM)
            warm_prior = st.warm_prior if st else 0.0

            a_inv = invert_matrix(a_mat)
            theta = _mat_vec(a_inv, b_vec)
            ax = _mat_vec(a_inv, context_x)
            variance = max(0.0, _dot(context_x, ax))
            exploitation = _dot(theta, context_x)
            exploration = cfg.alpha * math.sqrt(variance)
            score = exploitation + exploration + warm_prior - fatigue_penalties[aid]
            ucb_scores[aid] = round(score, 5)

        chosen_arm, tied = _pick_with_tie_break(ucb_scores, ctx.recent_arms, cfg.tie_epsilon)
        propensity = round(1.0 / len(tied), 6)
        reason = (
            f"Tier 2 LinUCB (alpha={cfg.alpha}, gamma={cfg.discount_gamma}): "
            f"all {len(eligible_arms)} eligible arms have >= {cfg.warmup_obs} obs."
        )

    return AiteSelectResponse(
        user_id=req.user_id,
        concept_id=req.concept_id,
        model_version=cfg.model_version,
        routing_mode=routing_mode,
        chosen_arm=chosen_arm,
        eligible_arms=eligible_arms,
        propensity=max(0.000001, min(1.0, propensity)),
        context_x=context_x,
        context_features=context_features,
        ucb_scores={k: v for k, v in ucb_scores.items()},
        fatigue_penalties=fatigue_penalties,
        eligibility_logs=eligibility_logs,
        tier_details={
            "per_arm_obs": per_arm_obs,
            "min_eligible_arm_obs": min_arm_obs,
            "max_eligible_arm_obs": max_arm_obs,
            "warmup_obs_per_arm": cfg.warmup_obs,
        },
        reason=reason,
    )


def update_linucb_state(req: AiteUpdateRequest) -> AiteUpdateResponse:
    """
    Ridge-preserving discounted LinUCB update:
      A_new = I + gamma * (A_old - I) + x x^T
      b_new = gamma * b_old + r * x
    Keeps A_new strictly positive-definite regardless of horizon.
    """
    d = CONTEXT_DIM
    if len(req.context_x) != d:
        raise ValueError(f"context_x must have length {d}, got {len(req.context_x)}.")

    x = [float(v) for v in req.context_x]
    gamma = req.config.discount_gamma
    r = float(req.reward)

    a_old = _normalize_matrix(req.a_matrix, d)
    b_old = _normalize_vector(req.b_vector, d)

    a_new: list[list[float]] = []
    for i in range(d):
        row: list[float] = []
        for j in range(d):
            base_i = 1.0 if i == j else 0.0
            decayed = base_i + gamma * (a_old[i][j] - base_i)
            row.append(round(decayed + x[i] * x[j], 8))
        a_new.append(row)

    b_new = [round(gamma * b_old[i] + r * x[i], 8) for i in range(d)]

    return AiteUpdateResponse(
        arm_id=req.arm_id,
        obs_count=req.obs_count + 1,
        reward_sum=round(req.reward_sum + r, 6),
        a_matrix=a_new,
        b_vector=b_new,
        discount_gamma=gamma,
        applied_reward=r,
    )
