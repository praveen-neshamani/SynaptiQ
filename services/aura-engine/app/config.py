from __future__ import annotations

import os
from dataclasses import dataclass


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return int(raw)
    except ValueError:
        return default


@dataclass(frozen=True)
class EngineSettings:
    service_secret: str
    environment: str
    model_version: str = "bayes-v1-proposed"
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    tutor_primary_model: str = "nvidia/nemotron-3.5-lightning:free"
    tutor_secondary_model: str = "nvidia/nemotron-3-ultra-550b-a55b:free"
    eval_primary_model: str = "nvidia/nemotron-3-ultra-550b-a55b:free"
    eval_secondary_model: str = "google/gemma-4-31b-it:free"
    generation_primary_model: str = "nvidia/nemotron-3-ultra-550b-a55b:free"
    generation_secondary_model: str = "google/gemma-4-31b-it:free"
    llm_timeout_seconds: float = 20.0
    llm_max_attempts_per_model: int = 2
    llm_max_context_chars: int = 12000
    llm_max_learner_chars: int = 4000
    llm_max_tutor_tokens: int = 600
    llm_max_eval_tokens: int = 700
    llm_max_generation_tokens: int = 1800


def get_settings() -> EngineSettings:
    return EngineSettings(
        service_secret=os.getenv("AURA_ENGINE_SECRET", "").strip(),
        environment=os.getenv("AURA_ENV", "development").strip().lower(),
        model_version=os.getenv("AURA_MASTERY_MODEL_VERSION", "bayes-v1-proposed").strip(),
        openrouter_api_key=os.getenv("OPENROUTER_API_KEY", "").strip(),
        openrouter_base_url=(
            os.getenv("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1").strip()
            or "https://openrouter.ai/api/v1"
        ).rstrip("/"),
        tutor_primary_model=os.getenv(
            "AURA_TUTOR_PRIMARY_MODEL", "nvidia/nemotron-3.5-lightning:free"
        ).strip(),
        tutor_secondary_model=os.getenv(
            "AURA_TUTOR_SECONDARY_MODEL", "nvidia/nemotron-3-ultra-550b-a55b:free"
        ).strip(),
        eval_primary_model=os.getenv(
            "AURA_EVAL_PRIMARY_MODEL", "nvidia/nemotron-3-ultra-550b-a55b:free"
        ).strip(),
        eval_secondary_model=os.getenv(
            "AURA_EVAL_SECONDARY_MODEL", "google/gemma-4-31b-it:free"
        ).strip(),
        generation_primary_model=os.getenv(
            "AURA_GENERATION_PRIMARY_MODEL", "nvidia/nemotron-3-ultra-550b-a55b:free"
        ).strip(),
        generation_secondary_model=os.getenv(
            "AURA_GENERATION_SECONDARY_MODEL", "google/gemma-4-31b-it:free"
        ).strip(),
        llm_timeout_seconds=_env_float("AURA_LLM_TIMEOUT_SECONDS", 20.0),
        llm_max_attempts_per_model=max(1, _env_int("AURA_LLM_MAX_ATTEMPTS_PER_MODEL", 2)),
        llm_max_context_chars=max(500, _env_int("AURA_LLM_MAX_CONTEXT_CHARS", 12000)),
        llm_max_learner_chars=max(100, _env_int("AURA_LLM_MAX_LEARNER_CHARS", 4000)),
        llm_max_tutor_tokens=max(64, _env_int("AURA_LLM_MAX_TUTOR_TOKENS", 600)),
        llm_max_eval_tokens=max(64, _env_int("AURA_LLM_MAX_EVAL_TOKENS", 700)),
        llm_max_generation_tokens=max(128, _env_int("AURA_LLM_MAX_GENERATION_TOKENS", 1800)),
    )
