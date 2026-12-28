from __future__ import annotations

from app import llm
from app.config import get_settings
from app.prompts import (
    ASSESSMENT_GEN_PROMPT_VERSION,
    build_assessment_generation_messages,
)
from app.tools_models import (
    GenerateAssessmentRequest,
    GeneratedAssessmentResponse,
    GeneratedQuestion,
)


def _validate_generated(
    req: GenerateAssessmentRequest,
) -> list[GeneratedQuestion]:
    def coerce(raw: str) -> list[GeneratedQuestion]:
        parsed = llm.parse_json_object(raw)
        if not isinstance(parsed, dict) or not isinstance(parsed.get("questions"), list):
            raise llm.LlmOutputError("Generated assessment must be a JSON object with questions.")
        raw_questions = parsed["questions"]
        if len(raw_questions) != req.count:
            raise llm.LlmOutputError(
                f"Expected exactly {req.count} generated questions, got {len(raw_questions)}."
            )
        questions: list[GeneratedQuestion] = []
        for item in raw_questions:
            if not isinstance(item, dict):
                raise llm.LlmOutputError("Each generated question must be an object.")
            try:
                question = GeneratedQuestion.model_validate(item)
            except ValueError as exc:
                raise llm.LlmOutputError(f"Generated question failed validation: {exc}") from exc
            if question.difficulty != req.difficulty:
                raise llm.LlmOutputError(
                    f"Generated question difficulty {question.difficulty} does not match requested {req.difficulty}."
                )
            questions.append(question)
        if len({q.prompt.casefold() for q in questions}) != len(questions):
            raise llm.LlmOutputError("Generated questions must be unique.")
        return questions

    return coerce


async def generate_draft_assessment(
    req: GenerateAssessmentRequest,
) -> GeneratedAssessmentResponse:
    settings = get_settings()
    messages = build_assessment_generation_messages(req, settings)
    completion = await llm.complete_validated(
        messages=messages,
        primary_model=settings.generation_primary_model,
        secondary_model=settings.generation_secondary_model,
        max_tokens=settings.llm_max_generation_tokens,
        temperature=0.4,
        validator=_validate_generated(req),
    )
    return GeneratedAssessmentResponse(
        concept_id=req.concept_id,
        difficulty=req.difficulty,
        questions=completion.value,
        model_used=completion.model_used,
        fallback_level=completion.fallback_level,
        review_required=True,
        question_status="draft",
        prompt_version=ASSESSMENT_GEN_PROMPT_VERSION,
    )
