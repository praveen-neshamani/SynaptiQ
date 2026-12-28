from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.diagnostics_models import DiagnosticOutcome

ActivityType = Literal[
    "video",
    "assessment",
    "intervention",
    "prerequisite_remediation",
    "confirmation",
    "revision",
]

PlaylistStatus = Literal[
    "active",
    "awaiting_confirmation",
    "completed",
    "escalated",
    "paused",
]

MasteryBand = Literal["below_40", "band_40_69", "band_70_84", "band_85_plus"]
RevisionIntervalDay = Literal[1, 3, 5, 7, 14]

REVISION_INTERVALS: tuple[RevisionIntervalDay, ...] = (1, 3, 5, 7, 14)


class PlaylistNextRequest(BaseModel):
    user_id: str
    course_id: str
    target_concept_id: str
    current_concept_id: str
    mastery_prob: float = Field(default=0.20, ge=0.0, le=1.0)
    mastery_status: str = "unseen"
    rounds_used: int = Field(default=0, ge=0)
    max_rounds: int = Field(default=3, ge=1)
    diagnosis_result: DiagnosticOutcome | None = None
    confirmed_gap_concept_ids: list[str] = Field(default_factory=list)
    just_completed_type: ActivityType | None = None


class PlaylistNextResponse(BaseModel):
    user_id: str
    target_concept_id: str
    next_concept_id: str
    next_activity_type: ActivityType | None
    next_playlist_status: PlaylistStatus
    mastery_band: MasteryBand
    increment_round: bool
    schedule_revision_day: RevisionIntervalDay | None = None
    notification_kind: Literal["confirmation_ready", "escalation", "revision_due"] | None = None
    reason: str
