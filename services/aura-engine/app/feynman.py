from __future__ import annotations

from app import llm
from app.config import get_settings
from app.prompts import FEYNMAN_PROMPT_VERSION, build_feynman_messages
from app.tools_models import (
    FeynmanEvaluateRequest,
    FeynmanEvaluationPayload,
    FeynmanEvaluationResponse,
)


def _validate_feynman_output(raw: str) -> FeynmanEvaluationPayload:
    parsed = llm.parse_json_object(raw)
    if not isinstance(parsed, dict):
        raise llm.LlmOutputError("Feynman evaluation must be a JSON object.")
    try:
        return FeynmanEvaluationPayload.model_validate(parsed)
    except ValueError as exc:
        raise llm.LlmOutputError(f"Feynman evaluation failed validation: {exc}") from exc


async def evaluate_feynman(req: FeynmanEvaluateRequest) -> FeynmanEvaluationResponse:
    settings = get_settings()
    messages = build_feynman_messages(req, settings)
    completion = await llm.complete_validated(
        messages=messages,
        primary_model=settings.eval_primary_model,
        secondary_model=settings.eval_secondary_model,
        max_tokens=settings.llm_max_eval_tokens,
        temperature=0.1,
        validator=_validate_feynman_output,
    )
    return FeynmanEvaluationResponse(
        **completion.value.model_dump(),
        model_used=completion.model_used,
        fallback_level=completion.fallback_level,
        prompt_version=FEYNMAN_PROMPT_VERSION,
    )
