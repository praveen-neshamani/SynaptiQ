# AURA — Detailed Implementation Plan (Per `projectdetails (1).md`)

> **Baseline:** `main` reverted cleanly to commit `b249bc7` (pre-Supabase-migration SynaptiQ state matching `projectdetails (1).md` §2.1).
> **Archived Previous Build:** Pushed separately to `origin/partail-build` (`6a8fdf1`) so zero files clash with this implementation track.
> **Pilot Target:** 30–50 first-year college learners + faculty/admin on free-tier-first hosting.

---

## 1. Architecture Summary

```text
Learners / Faculty / Admin
  → HTTPS Next.js 14 Frontend (App Router, Tailwind 4, Framer Motion)
  → Next.js BFF APIs (/api/auth/*, /api/v1/*)
      ├── Source of Truth: Supabase PostgreSQL + pgvector
      ├── Curriculum Graph (secondary): Neo4j AuraDB Free (synced via PG transactional outbox)
      ├── Compute Service (stateless): FastAPI (Mastery, Diagnostics, LinUCB AITE, AI orchestration)
      ├── AI Providers: OpenRouter (3-level fallback + schema validation)
      ├── Code Execution: Judge0 CE (isolated, private test cases, rate-limited)
      └── Video Media: YouTube unlisted embeds (store video IDs + metadata only)
```

- **Next.js** persists all application state, enforces server-side RBAC, validates inputs, and preserves submissions *before* calling downstream services.
- **FastAPI** is stateless and computes mastery, diagnostics, eligibility, LinUCB scores, and AI orchestration.
- **Neo4j outage** never blocks core learning: PostgreSQL holds authoritative prerequisite edges as fallback.

---

## 2. Phase-by-Phase Execution Plan (Mapped to §20 & §22)

### Phase 1 — Repository Audit & Technical Debt Baseline
- **Goal:** Verify the reverted `b249bc7` baseline builds cleanly and lock dependencies (`next-auth`, `framer-motion`, `@supabase/supabase-js`, `face-api.js`).
- **Tasks:**
  - Verify `npm install` (with `.npmrc` `legacy-peer-deps=true`), `npx tsc --noEmit`, and `npm run build`.
  - Document reusable UI/modules (`app/learn/page.tsx`, `app/dashboard/page.tsx`, `app/faculty/analytics/page.tsx`, `components/*`, `lib/*`) and modules slated for selective rebuild (mock Credentials auth, presentational faculty analytics, static `lib/courseData*` runtime coupling, auto-start `AttentionTracker`).
  - Verify `.env.example` keys (no secrets committed).
- **Exit Criteria:** Baseline builds green; inventory of replaced vs. preserved modules documented.

### Phase 2 — Architecture Confirmation & Database Schema Proposal *(Approval Gate)*
- **Goal:** Finalize and present the complete PostgreSQL + pgvector + Neo4j graph design.
- **Tasks:**
  - Propose exact tables, PK/FK/UNIQUE/CHECK constraints, indexes, JSONB schemas, retention rules, and RLS policies covering:
    - **Identity & Access:** `users`, `roles`, `role_assignments`, `course_memberships`, `faculty_assignments`, NextAuth-to-Supabase identity mapping.
    - **Curriculum:** `courses`, `chapters`, `concepts`, `learning_objectives`, `learning_resources` (with `embedding vector(...)`), `concept_prerequisites`.
    - **Assessment (5 exact categories):** `objective`, `programming`, `application`, `diagnostic`, `adaptive`; `assessments`, `question_bank`, `question_concept_map`, `assessment_questions`, `programming_test_cases` (`is_private`).
    - **Learning Evidence:** `assessment_attempts`, `question_responses` (`status: answered|skipped`, `confidence_pre`, `response_time_ms`, hint counts), `code_submissions` (retention `expires_at`), `learning_activity_logs`.
    - **Mastery:** `mastery_model_versions`, `learner_concept_mastery`, `mastery_evidence` (dedup constraint), `mastery_history`.
    - **Playlist:** `learning_sessions`, `playlist_instances`, `playlist_activities`, `playlist_transitions`.
    - **AITE:** `aite_interventions`, `aite_model_versions`, `aite_decisions`, `aite_outcomes`, `aite_eligibility_logs`, `aite_linucb_state`.
    - **Revision & Ops:** `revision_schedules` (Day 1, 3, 5, 7, 14), `revision_attempts`, `notifications`, `announcements`, `graph_outbox`, `system_audit_logs`.
  - Document PostgreSQL → Neo4j transactional outbox reconciliation and SQL views for faculty analytics.
