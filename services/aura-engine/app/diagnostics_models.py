from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field

DiagnosticOutcome = Literal[
    "prerequisite_gap",
    "target_concept_difficulty",
    "inconclusive",
]
PrereqDiagnosisStatus = Literal[
    "confirmed_gap",
    "mastered",
    "inconclusive",
    "needs_probe",
]


class DiagnosticConfig(BaseModel):
    target_mastery_threshold: float = Field(default=0.70, ge=0.0, le=1.0)
    prerequisite_mastery_threshold: float = Field(default=0.60, ge=0.0, le=1.0)
    min_prerequisite_probe_responses: int = Field(default=2, ge=1)
    min_failed_prerequisite_probes: int = Field(default=2, ge=1)
    require_independent_probes: bool = True
    reject_conflicting_evidence: bool = True
    allow_mastery_only_gap_confirmation: bool = False
    stale_mastery_days: float = Field(default=14.0, gt=0.0)


class ProbeEvidenceItem(BaseModel):
    question_id: str
    concept_id: str
    status: Literal["answered", "skipped"] = "answered"
    is_correct: bool | None = None
    independence_group: str | None = None
    answered_at: datetime | None = None


class PrerequisiteStateInput(BaseModel):
    concept_id: str
    title: str | None = None
    mastery_prob: float | None = Field(default=None, ge=0.0, le=1.0)
    evidence_count: int = Field(default=0, ge=0)
    last_evidence_at: datetime | None = None
    weight: float = Field(default=1.0, ge=0.0, le=1.0)
    probes: list[ProbeEvidenceItem] = Field(default_factory=list)


class DiagnosticEvaluateRequest(BaseModel):
    user_id: str
    target_concept_id: str
    target_mastery_prob: float | None = Field(default=None, ge=0.0, le=1.0)
    target_evidence_count: int = Field(default=0, ge=0)
    target_last_evidence_at: datetime | None = None
    target_probes: list[ProbeEvidenceItem] = Field(default_factory=list)
    prerequisites: list[PrerequisiteStateInput] = Field(default_factory=list)
    now: datetime | None = None
    config: DiagnosticConfig = Field(default_factory=DiagnosticConfig)


class PrerequisiteDiagnosisResult(BaseModel):
    concept_id: str
    title: str | None = None
    status: PrereqDiagnosisStatus
    mastery_prob: float | None
    evidence_count: int
    mastery_confidence: float
    is_stale: bool
    raw_probe_count: int
    independent_probe_count: int
    passed_independent_probes: int
    failed_independent_probes: int
    skipped_probes: int
    conflicting_evidence: bool
    needs_fresh_probe: bool
    reason: str


class DiagnosticEvaluateResponse(BaseModel):
    user_id: str
    target_concept_id: str
    outcome: DiagnosticOutcome
    target_mastery_prob: float | None
    target_mastery_confidence: float
    target_is_weak: bool
    confirmed_gap_concept_ids: list[str]
    recommended_probe_concept_ids: list[str]
    prerequisite_diagnoses: list[PrerequisiteDiagnosisResult]
    reason: str
