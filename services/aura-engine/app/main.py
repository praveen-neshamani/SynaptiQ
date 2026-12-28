from __future__ import annotations

import hmac
import uuid

from fastapi import Depends, FastAPI, Header, HTTPException, Request, status

from app.aite import select_intervention, update_linucb_state
from app.aite_models import (
    AiteSelectRequest,
    AiteSelectResponse,
    AiteUpdateRequest,
    AiteUpdateResponse,
)
from app.config import get_settings
from app.diagnostics import evaluate_diagnostics
from app.diagnostics_models import DiagnosticEvaluateRequest, DiagnosticEvaluateResponse
from app.mastery import estimate_mastery
from app.models import (
    HealthResponse,
    MasteryEstimateRequest,
    MasteryEstimateResponse,
    ReadyResponse,
)
from app.playlist import compute_next_playlist_step
from app.playlist_models import PlaylistNextRequest, PlaylistNextResponse

app = FastAPI(
    title="Project AURA Engine",
    version="0.1.0",
    description=(
        "Stateless adaptive computation service (Bayesian Mastery Estimator; "
        "ready for Phase 8 Diagnostics & Phase 9 AITE LinUCB). "
        "PostgreSQL remains the sole source of truth via Next.js BFF."
    ),
)


@app.middleware("http")
async def correlation_id_middleware(request: Request, call_next):
    corr_id = request.headers.get("x-correlation-id") or str(uuid.uuid4())
    response = await call_next(request)
    response.headers["X-Correlation-ID"] = corr_id
    return response


def verify_service_auth(authorization: str | None = Header(default=None)) -> None:
    settings = get_settings()
    if not settings.service_secret:
        if settings.environment == "production":
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="AURA_ENGINE_SECRET is not configured in production.",
            )
        return

    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Bearer service token.",
        )
    token = authorization.removeprefix("Bearer ").strip()
    if not hmac.compare_digest(token, settings.service_secret):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid service token.",
        )


@app.get("/health", response_model=HealthResponse, tags=["ops"])
async def health() -> HealthResponse:
    return HealthResponse()


@app.get("/ready", response_model=ReadyResponse, tags=["ops"])
async def ready() -> ReadyResponse:
    settings = get_settings()
    return ReadyResponse(
        model_version=settings.model_version,
        auth_configured=bool(settings.service_secret),
    )


@app.post(
    "/internal/v1/mastery/estimate",
    response_model=MasteryEstimateResponse,
    dependencies=[Depends(verify_service_auth)],
    tags=["mastery"],
)
async def mastery_estimate(payload: MasteryEstimateRequest) -> MasteryEstimateResponse:
    return estimate_mastery(payload)


@app.post(
    "/internal/v1/diagnostics/evaluate",
    response_model=DiagnosticEvaluateResponse,
    dependencies=[Depends(verify_service_auth)],
    tags=["diagnostics"],
)
async def diagnostics_evaluate(payload: DiagnosticEvaluateRequest) -> DiagnosticEvaluateResponse:
    return evaluate_diagnostics(payload)


@app.post(
    "/internal/v1/aite/select",
    response_model=AiteSelectResponse,
    dependencies=[Depends(verify_service_auth)],
    tags=["aite"],
)
async def aite_select(payload: AiteSelectRequest) -> AiteSelectResponse:
    try:
        return select_intervention(payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@app.post(
    "/internal/v1/aite/update",
    response_model=AiteUpdateResponse,
    dependencies=[Depends(verify_service_auth)],
    tags=["aite"],
)
async def aite_update(payload: AiteUpdateRequest) -> AiteUpdateResponse:
    try:
        return update_linucb_state(payload)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@app.post(
    "/internal/v1/playlist/next",
    response_model=PlaylistNextResponse,
    dependencies=[Depends(verify_service_auth)],
    tags=["playlist"],
)
async def playlist_next(payload: PlaylistNextRequest) -> PlaylistNextResponse:
    return compute_next_playlist_step(payload)