- **Approval Gate:** **STOP before creating/applying any database migrations until the user approves the schema.**

### Phase 3 — User Approval of Schema & Migration Plan
- **Status:** Completed (`2026-12-21`) via versioned SQL migrations `supabase/migrations/202612210001`–`0005` applied to Supabase project `byarghndcbqsrixgrrzn` in isolated schema `aura`.
- Create versioned SQL migration files + idempotent seed migration (`202612210005_aura_seed_reference_and_dsa_chapters.sql`).
- Apply to staging/pilot Supabase Free project; verify constraints, indexes, and RLS policies.
- Confirm `pgvector` extension (`0.8.2`) and verify free-tier storage/pause limits.

### Phase 4 — Persistent Authentication, Roles & Access Control
- **Status:** Completed (`2026-12-21`).
- Retain **NextAuth.js** per §2.4; replace mock Credentials provider in `app/api/auth/[...nextauth]/route.ts` with PostgreSQL user lookup + Argon2/bcrypt password hashing.
- Configure Google & GitHub OAuth account linking.
- Enforce server-side RBAC (`student`, `faculty`, `admin`) across all `/api/v1/*` routes and middleware.
- Implement explicit, verified **NextAuth → Supabase identity mapping** before enabling identity-based RLS policies; keep service-role credentials strictly server-side.
- **Acceptance Test:** 100% of unauthorized/cross-role/cross-course access tests rejected.

### Phase 5 — Curriculum Data Model & Initial 10-Chapter DSA Course
- **Status:** Seeded & APIs implemented (`2026-12-24`); 40 video slots remain `draft` awaiting Google Drive links (or YouTube IDs).
- Seed exactly **10 chapters**: Arrays, Stack, Queue, Linked List, Graph, Graph Traversals, Searching Algorithms, Sorting Algorithms, Two Pointers, Sliding Window.
- Create stable concept IDs, branching/cross-chapter `PREREQUISITE_OF` edges (never assuming chapter order = prerequisite order), and `LearningObjective`s.
- Model 4 target video segments per chapter (**Fundamentals, Operations/Working, Time & Space Complexity, Applications & Problem Solving** — 40 segments total) storing YouTube unlisted video IDs & metadata only.
- Expose `/api/v1/courses` and `/api/v1/concepts` backed by PostgreSQL (existing static TS files preserved as seed inputs).

### Phase 6 — Assessment Engine & Durable Submission Persistence
- **Status:** Completed (`2026-12-24`) via `aura_0007_dsa_assessment_seed`, `lib/assessment/*`, and 7 `/api/v1/{assessments,submissions}/*` routes (Judge0 CE optional via `JUDGE0_API_URL`; code submissions persist safely even when unavailable).
- Implement exactly 5 categories: **Objective** (MCQ, multi-select, true/false), **Programming** (code + isolated execution + private test cases), **Application** (scenario + rubric-grounded semantic evaluation), **Diagnostic** (prerequisite vs target probes), and **Adaptive**.
- Persist every submission in PostgreSQL *before* calling Judge0, OpenRouter, or FastAPI (zero silent submission loss).
- Handle skipped questions distinctly (`status = 'skipped'`, `is_correct = NULL`, never penalized as incorrect).
- Capture selective pre-submit confidence (diagnostics, every 3–5 questions, major evaluations, mismatch triggers) and response time.
- Integrate Judge0 CE securely (isolated execution, time/memory/network limits, hidden private test cases, rate limiting, `service_unavailable` preservation).

