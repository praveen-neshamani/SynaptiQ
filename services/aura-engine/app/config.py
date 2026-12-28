from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class EngineSettings:
    service_secret: str
    environment: str
    model_version: str = "bayes-v1-proposed"


def get_settings() -> EngineSettings:
    return EngineSettings(
        service_secret=os.getenv("AURA_ENGINE_SECRET", "").strip(),
        environment=os.getenv("AURA_ENV", "development").strip().lower(),
        model_version=os.getenv("AURA_MASTERY_MODEL_VERSION", "bayes-v1-proposed").strip(),
    )
