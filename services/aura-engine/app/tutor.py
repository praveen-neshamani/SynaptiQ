from __future__ import annotations

import json
from typing import AsyncIterator

from app import llm
from app.config import get_settings
from app.prompts import TUTOR_PROMPT_VERSION, build_tutor_messages
from app.tools_models import TutorRequest, TutorResponse


def _validate_tutor_reply(raw: str) -> str:
    cleaned = raw.strip()
    if not cleaned:
        raise llm.LlmOutputError("Tutor reply was empty.")
    if len(cleaned) > 8000:
        raise llm.LlmOutputError("Tutor reply exceeded maximum length.")
    return cleaned


async def generate_tutor_reply(req: TutorRequest) -> TutorResponse:
    settings = get_settings()
    messages = build_tutor_messages(req, settings)
    completion = await llm.complete_validated(
        messages=messages,
        primary_model=settings.tutor_primary_model,
        secondary_model=settings.tutor_secondary_model,
        max_tokens=settings.llm_max_tutor_tokens,
        temperature=0.25,
        validator=_validate_tutor_reply,
    )
    return TutorResponse(
        reply=completion.value,
        model_used=completion.model_used,
        fallback_level=completion.fallback_level,
        used_fallback=completion.fallback_level != "primary",
        prompt_version=TUTOR_PROMPT_VERSION,
    )


def _sse(event: str, data: object) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def stream_tutor_events(req: TutorRequest) -> AsyncIterator[str]:
    settings = get_settings()
    if not settings.openrouter_api_key:
        yield _sse("error", {"error": "AI tutor is temporarily unavailable."})
        return

    messages = build_tutor_messages(req, settings)
    chain = llm.model_chain(
        settings, settings.tutor_primary_model, settings.tutor_secondary_model
    )
    for level, model in chain:
        for attempt in range(settings.llm_max_attempts_per_model):
            emitted: list[str] = []
            try:
                async for delta in llm.stream_chat(
                    model=model,
                    messages=messages,
                    max_tokens=settings.llm_max_tutor_tokens,
                    temperature=0.25,
                    settings=settings,
                ):
                    emitted.append(delta)
                    yield _sse("delta", {"delta": delta})
                if not emitted:
                    raise llm.LlmRequestError("Tutor stream returned no content.")
                reply = "".join(emitted)
                done = TutorResponse(
                    reply=reply,
                    model_used=model,
                    fallback_level=level,
                    used_fallback=level != "primary",
                    prompt_version=TUTOR_PROMPT_VERSION,
                )
                yield _sse("done", done.model_dump())
                return
            except Exception:
                if emitted:
                    yield _sse(
                        "error",
                        {
                            "error": "Tutor stream was interrupted. Please retry.",
                            "fallback_level": level,
                        },
                    )
                    return
                if attempt + 1 < settings.llm_max_attempts_per_model:
                    continue

    yield _sse("error", {"error": "AI tutor is temporarily unavailable."})