### Phase 7 — Mastery Estimator & Evidence History
- **Status:** Completed (`2026-12-25`) via standalone stateless FastAPI `services/aura-engine/` (`9/9 pytest` passing), FastAPI-only client (`lib/mastery/*`, fails loudly with `503` if engine offline), and `/api/v1/mastery{,/recompute}`.
- Scaffold stateless **FastAPI** adaptive service (or approved equivalent compute path per §22 #3) with OpenAPI docs, correlation IDs, `/health` & `/ready` endpoints, and short-lived service auth.
- Implement interpretable Bayesian Mastery Estimator (`P(K|E)`):
  - Configurable difficulty weights (starting: Easy `0.5/1.0`, Medium `1.0/0.7`, Difficult `1.5/0.4`).
  - Hint-decay multiplier `W_h = exp(-lambda_h * H)` distinguishing nudges vs reveals, applied once per attempt.
  - Expected response-time comparison & anti-double-counting of correlated evidence.
  - Forgetting decay `P_t = P_inf + (P_0 - P_inf)e^(-lambda * Δt)`.
  - **Confirmation rule:** `>= 0.85` unlocks confirmation eligibility only; confirmation requires passing confirmation assessment + low hint usage + spaced retention.
- Persist versioned `mastery_evidence` and `mastery_history` via Next.js BFF.

### Phase 8 — Diagnostic Engine & Probabilistic Knowledge Graph (PKG)
- **Status:** Completed (`2026-12-25`) — PKG core, `aura.graph_outbox` reconciler, `/api/v1/pkg{,/sync}`, solar-system `PkgSolarGraph`, FastAPI 3-way Diagnostic Engine (`POST /internal/v1/diagnostics/evaluate`, `18/18 pytest`), and FastAPI-only `POST /api/v1/diagnostics`. *(Live Neo4j sync requires `POST /api/v1/pkg/sync` once AuraDB constraints are created.)*
- Stand up Neo4j AuraDB Free with labelled property graph (8 node types, 8 relationship types) synced from PostgreSQL via `graph_outbox` reconciler.
- Implement 3-way Diagnostic Engine distinguishing: `prerequisite_gap`, `target_concept_difficulty`, and `inconclusive`.
- Never treat one wrong answer as a prerequisite gap; run targeted prerequisite probes first and fall back to PostgreSQL `concept_prerequisites` if Neo4j is unavailable.

### Phase 9 — AITE (4-Stage Pipeline + LinUCB + Safety Guardrails)
- **Status:** Completed (`2026-12-25`) — FastAPI `POST /internal/v1/aite/{select,update}` (`26/26 pytest`), per-arm warm-up Tiers 0/1/2, fatigue after hard eligibility, FastAPI-only Next.js BFF `POST /api/v1/interventions{,/outcome}` with recoverable outcome persistence (`aite_outcomes` first + `aite_linucb_updated` audit marker). Zero schema changes.
- Implement deterministic 4-stage pipeline in FastAPI:
  1. Hard eligibility & safety filter (tool-specific prerequisites, mastery floors, audio/mic checks, 2-turn same-arm cooldown, max 2 consecutive passive arms, safe AI Tutor/Text fallback).
  2. Cold-start tiers: **Tier 0** (`< 3` obs: deterministic mastery-band routing), **Tier 1** (`3–19` obs: cohort/concept priors + active/diagnostic arm >= 1 in 3 steps), **Tier 2** (`>= 20` obs: **LinUCB**, `alpha = 0.50`, discounted updates).
  3. 10-feature context vector (`mastery`, `calibration_gap`, `error_streak`, `hint_ratio`, `norm_response_time`, `concept_is_code`, `concept_is_abstract`, `session_turns`, `audio_capability`, `recent_arm_indicators`).
  4. Tie-breaking (prefer less-recently-used within epsilon) + exact logging (`context_x`, `eligible_arms`, `chosen_arm`, `propensity`, `routing_mode`, `model_version`) for IPS/DR evaluation.
- Rewards: mastery/comprehension accuracy gain (primary), delayed retention/transfer (secondary), small penalty for rapid skip/abandonment. Never optimize clicks or time-on-page.

### Phase 10 — Adaptive Learning Playlist & Spaced Revision
- **Status:** Completed (`2026-12-25`) — FastAPI `POST /internal/v1/playlist/next` (`34/34 pytest`), FastAPI-only Next.js BFF `POST /api/v1/playlist` + `GET/POST /api/v1/revisions`, mastery bands (`<0.40`, `0.40–0.69`, `0.70–0.84`, `>=0.85`), Day `1, 3, 5, 7, 14` spaced revision, and idempotency via `aura.system_audit_logs`. Stopped before Phase 11 pending review.
- Persist `learning_sessions`, `playlist_instances`, `playlist_activities`, and `playlist_transitions` for reliable resume from last valid state.
- Mastery-band routing (`<40%`, `40–69%`, `70–84%`, `>=85%`).
- Spaced revision scheduler on **Day 1, 3, 5, 7, and 14**; failed reviews route back to practice/remediation; notifications focus on revisions and milestones.

### Phase 11 — Ten Interactive Tool Categories
- **Status:** Implemented (`2026-12-28`) — FastAPI `tools/catalog`, `tools/eligibility`, `tutor/chat`, `tutor/stream`, `feynman/evaluate`, `assessments/generate` (`49/49 pytest`), Next.js BFF routes (`/api/v1/tools*`, `/api/v1/tutor`, `/api/v1/feynman`, `/api/v1/assessments/generate`, `/api/v1/faculty/questions*`), deterministic eligibility/vetoes/cooldown/passive cap/fallback, 3-level LLM fallback, prompt-injection guards, SSE streaming, and fixed `findApprovedResourceOrAssessment`. Pending §22 approvals: OpenRouter model choices and a pgvector embedding/match migration (grounding currently uses approved concept/objective/resource content without embeddings). No schema changes made.
Specify contracts, eligibility rules, evidence capture, and error states for all **10 exact categories**:
1. **Simulator** (concept visual/state model)
2. **Flashcards** (atomic facts/complexity, not first-time deep synthesis)
3. **AI Tutor** (OpenRouter 3-level fallback, pgvector RAG, Pydantic validation, prompt-injection guard, SSE streaming, faculty review for AI-generated assessments)
4. **Game-Based Learning** (veto under frustration / exam mode)
5. **Program Execution Tracer** (code/algorithm artifact + safe execution)
6. **Solved Examples** (worked trace, prioritized `< 0.65`)
7. **Code Debugging & Completion** (*two modes:* **Spot Errors** and **Fill Missing Code**, mastery `>= 0.35`)
8. **Podcast** (audio + bandwidth check, veto during active coding)
9. **Text-Based Learning** (reading + 4–5 Qs, veto on reading fatigue/bounce)
10. **Feynman Technique** (mic/NLP, seen concept, mastery `>= 0.55`)

### Phase 12 — Student Frontend Integration
- **Status:** Implemented & verified locally (`2026-12-28`, uncommitted) — live `dsa-101` dashboard/workspace + legacy track preservation, `InteractiveToolsPanel` (AITE-highlighted recommendation + expandable View All Tools for 10 exact categories + inline Feynman), collapsible SSE `TutorPanel`, `ConceptAssessmentCard` (persist-first, skip, selective confidence), Solar PKG, emoji-free SVGs, `12px` floor, `AttentionTracker.tsx` opt-in local `/models/` fix, and `aura_0008_pgvector_retrieval` migration applied live.
- Preserve existing student workspace layout, theme, top nav, Knowledge Graph & Code Lab tabs, and collapsible AI Tutor.
- Highlight the AITE-selected activity first with expandable **"View All Tools"**.
- Replace static graph iframes with **space/solar-system animated PKG** (independent nodes initially; insert confirmed prerequisite near center; real edges only; reduced-motion support).
- Fix **`AttentionTracker.tsx`**: **OFF by default**, explicit opt-in consent, browser-only `face-api.js`, pause/stop controls, auto-stop on session end, local `public/models/`, strictly decoupled from mastery.

### Phase 13 — Faculty Analytics Integration & UI Refresh
- **Status:** Implemented & verified locally (`2026-12-28`, uncommitted) — live course-scoped `GET /api/v1/faculty/analytics`, refreshed `app/faculty/analytics/page.tsx` + `FacultyHeader.tsx` (zero `lib/facultyData.ts` mocks; real filters, loading/error/empty states).
- Replace hardcoded `lib/facultyData.ts` mocks with live `/api/v1/faculty/analytics` SQL views scoped strictly to assigned courses.
- Show concept mastery distribution, knowledge gaps, progression timelines, assessment performance, intervention history/effectiveness, filters (course/chapter/concept/learner), and loading/error/empty states.

### Phase 14 — Security, Privacy, Reliability & Automated Testing
- **Status:** Completed & verified (`2026-12-28`, pushed to `origin/main`) — `56/56 pytest` (incl. `test_security_reliability.py`), `11/11` `scripts/test-phase14-security.mjs`, `11/11` live Supabase RLS/grant audit, `LoginForm.tsx` client secret-name leak fixed, `guards.ts` proxy-host hardened, `npx tsc --noEmit`, `npm run build` (`35/35`).
- Unit tests (Mastery Bayes/decay/hint math, Diagnostic classification, AITE eligibility/cooldown/passive-cap/LinUCB).
- Integration tests (Next.js ↔ FastAPI ↔ PG ↔ Neo4j outbox ↔ Judge0 ↔ OpenRouter fallback).
- RBAC/RLS security test suite (verify 100% rejection of unauthorized reads/writes).
- Outage & recovery drills (OpenRouter down, FastAPI cold start, Neo4j down, Judge0 down, network drop mid-quiz).
- Privacy audit (PII minimization to LLMs, camera opt-in, code retention expiry).

### Phase 15 — Staging Deployment on Approved Free Tiers
- Verify current free-tier terms & eligibility (**Vercel Hobby non-commercial pilot compliance**, Render Free / Railway free, Supabase Free pause/backup limits, Neo4j AuraDB Free, OpenRouter free models, Judge0 CE quotas).
- Deploy staging environment using approved free tiers and verify live cross-service integrations.

### Phase 16 — Load, Failure, Backup & Restore Testing
- Run **50 simulated concurrent learners** load test (simultaneous submissions, playlist decisions, faculty analytics).
- Execute outage & recovery drills (OpenRouter down, FastAPI cold start, Neo4j down, Judge0 down, network drop mid-quiz).
- Execute scheduled **PostgreSQL logical export** + **Neo4j Cypher export** and test full restoration drill.

### Phase 17 — Pilot Readiness Review & Public Release
- Verify all §19.9 mandatory pilot acceptance gates, freeze risky changes, document pilot support/recovery steps, and publish HTTPS pilot link for 30–50 learners.

---

## 3. Open Decisions Requiring Your Approval (§22)

1. **Complete Physical Database Schema, Indexes, Constraints & RLS Policies:** *(Approved & applied in Phase 3 via `aura_0001`–`0005`.)*
2. **Exact Provider Selection & Free-Tier Eligibility:** Verify current terms (incl. Vercel Hobby non-commercial pilot eligibility) and approve providers.
3. **FastAPI Hosting Choice vs. Next.js Server Routes:** Test cold-start/resource reliability; obtain approval before changing the agreed architecture.
4. **Exact Neo4j Synchronization & Reconciliation Implementation:** Transactional `graph_outbox` worker design (schema table ready; worker TBD in Phase 8).
5. **Mastery Estimator Calibration:** Priors, likelihoods, hint coefficient (`lambda_h`), and concept `decay_lambda` validated with evidence.
6. **Exact AI Model Choices & Fallback Models:** Verify OpenRouter availability, terms, rate limits, and embedding dimension for `pgvector`.
7. **Judge0 Deployment/Endpoint Strategy:** Validate endpoint reliability, quotas, terms, and security before pilot.
8. **Backup Destination & Practical RPO/RTO:** Confirm free-tier export storage target and test restoration.
9. **Final Pilot Evaluation Protocol & Statistical Analysis:** Agree before collecting pilot data.

> Do not block unrelated implementation while waiting for non-dependent decisions; **do** block migrations, paid-service activation, and material architecture changes until approved.
