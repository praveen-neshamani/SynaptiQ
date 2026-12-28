from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Difficulty = Literal["easy", "medium", "hard"]
ResponseStatus = Literal["answered", "skipped"]
MasteryStatus = Literal[
    "unseen",
    "learning",
    "eligible_for_confirmation",
    "confirmed",
    "needs_revision",
]
EvidenceDirection = Literal["positive", "negative", "neutral"]
CalibrationFlag = Literal["aligned", "overconfident", "underconfident", "not_collected"]


class MasteryModelParams(BaseModel):
    prior_default: float = Field(default=0.20, ge=0.01, le=0.99)
    p_correct_given_known: float = Field(default=0.85, gt=0.5, le=0.99)
    p_correct_given_unknown: float = Field(default=0.20, ge=0.01, lt=0.5)
    weight_easy_correct: float = Field(default=0.5, ge=0.0, le=3.0)
    weight_easy_incorrect: float = Field(default=1.0, ge=0.0, le=3.0)
    weight_medium_correct: float = Field(default=1.0, ge=0.0, le=3.0)
    weight_medium_incorrect: float = Field(default=0.7, ge=0.0, le=3.0)
    weight_hard_correct: float = Field(default=1.5, ge=0.0, le=3.0)
    weight_hard_incorrect: float = Field(default=0.4, ge=0.0, le=3.0)
    hint_decay_lambda_h: float = Field(default=0.35, ge=0.0, le=2.0)
    reveal_hint_multiplier: float = Field(default=2.0, ge=1.0, le=5.0)
    forgetting_p_inf: float = Field(default=0.20, ge=0.01, le=0.5)
    forgetting_default_lambda: float = Field(default=0.03, ge=0.0, le=1.0)
    mastery_eligible_threshold: float = Field(default=0.85, ge=0.5, le=0.99)


class MasteryEstimateRequest(BaseModel):
    user_id: str
    concept_id: str
    prior_prob: float = Field(default=0.20, ge=0.0, le=1.0)
    prior_evidence_count: int = Field(default=0, ge=0)
    current_status: MasteryStatus = "unseen"
    last_evidence_at: datetime | None = None
    now: datetime | None = None

    response_status: ResponseStatus = "answered"
    is_correct: bool | None = None
    difficulty: Difficulty = "medium"
    hints_nudge_count: int = Field(default=0, ge=0)
    hints_reveal_count: int = Field(default=0, ge=0)
    response_time_ms: int | None = Field(default=None, ge=0)
    expected_time_sec: int = Field(default=60, gt=0)
    confidence_pre: float | None = Field(default=None, ge=0.0, le=1.0)
    decay_lambda: float | None = Field(default=None, ge=0.0, le=1.0)

    is_confirmation_pass: bool = False
    retained_on_revision: bool = False
    model_version: str = "bayes-v1-proposed"
    params: MasteryModelParams = Field(default_factory=MasteryModelParams)


class MasteryEstimateResponse(BaseModel):
    user_id: str
    concept_id: str
    prior_prob: float
    decayed_prior_prob: float
    posterior_prob: float
    status: MasteryStatus
    evidence_weight: float
    hint_factor: float
    rapid_guess_flagged: bool
    direction: EvidenceDirection
    calibration_flag: CalibrationFlag
    eligible_for_confirmation: bool
    elapsed_days: float
    model_version: str
    rationale: str


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: str = "aura-engine"
    version: str = "0.1.0"


class ReadyResponse(BaseModel):
    status: Literal["ready"] = "ready"
    stateless: bool = True
    model_version: str
    auth_configured: bool
