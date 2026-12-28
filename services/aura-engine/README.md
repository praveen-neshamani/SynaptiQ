# Project AURA Engine (`services/aura-engine`)

Stateless FastAPI adaptive computation service aligned with `projectdetails (1).md` §§2.3, 7, 15.3, and 19.4.
PostgreSQL (`aura` schema) remains the sole source of truth via the Next.js BFF.

## Local Setup (Using `uv`)
```powershell
cd services/aura-engine
uv venv .venv
.venv\Scripts\activate
uv pip install -r requirements.txt
pytest
uvicorn app.main:app --reload --port 8000
```

## Endpoints
- `GET /health` — liveness check (`X-Correlation-ID` echoed)
- `GET /ready` — readiness check (stateless flag + active model version)
- `POST /internal/v1/mastery/estimate` — interpretable Bayesian mastery update (Bearer `AURA_ENGINE_SECRET`)
- `GET /docs` — OpenAPI interactive docs

## Environment Variables
- `AURA_ENGINE_SECRET` — shared server-to-server Bearer token (required in production)
- `AURA_ENV` — `development` | `production`
- `AURA_MASTERY_MODEL_VERSION` — default `bayes-v1-proposed`
