from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

ArmId = Literal[
    "simulator",
    "flashcards",
    "ai_tutor",
    "game",
    "tracer",
    "solved_example",
    "code_debug_complete",
    "podcast",
    "text_learning",
    "feynman",
]

RoutingMode = Literal[
    "deterministic_tier0",
    "eps_greedy_tier1",
    "linucb_tier2",
    "fallback",
    "mastery_band_override",
]

CONTEXT_DIM = 10


class AiteConfig(BaseModel):
    model_version: str = "aite-linucb-v1"
    alpha: float = Field(default=0.50, ge=0.0, le=5.0)
    warmup_obs: int = Field(default=20, ge=1)
    tier0_max_obs_exclusive: int = Field(default=3, ge=1)
    discount_gamma: float = Field(default=0.99, gt=0.0, le=1.0)
    cooldown_turns: int = Field(default=2, ge=0)
    max_consecutive_passive: int = Field(default=2, ge=1)
    tie_epsilon: float = Field(default=0.005, ge=0.0, le=0.5)
    fatigue_penalty_weight: float = Field(default=0.05, ge=0.0, le=1.0)
    eps_greedy_tier1: float = Field(default=0.20, ge=0.0, le=1.0)
    passive_arms: list[ArmId] = Field(
        default_factory=lambda: ["podcast", "text_learning", "solved_example"]
    )
    fallback_arms: list[ArmId] = Field(
        default_factory=lambda: ["ai_tutor", "text_learning"]
    )


class ArmDefinition(BaseModel):
    arm_id: ArmId
    is_passive: bool = False
    min_mastery: float = Field(default=0.0, ge=0.0, le=1.0)
    max_mastery: float | None = Field(default=None, ge=0.0, le=1.0)
    requires_code: bool = False
    requires_audio: bool = False
    requires_mic: bool = False


class ArmBanditState(BaseModel):
    arm_id: ArmId
    obs_count: int = Field(default=0, ge=0)
    reward_sum: float = 0.0
    a_matrix: list[list[float]] | None = None
    b_vector: list[float] | None = None
    warm_prior: float = 0.0


class AiteContextInput(BaseModel):
    mastery: float = Field(default=0.20, ge=0.0, le=1.0)
    calibration_gap: float = Field(default=0.0, ge=-1.0, le=1.0)
    error_streak: int = Field(default=0, ge=0)
    hint_ratio: float = Field(default=0.0, ge=0.0, le=1.0)
    norm_response_time: float = Field(default=0.5, ge=0.0, le=1.0)
    concept_is_code: bool = False
    concept_is_abstract: bool = False
    session_turns: int = Field(default=1, ge=1)
    audio_capability: bool = True
    mic_capability: bool = False
    # Runtime safety signals for Stage 1 hard eligibility
    has_seen_concept: bool = True
    has_visual_model: bool = True
    has_flashcards: bool = True
    has_quest_content: bool = True
    has_worked_trace: bool = True
    has_code_artifact: bool = True
    has_debug_code_artifact: bool = True
    has_safe_execution: bool = True
    has_audio_asset: bool = False
    has_text_asset: bool = True
    has_text_questions: bool = True
    ai_tutor_available: bool = True
    nlp_ready: bool = True
    bandwidth_ok: bool = True
    active_coding: bool = False
    high_frustration: bool = False
    strict_exam_mode: bool = False
    reading_fatigue: bool = False
    repeated_bounce: bool = False
    low_confidence_dip: bool = False
    mandatory_retry_arm: ArmId | None = None
    # Recent arm history ordered most-recent FIRST
    recent_arms: list[ArmId] = Field(default_factory=list)


class EligibilityEntry(BaseModel):
    arm_id: ArmId
    is_eligible: bool
    veto_reason: str | None = None


class AiteSelectRequest(BaseModel):
    user_id: str
    concept_id: str
    config: AiteConfig = Field(default_factory=AiteConfig)
    context: AiteContextInput
    arms: list[ArmDefinition]
    arm_states: list[ArmBanditState] = Field(default_factory=list)


class AiteSelectResponse(BaseModel):
    user_id: str
    concept_id: str
    model_version: str
    routing_mode: RoutingMode
    chosen_arm: ArmId
    eligible_arms: list[ArmId]
    propensity: float = Field(gt=0.0, le=1.0)
    context_x: list[float]
    context_features: dict[str, float]
    ucb_scores: dict[str, float]
    fatigue_penalties: dict[str, float]
    eligibility_logs: list[EligibilityEntry]
    tier_details: dict[str, object]
    reason: str


class AiteUpdateRequest(BaseModel):
    config: AiteConfig = Field(default_factory=AiteConfig)
    arm_id: ArmId
    context_x: list[float]
    reward: float = Field(ge=-2.0, le=2.0)
    outcome_type: Literal["immediate", "delayed", "abandoned", "rapid_skip"] = "immediate"
    obs_count: int = Field(default=0, ge=0)
    reward_sum: float = 0.0
    a_matrix: list[list[float]] | None = None
    b_vector: list[float] | None = None


class AiteUpdateResponse(BaseModel):
    arm_id: ArmId
    obs_count: int
    reward_sum: float
    a_matrix: list[list[float]]
    b_vector: list[float]
    discount_gamma: float
    applied_reward: float
