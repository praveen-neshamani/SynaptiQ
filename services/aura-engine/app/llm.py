from __future__ import annotations

import asyncio
import json
from dataclasses import dataclass
from typing import AsyncIterator, Callable, Literal, TypeVar

import httpx

from app.config import EngineSettings, get_settings

FallbackLevel = Literal["primary", "secondary"]
T = TypeVar("T")


class LlmUnavailableError(RuntimeError):
    """Both approved models failed or no provider key is configured."""


class LlmOutputError(RuntimeError):
    """Model output was malformed or failed schema/context validation."""


class LlmRequestError(RuntimeError):
    """Single provider request failed (network, HTTP, or empty payload)."""


@dataclass(frozen=True)
class ValidatedCompletion:
    value: T
    model_used: str
    fallback_level: FallbackLevel


def _headers(settings: EngineSettings) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {settings.openrouter_api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://synaptiq.local",
        "X-Title": "Project AURA",
    }


def _extract_content(content: object) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, dict) and isinstance(item.get("text"), str):
                parts.append(item["text"])
        return "".join(parts)
    return ""


async def post_chat(
    *,
    model: str,
    messages: list[dict[str, str]],
    max_tokens: int,
    temperature: float,
    settings: EngineSettings,
) -> str:
    url = f"{settings.openrouter_base_url}/chat/completions"
    payload = {
        "model": model,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
        "stream": False,
    }
    try:
        async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
            response = await client.post(url, headers=_headers(settings), json=payload)
    except httpx.HTTPError as exc:
        raise LlmRequestError(f"OpenRouter request failed for {model}.") from exc

    if response.status_code >= 400:
        # Do not log provider body (may echo learner content) or credentials.
        raise LlmRequestError(
            f"OpenRouter returned HTTP {response.status_code} for {model}."
        )
    try:
        body = response.json()
        choice = body["choices"][0]
        content = _extract_content(choice["message"]["content"])
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise LlmRequestError(f"OpenRouter returned malformed payload for {model}.") from exc
    if not content.strip():
        raise LlmRequestError(f"OpenRouter returned empty content for {model}.")
    return content


async def stream_chat(
    *,
    model: str,
    messages: list[dict[str, str]],
    max_tokens: int,
    temperature: float,
    settings: EngineSettings,
) -> AsyncIterator[str]:
    url = f"{settings.openrouter_base_url}/chat/completions"
    payload = {
        "model": model,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
        "stream": True,
    }
    try:
        async with httpx.AsyncClient(timeout=settings.llm_timeout_seconds) as client:
            async with client.stream(
                "POST", url, headers=_headers(settings), json=payload
            ) as response:
                if response.status_code >= 400:
                    await response.aread()
                    raise LlmRequestError(
                        f"OpenRouter stream returned HTTP {response.status_code} for {model}."
                    )
                async for line in response.aiter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if raw == "[DONE]":
                        return
                    try:
                        event = json.loads(raw)
                        delta = event["choices"][0]["delta"].get("content")
                    except (ValueError, KeyError, IndexError, TypeError, AttributeError):
                        continue
                    if isinstance(delta, str) and delta:
                        yield delta
    except LlmRequestError:
        raise
    except httpx.HTTPError as exc:
        raise LlmRequestError(f"OpenRouter stream failed for {model}.") from exc


def model_chain(settings: EngineSettings, primary: str, secondary: str) -> list[tuple[FallbackLevel, str]]:
    chain: list[tuple[FallbackLevel, str]] = []
    for level, model in (("primary", primary), ("secondary", secondary)):
        cleaned = model.strip()
        if cleaned and all(existing != cleaned for _, existing in chain):
            chain.append((level, cleaned))
        elif cleaned and not chain:
            chain.append((level, cleaned))
    return chain


async def complete_validated(
    *,
    messages: list[dict[str, str]],
    primary_model: str,
    secondary_model: str,
    max_tokens: int,
    temperature: float,
    validator: Callable[[str], T],
) -> ValidatedCompletion[T]:
    settings = get_settings()
    if not settings.openrouter_api_key:
        raise LlmUnavailableError("OpenRouter API key is not configured.")

    chain = model_chain(settings, primary_model, secondary_model)
    if not chain:
        raise LlmUnavailableError("No approved model configured.")

    last_error: Exception | None = None
    for level, model in chain:
        for attempt in range(settings.llm_max_attempts_per_model):
            try:
                raw = await post_chat(
                    model=model,
                    messages=messages,
                    max_tokens=max_tokens,
                    temperature=temperature,
                    settings=settings,
                )
                value = validator(raw)
                return ValidatedCompletion(
                    value=value,
                    model_used=model,
                    fallback_level=level,
                )
            except (LlmRequestError, LlmOutputError, ValueError) as exc:
                last_error = exc
                if attempt + 1 < settings.llm_max_attempts_per_model:
                    await asyncio.sleep(0.1)
                    continue
    raise LlmUnavailableError(
        f"Approved AI models unavailable or returned invalid output: {last_error}"
    )


def parse_json_object(raw: str) -> object:
    text = raw.strip()
    if text.startswith("```"):
        lines = [line for line in text.splitlines() if not line.strip().startswith("```")]
        text = "\n".join(lines).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end <= start:
        raise LlmOutputError("Model output did not contain a JSON object.")
    candidate = text[start : end + 1]
    try:
        return json.loads(candidate)
    except ValueError as exc:
        raise LlmOutputError("Model output was not valid JSON.") from exc
