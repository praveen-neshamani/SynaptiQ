from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.aite_models import AiteConfig, AiteContextInput, ArmId

ToolCategory = ArmId
CodeDebugMode = Literal["spot_errors", "fill_missing_code"]
Difficulty = Literal["easy", "medium", "hard"]


class ToolContract(BaseModel):
    category: ToolCategory
    purpose: str
    supported_concept_types: list[str]
    modes: list[str]
    input_contract: dict[str, str]
    output_contract: dict[str, str]
    eligibility_rules: list[str]
    assessment_evidence_capture: list[str]
    error_states: list[str]


class ToolCatalogResponse(BaseModel):
    categories: list[ToolCategory]
    code_debug_modes: list[CodeDebugMode]
    tools: list[ToolContract]


class ToolEligibilityRequest(BaseModel):
    concept_id: str = Field(min_length=1, max_length=128)
    config: AiteConfig = Field(default_factory=AiteConfig)
    context: AiteContextInput
    tools: list[ToolCategory] = Field(default_factory=list)


class ToolEligibilityEntry(BaseModel):
    category: ToolCategory
    is_eligible: bool
    eligible_for_selection: bool
    veto_reason: str | None = None
    selection_veto_reason: str | None = None


class ToolEligibilityResponse(BaseModel):
    concept_id: str
    entries: list[ToolEligibilityEntry]
    eligible_tools: list[ToolCategory]
    selectable_tools: list[ToolCategory]
    fallback_tools: list[ToolCategory]
    fallback_used: bool = False


class GroundingChunk(BaseModel):
    source_type: Literal["concept", "objective", "resource", "question"]
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=6000)
    resource_id: str | None = Field(default=None, max_length=128)
    tool_category: str | None = Field(default=None, max_length=64)


class TutorHistoryTurn(BaseModel):
    role: Literal["learner", "tutor"]
    content: str = Field(min_length=1, max_length=1500)


class TutorRequest(BaseModel):
    concept_id: str = Field(min_length=1, max_length=128)
    concept_title: str = Field(min_length=1, max_length=200)
    concept_description: str = Field(default="", max_length=2000)
    objectives: list[str] = Field(default_factory=list, max_length=10)
    context_chunks: list[GroundingChunk] = Field(default_factory=list, max_length=12)
    learner_message: str = Field(min_length=1, max_length=2000)
    history: list[TutorHistoryTurn] = Field(default_factory=list, max_length=10)
    mode: Literal["chat", "hint"] = "chat"


class TutorResponse(BaseModel):
    reply: str
    model_used: str
    fallback_level: Literal["primary", "secondary"]
    used_fallback: bool
    prompt_version: str = "tutor-v1"


class FeynmanEvaluateRequest(BaseModel):
    concept_id: str = Field(min_length=1, max_length=128)
    concept_title: str = Field(min_length=1, max_length=200)
    concept_description: str = Field(default="", max_length=2000)
    objectives: list[str] = Field(default_factory=list, max_length=10)
    context_chunks: list[GroundingChunk] = Field(default_factory=list, max_length=12)
    explanation: str = Field(min_length=1, max_length=4000)


class FeynmanEvaluationPayload(BaseModel):
    verdict: Literal["strong", "developing", "needs_review"]
    clarity_score: float = Field(ge=0.0, le=1.0)
    accuracy_score: float = Field(ge=0.0, le=1.0)
    missing_concepts: list[str] = Field(default_factory=list, max_length=8)
    misconceptions: list[str] = Field(default_factory=list, max_length=8)
    follow_up_question: str = Field(min_length=1, max_length=500)
    feedback: str = Field(min_length=1, max_length=2000)

    @model_validator(mode="after")
    def validate_verdict_consistency(self) -> "FeynmanEvaluationPayload":
        if self.verdict == "strong" and (
            self.accuracy_score < 0.70 or self.clarity_score < 0.60
        ):
            raise ValueError("strong verdict requires accuracy >= 0.70 and clarity >= 0.60.")
        if self.verdict == "needs_review" and (
            self.accuracy_score >= 0.80 and self.clarity_score >= 0.70
        ):
            raise ValueError("needs_review verdict conflicts with high scores.")
        return self


class FeynmanEvaluationResponse(FeynmanEvaluationPayload):
    model_used: str
    fallback_level: Literal["primary", "secondary"]
    prompt_version: str = "feynman-v1"


class GenerateAssessmentRequest(BaseModel):
    concept_id: str = Field(min_length=1, max_length=128)
    concept_title: str = Field(min_length=1, max_length=200)
    concept_description: str = Field(default="", max_length=2000)
    objectives: list[str] = Field(default_factory=list, max_length=10)
    context_chunks: list[GroundingChunk] = Field(default_factory=list, max_length=12)
    count: int = Field(default=3, ge=1, le=5)
    difficulty: Difficulty = "medium"


class GeneratedQuestion(BaseModel):
    prompt: str = Field(min_length=10, max_length=1000)
    options: list[str] = Field(min_length=4, max_length=4)
    correct_index: int = Field(ge=0, le=3)
    difficulty: Difficulty
    explanation: str = Field(min_length=5, max_length=1000)

    @model_validator(mode="after")
    def validate_options(self) -> "GeneratedQuestion":
        cleaned = [opt.strip() for opt in self.options]
        if any(not opt for opt in cleaned):
            raise ValueError("Generated options must be non-empty.")
        if len({opt.casefold() for opt in cleaned}) != 4:
            raise ValueError("Generated options must be unique.")
        self.prompt = self.prompt.strip()
        self.explanation = self.explanation.strip()
        self.options = cleaned
        return self


class GeneratedAssessmentResponse(BaseModel):
    concept_id: str
    difficulty: Difficulty
    questions: list[GeneratedQuestion]
    model_used: str
    fallback_level: Literal["primary", "secondary"]
    review_required: bool = True
    question_status: Literal["draft"] = "draft"
    prompt_version: str = "assessment-gen-v1"
