# SynaptiQ (Project AURA) — Engineering State & Activity Log

> **Purpose of this file:** Persistent architectural handoff and chronological activity ledger so any AI coding assistant or developer can immediately understand what is built, how modules interact, which invariants must not be broken, and what changes are made over time.

---

## 1. Project Overview

**SynaptiQ** (research framework: **Project AURA — Adaptive Understanding and Reinforcement Assistant**) is a Next.js + Supabase adaptive Computer Science & DSA Learning Management System.

Its central research contribution is the **Adaptive Intervention Transition Engine (AITE)**: instead of static learning paths or repeating a failed video, AITE diagnoses failure on a pre-test, assigns students via sticky A/B randomization (`control` vs `aite`), selects an alternative tagged instructional modality via a pooled per-concept bandit ($\varepsilon$-greedy with exact propensity logging), measures learning strictly on **unseen equivalent post-intervention & delayed-retention questions**, and feeds outcomes back into faculty analytics with 95% Wilson confidence intervals.

---

## 2. Tech Stack & Environment Rules

- **Framework:** Next.js `14.2.35` (App Router), React `18.3.1`, TypeScript `5.7.3`
- **Styling:** Tailwind CSS `4.0.9`, Inter (UI) & JetBrains Mono (Code), Porcelain (`#F5F5F0`) + Burgundy (`#8B3A62`) palette
- **Backend / Auth / Storage:** Supabase (`@supabase/ssr`, `@supabase/supabase-js`)
  - **Project URL:** `https://byarghndcbqsrixgrrzn.supabase.co`
- **AI Tutor:** OpenRouter (`google/gemini-flash-1.5` via `OPENROUTER_API_KEY`)
- **Attention Monitoring:** `face-api.js` (webcam-based, optional/decoupled from mastery)
- **Dependency Resolution:** `.npmrc` sets `legacy-peer-deps=true` (required for `eslint@9` alongside `eslint-config-next@14.2.24` on Vercel and local installs).
- **Webpack Config (`next.config.js`):** Sets `encoding: false` in `config.resolve.fallback` for both client and server builds so `@tensorflow/tfjs-core` does not emit `Can't resolve 'encoding'`.
- **Windows Build Note:** If `tsc --noEmit` or `npm run build` hits V8 heap limits locally, run with `--max-old-space-size=4096` (or `NODE_OPTIONS="--max-old-space-size=4096"`).

---

## 3. Repository Structure (Verified Current Layout)

```text
├── aite_module.py                     # Reference/demo simulation ONLY (not production code or evidence; `__main__` guarded)
├── AITE_latest_research_and_design.md # AITE research/design reference notes (planning reference; not runtime code)
├── middleware.ts                      # Next.js edge entry -> lib/supabase/middleware.ts
├── next.config.js                     # Client + server webpack fallbacks (encoding, fs, node-fetch)
├── .npmrc                             # legacy-peer-deps=true for Vercel npm install
│
├── app/
│   ├── page.tsx                       # Root role router (/faculty/analytics | /dashboard | /login)
│   ├── layout.tsx, globals.css        # Root layout + Inter/JetBrains Mono + 12px floor
│   ├── error.tsx, not-found.tsx       # App Router error & 404 boundaries
│   ├── login/page.tsx                 # Student Portal login/signup/forgot (Student/Faculty selector, OAuth + Email, burgundy theme)
│   ├── faculty/login/page.tsx         # Faculty Portal login/signup/forgot (same theme/selector, profiles.role-gated sign-in)
│   ├── reset-password/page.tsx        # Recovery-link session check + new password form (updateUser) + invalid/expired states
│   ├── faculty/analytics/page.tsx     # Faculty AURA Analytics + Live AiteExperimentPanel
│   ├── faculty-dashboard/page.tsx     # Alias re-exporting /faculty/analytics
│   ├── dashboard/page.tsx             # Clean Demo UI Student Dashboard + Delayed Retention Banner
│   ├── learn/page.tsx                 # Core adaptive learning workspace + AITE closed loop
│   ├── auth/callback/route.ts         # OAuth PKCE code exchange + proxy-safe redirect + role sync
│   ├── viewer/[bucket]/[...path]/route.ts # Serves Supabase Storage HTML simulators/flashcards as text/html
│   └── api/
│       ├── explain/route.ts           # Auth-protected AxonBuddy explanation endpoint
│       ├── knowledge/route.ts         # Auth-protected dynamic quiz/weakness endpoint
│       ├── quiz/
│       │   ├── questions/route.ts     # GET: sanitized quiz questions (no answer keys)
│       │   └── check/route.ts         # POST: server-side per-answer grading
│       └── aite/
│           ├── recommend/route.ts     # POST: server-owned episode decision + prerequisite-aware trigger gate (no client round/exclusions)
│           ├── outcome/route.ts       # POST: server-side grading + idempotent outcome RPC + item responses + updated knowledge state
│           ├── resource-event/route.ts # POST: resource/hint telemetry RPC (never mastery)
│           ├── knowledge/route.ts     # GET: learner knowledge states + trigger evaluation/remediation readiness
│           ├── delayed/route.ts       # GET: Fetches due 3-day delayed retention checks for user
│           └── analytics/route.ts     # GET: first-attempt post, pooled rounds, delayed retention, modality CIs & knowledge tracing
│
├── components/
│   ├── learning/
│   │   ├── AttentionTracker.tsx       # Optional webcam focus monitor (decoupled from mastery)
│   │   ├── AxonBuddy.tsx              # Hint-first AI explanation modal
│   │   ├── CodePlayground.tsx         # Original 4-compiler OneCompiler embed (Python/Java/C/C++)
│   │   ├── KnowledgeGraph.tsx         # Live prerequisite & progress node graph
│   │   └── VisualTracer.tsx           # Beginner line-by-line DSA visualizer + Trace My Own Code
│   └── faculty/
│       ├── AiteExperimentPanel.tsx    # Live Control vs AITE table with 95% Wilson CIs
│       ├── FacultyHeader.tsx          # Authenticated faculty header + Sign Out
│       └── ...                        # AuraWorkflowBanner, KPIs, Donut/Bar/Journey/Insights panels
│
├── hooks/
│   ├── useAuth.ts                     # Supabase Auth client state, email & OAuth helpers
│   └── useMounted.ts                  # SSR hydration safety guard
│
├── lib/
│   ├── aite/
│   │   ├── types.ts                   # ExperimentGroup, AiteEpisode, BanditArmState, AiteDecision, AiteOutcomePayload, AiteItemResponse
│   │   ├── content-catalog.ts         # TaggedLearningResource store (unlabeled items invisible to AITE)
│   │   ├── engine.ts                  # assignExperimentGroup, selectArmEpsilonGreedy, runAiteDecision, Wilson CI, policy/catalog versions
│   │   └── knowledge.ts               # Phase 1: BKT-lite constants/helpers, concept catalog, prerequisite graph & trigger evaluation
│   ├── api/
│   │   └── security.ts                # Same-origin/JSON mutation guards + best-effort route rate limits
│   ├── courses/
│   │   ├── types.ts                   # InterventionModality, QuizPhase, CourseVideo, PhasedConceptQuizSet
│   │   ├── registry.ts                # Course registry (tree-graph-traversals, sorting-searching)
│   │   ├── tree-graph-traversals.ts   # BFS, DFS, BST + Queue/Stack/Tree fundamentals (Supabase URLs)
│   │   ├── sorting-searching.ts       # Insertion Sort, Max/Min Heap + Array/Heap fundamentals
│   │   ├── phased-quizzes.ts          # Server-only: 3 disjoint sets (pre | post | delayed) per concept (9 items each)
│   │   ├── quiz-server.ts             # Server-only quiz fetch, key stripping, and grading
│   │   └── starter-code.ts            # Topic-matched starter code templates
│   ├── tracer/
│   │   ├── types.ts                   # VisualState (array/queue/stack/graph/tree), TraceStep, TraceError
│   │   ├── dsa-tracers.ts             # Line-1-onward narrated DSA step generators (custom array input)
│   │   └── custom-python-tracer.ts    # Beginner Python-subset tracer; stops at error line with hint
│   ├── db/
│   │   ├── schema.sql                 # Full LMS + AITE Phase 0/1 tables, read-only RLS, catalog arms, knowledge/prerequisite graph & SECURITY DEFINER RPCs
│   │   ├── types.ts, progress.ts, quizzes.ts, labs.ts, profiles.ts
│   ├── supabase/
│   │   ├── client.ts, server.ts, middleware.ts, storage.ts, admin.ts  # admin.ts = server-only service-role client (AITE writes)
│   ├── ai/openrouter.ts               # Socratic hint-first tutor prompts
│   ├── content/quotes.ts              # Student dashboard quotes
│   └── facultyData.ts                 # Baseline demo dataset for faculty charts
│
├── docs/                              # AITE_PHASE0.md, AITE_PHASE1.md, DESIGN.md, OAUTH_SETUP.md, AURA_CHAT_EXPORT.md
└── scripts/setup-models.js            # FaceAPI model downloader script
```

---

## 4. Core Implemented Modules & Specifications

### 4.1 Authentication & Role Routing
- **Supabase SSR Auth (`@supabase/ssr`)** with atomic `getAll()` / `setAll()` cookie handling in `lib/supabase/server.ts` and `lib/supabase/middleware.ts`.
- **Proxy & Redirect Safety:** `app/auth/callback/route.ts` resolves `x-forwarded-host`, injects exchanged auth cookies directly onto the redirect `NextResponse`, and routes using the verified `profiles.role`.
- **Role Security (server-controlled):** New profiles are ALWAYS created as `student`; user-editable `user_metadata.role` is never trusted. Middleware, `useAuth`, OAuth callback, faculty login, and `/api/aite/analytics` read role from `public.profiles.role`. A `BEFORE UPDATE` trigger blocks non-admin role changes. Faculty promotion is manual via SQL Editor: `UPDATE public.profiles SET role = 'faculty' WHERE email = '...'`.
- **Faculty login:** Non-faculty accounts attempting to sign in through `/faculty/login` are signed out and shown a method-aware `Invalid email or user` alert naming Email, Google (Gmail), or GitHub login (including existing non-faculty sessions on that page and OAuth callback rejections). Self-registration creates a student account pending administrator promotion. OAuth provider buttons only render in Sign In mode and are hidden in Create Account / forgot-password modes on both login pages.
- **Role Boundaries:** Students land on `/dashboard`; faculty land on `/faculty/analytics`. The student dashboard intentionally has **no** Faculty Dashboard button.

### 4.2 Media & Interactive Tools CDN
- Videos (`.mp4`), interactive simulators (`.html`), and flashcards (`.html`) are hosted in three public Supabase Storage buckets (`videos`, `simulators`, `flashcards`).
- Because Supabase serves `.html` objects as `text/plain`, `app/viewer/[bucket]/[...path]/route.ts` proxies `simulators` and `flashcards` with `Content-Type: text/html; charset=utf-8`.

### 4.3 Beginner Visual Tracer & Code Playground
- **Code Playground (`components/learning/CodePlayground.tsx`):** Kept cleanly in the right panel of `/learn` with all 4 OneCompiler embeds (`Python`, `Java`, `C`, `C++`) and the `Run` trigger.
- **Visual Tracer (`components/learning/VisualTracer.tsx`):** Mounted inside **Interactive Learning Tools** on `/learn` (and also invoked directly as an AITE intervention):
  - **Guided DSA Visuals:** Walks from **Line 1** through static declarations, function definitions, loop headers, and state changes with plain-English explanations and synchronized SVG/array/queue/stack visuals (supporting custom number inputs for sorting/heap/array).
  - **Trace My Own Code:** Runs `lib/tracer/custom-python-tracer.ts` on custom student Python code and halts on the exact failing line (`SyntaxError`, `IndentationError`, `NameError`, `IndexError`, `ZeroDivisionError`, `TypeError`, infinite loop guard) with a fix hint.

### 4.4 Real AITE Engine — Phase 0 (Server-Owned Loop)
Key invariants enforced across `lib/aite/`, `app/api/aite/`, `lib/db/schema.sql`, and `app/learn/page.tsx` (see `docs/AITE_PHASE0.md`):
1. **Server-Owned Episodes (`aite_episodes`):**
   - One active episode per `(user_id, concept_id)` via partial unique index.
   - The server owns `experiment_group`, `rounds_used`, `failed_arms`, `assignment_probability`, `policy_version` (`aite-phase0-v1`), and `catalog_version` (`catalog-2026-12-17`). The browser no longer sends `round`, `excludedArms`, scores, or propensities.
   - Escalated episodes are terminal; `aite_start_or_resume_episode` returns the escalated episode instead of silently restarting.
2. **Server-Only Write RPCs & Read-Only RLS:**
   - Browser roles (`anon`, `authenticated`) cannot execute AITE write RPCs and have no browser writes on AITE research tables; users/faculty can only `SELECT` permitted rows.
   - Next.js routes verify the learner with the cookie-bound session, derive `p_user_id` only from `auth.getUser()` (never request JSON), and call `SECURITY DEFINER` RPCs with the server-only `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY` admin client (`lib/supabase/admin.ts`). Every write RPC rejects callers unless `auth.role() = 'service_role'`.
   - Public write RPCs: `aite_create_or_get_quiz_attempt`, `aite_record_quiz_answer`, `aite_start_or_resume_episode`, `aite_log_decision`, `aite_log_outcome`, `aite_log_resource_event`, `aite_escalate_episode`. Legacy browser-callable overloads are dropped; internal bandit mutators are not executable by browser roles or `service_role`.
   - `aite_quiz_attempts` and `quiz_item_responses` are service-role only (no browser `SELECT`) to protect question binding and answer indexes.
3. **3 Disjoint Question Sets per Concept (`pre`, `post`, `delayed`):** Stored server-only in `lib/courses/phased-quizzes.ts`. Answer keys never reach the browser. `/api/quiz/questions` issues a server-bound attempt (`aite_create_or_get_quiz_attempt`) and `/api/quiz/check` records each answer once against it (`aite_record_quiz_answer`); `/api/aite/outcome` requires that attempt and grades only from stored attempt answers. Note: current sets have 3 items per phase, so 80% mastery requires 3/3 (expand to 5+ before confirmatory work).
4. **Strict Resource Tagging & Server-Owned Catalog Arms:** `lib/aite/content-catalog.ts` resources carry `conceptId`, `modality`, and `difficulty`. `aite_catalog_arms` mirrors known concept arms server-side; the decision RPC derives eligible arms from it (or universal fallback) minus failed arms/video, never trusting a caller-supplied arm subset.
5. **Activity Completion ≠ Mastery:** Resource/hint events are telemetry only. Mastery is derived strictly from the unseen score (`>= 0.80`) inside `aite_log_outcome`, ignoring any client mastery flag.
6. **MetaPolicy (Sticky A/B) & ConceptPolicy (Pooled Bandit):**
   - Sticky group assignment from `MD5(userId | conceptId)` is materialized on the episode and returned by the RPC.
   - `eps = 0.20` exploration across eligible arms, `0.80` exploitation with uniform random tie-breaking across tied max-mean arms.
   - Propensity is recomputed in SQL from eligible arms and current pooled posteriors: $p = \frac{\varepsilon}{|eligible|} + (1 - \varepsilon)\frac{\mathbf{1}[a \in topArms]}{|topArms|}$.
   - `'video'` is excluded from AITE rounds; failed modalities are excluded only within the current episode; max 3 rounds then terminal faculty escalation.
7. **Append-Only Event Log, Idempotency & Versions:**
   - `aite_events` records decisions, outcomes, resource/hint events, and escalation with `episode_id`, policy/catalog versions, `assignment_probability`, `resource_id`, and `hint_level`.
   - `submission_id` and `decision_event_id` unique indexes prevent double counting. Replaying a submission returns the originally stored score/mastery/round with `duplicate: true`. Decisions are unique per `(episode_id, round)`: repeated `recommend` calls return the originally stored decision (same event/arm/propensity/resource/reason).
   - API routes fail loudly with HTTP 503 migration/config instructions when RPCs/schema/service credential are missing.
8. **Corrected Observables & Delayed Retention:**
   - `concept_bandit_state` separates Beta pseudo-counts (`alpha`/`beta`) from observed immediate (`trials`/`successes`) and delayed (`delayed_trials`/`delayed_successes`) counts.
   - Mastering schedules `delayed_due_at = now + 3 days`; delayed outcomes are accepted only when due, then clear the due timestamp. Delayed failures do not silently start a new automated episode.
   - Faculty analytics reports first-attempt (`round = 0`) post mastery separately from pooled rescue rounds and delayed retention, labeled as pilot/non-confirmatory data.
9. **Item-Level Evidence & Resource Telemetry:** `quiz_item_responses` stores per-item selected/correct/correctness (service-role only, future knowledge tracing). `/api/aite/resource-event` logs `resource_started`, `resource_completed`, and `hint_requested` tied to the episode's latest decision arm. `aite_quiz_attempts` enforces one active attempt per `(user_id, concept_id, phase)` with TTL/creation rate limits.
10. **Reference-Only Simulation:** `aite_module.py` carries a prominent reference-only header and `__main__` guard; it is not imported by production code and must never be cited as evidence for the production algorithm.
11. **Mutation Request Hardening:** `lib/api/security.ts` enforces same-origin (`Sec-Fetch-Site`/`Origin`) checks, requires `application/json` on POST routes, and applies best-effort per-user/route in-process rate limits; authoritative limits live inside SQL RPCs.

### 4.5 AITE Phase 1 — Knowledge Tracing & Prerequisite-Aware Trigger

See `docs/AITE_PHASE1.md`. Key invariants:
1. **Server-owned BKT-lite state (`concept_knowledge_state`):** One row per `(user_id, concept_id)`. Parameters `p_init=0.25`, `p_transit=0.15`, `p_slip=0.10`, `p_guess=0.20`; mastery threshold `0.80`; model version `bkt-lite-v1`. Updated only by `apply_aite_knowledge_update` (internal helper invoked by `aite_log_outcome`) from server-graded `quiz_item_responses`. Activity completion never touches it.
2. **Prerequisite graph (`concept_prerequisites`):** `bfs -> fund_queue`, `dfs -> fund_stack`, `bst -> fund_tree`, `max_min_heap -> fund_tree`; threshold `0.60`; mirrored in `lib/aite/knowledge.ts`. Unassessed prerequisites are surfaced as `unassessed` and do not block AITE.
3. **Prerequisite-aware trigger (`aite_evaluate_trigger`, policy `aite-trigger-v1`):** Server-only RPC. Assessed prerequisite deficit -> `shouldTrigger=false`, `recommendedAction='remediate_prerequisite'` with remediation concept/course; else `p_know >= 0.95` with `opportunities >= 3` -> `shouldTrigger=false`, `recommendedAction='no_trigger'`; else `shouldTrigger=true`, `recommendedAction='intervene'`.
4. **Trigger gating in routes/UI:** `/api/aite/recommend` evaluates the trigger before creating/resuming an episode and returns a hold decision without episode/decision writes when not triggered; fresh triggered decisions append one `trigger_fired` telemetry event. `/api/aite/outcome` returns updated knowledge/trigger/remediation. `/api/aite/knowledge` serves learner-scoped knowledge states plus trigger evaluation. `/learn` renders a knowledge pulse card and a `trigger_hold` screen with remediation link or "no trigger" notice; `/dashboard` shows a knowledge overview; faculty analytics includes a `knowledgeTracing` block and panel.
5. **Access control:** `concept_knowledge_state` allows own-row or faculty/admin reads; `concept_prerequisites` allows authenticated reads only; `anon`/`authenticated` have no writes; `apply_aite_knowledge_update` is not executable by browser roles or `service_role`; `aite_evaluate_trigger` is executable only by `service_role`.

---

## 5. Pending Manual Setup & Constraints

- **Database Migration Required:** Apply `lib/db/schema.sql` (or the Phase 0 migrations) to create/upgrade `profiles`, `course_progress`, `module_progress`, `quiz_attempts`, `lab_submissions`, `analytics_daily`, and the AITE Phase 0 objects: `aite_episodes`, `aite_events` (expanded event/version/item/resource columns plus one decision per episode round), `aite_catalog_arms`, `concept_bandit_state` (separate observed immediate/delayed counts), `concept_mastery`, `quiz_item_responses`, `aite_quiz_attempts`, read-only RLS policies, and service-role-only RPCs (`aite_create_or_get_quiz_attempt`, `aite_record_quiz_answer`, `aite_start_or_resume_episode`, `aite_log_decision`, `aite_log_outcome`, `aite_log_resource_event`, `aite_escalate_episode`, internal `record_aite_bandit_outcome`/`record_aite_delayed_outcome`). Phase 1 adds `concept_knowledge_state` (own/faculty read RLS), `concept_prerequisites` (seeded graph, authenticated read), `aite_evaluate_trigger` (service-role-only), and internal `apply_aite_knowledge_update` called by `aite_log_outcome`. Phase 2 adds `aite_difficulty_intervention_rules` (6 seeded categories), `aite_quiz_item_metadata` (72 seeded items matching `phased-quizzes.ts`), `concept_difficulty_diagnosis` (own/faculty read RLS), append-only `aite_intervention_history` (own/faculty read RLS, service-role SELECT/INSERT only), internal `apply_aite_difficulty_diagnosis`, and service-role-only `aite_diagnose_difficulty`; `aite_log_decision` and `aite_log_outcome` are extended for rule filtering and diagnosis/history writes. When adding a new concept to the tagged catalog, also seed its arms in `aite_catalog_arms` (otherwise the universal fallback applies), its quiz sets in `lib/courses/phased-quizzes.ts`, its item metadata in `aite_quiz_item_metadata`, and any prerequisite edges in both `concept_prerequisites` and `CONCEPT_PREREQUISITE_GRAPH`. AITE API routes return 503 errors instead of silently succeeding if this migration has not been applied.
- **Faculty Promotion:** After migration, promote faculty accounts only from SQL Editor: `UPDATE public.profiles SET role = 'faculty' WHERE email = '...';` New signups are always `student`.
- **Environment Variables (`.env.local` / Vercel):** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `OPENROUTER_API_KEY`, plus server-only `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`). The service credential is required for AITE write/quiz-attempt routes, must never be prefixed with `NEXT_PUBLIC_`, and is not committed; production routes fail closed with 503 if it is missing.
- **Supabase Auth URL Configuration:** In Supabase Dashboard → Authentication → URL Configuration, keep the hosted production site as **Site URL** and allowlist local development redirects such as `http://localhost:3000/**` (plus `http://127.0.0.1:3000/**` or the actual dev port if different). If a localhost `redirectTo` is not allowlisted, Supabase Auth ignores it and falls back to the hosted Site URL during Google/GitHub OAuth and password reset flows. The Google Cloud OAuth callback remains the Supabase callback URL (`https://byarghndcbqsrixgrrzn.supabase.co/auth/v1/callback`).
- **Operational Constraints for Assistants:**
  - Never push to Git or deploy to Vercel unless explicitly instructed by the user.
  - Keep UI strictly emoji-free (use clean SVG icons), two-tier typography (`Inter` + `JetBrains Mono`), and minimum `12px` text size.
  - Never overwrite rows in `aite_events` or treat activity completion as competency mastery.

---

## 6. Activity Log

| Date | Milestone / Change | Key Files |
| :--- | :--- | :--- |
| **2026-09-26** | Initial SynaptiQ prototype + AURA Faculty Analytics dashboard created (`6c3bff1`, `399e8fd`). | `app/learn/page.tsx`, `app/faculty/analytics/page.tsx`, `components/faculty/*` |
| **2026-11-01** | Migrated auth & persistence from NextAuth to Supabase (`@supabase/ssr`), connected Supabase Storage CDN + HTML `/viewer` proxy, fixed Vercel peer-dep build via `.npmrc`. | `lib/supabase/*`, `app/viewer/[bucket]/[...path]/route.ts`, `.npmrc` |
| **2026-11-02** | Fixed OAuth login loop via atomic `getAll()`/`setAll()` cookie forwarding on `/auth/callback` and middleware redirects (`a6b6c97`). | `app/auth/callback/route.ts`, `lib/supabase/middleware.ts` |
| **2026-12-10** | Reverted Student Dashboard back to clean Demo UI (`399e8fd` design) and removed Faculty link from student portal (`352a7f6`). | `app/dashboard/page.tsx` |
| **2026-12-13** | Restructured directories cleanly into domain folders (`components/learning/`, `lib/courses/`, `lib/ai/`, `lib/content/`, `docs/`, `scripts/`); pruned unused Stitch workspace files & starter SVGs. | `components/learning/*`, `lib/courses/*`, `docs/*` |
| **2026-12-15** | Re-integrated Faculty Dashboard & fixed `/faculty/login` OAuth/email role sync so faculty logins stay in `/faculty/analytics`. | `app/faculty/*`, `app/auth/callback/route.ts` |
| **2026-12-16** | Built beginner-friendly `VisualTracer` (Guided DSA Visuals from Line 1 + `Trace My Own Code` with error-line halting) under Interactive Learning Tools; restored 4-compiler `CodePlayground`; updated `node_modules` & fixed `encoding` webpack fallback (`0e35d5d`). | `components/learning/VisualTracer.tsx`, `lib/tracer/*`, `next.config.js`, `package.json` |
| **2026-12-16** | Refined `aite_module.py` with random tie-breaking, exact tie propensities, round/eligible logging, and round-0 IPS. Implemented **Real AITE Phase 1** in Next.js + Supabase: 3 disjoint quiz pools (`pre`/`post`/`delayed`), tagged content catalog, sticky `MetaPolicy` + pooled `ConceptPolicy`, `'video'` exclusion in AITE, 3-round faculty escalation, 3-day delayed retention check & banner, Socratic AxonBuddy prompts, and live Faculty Experiment panel with 95% Wilson CIs. Created `PROJECT_ACTIVITY.md`. | `lib/aite/*`, `lib/courses/phased-quizzes.ts`, `app/api/aite/*`, `app/learn/page.tsx`, `app/dashboard/page.tsx`, `components/faculty/AiteExperimentPanel.tsx`, `lib/db/schema.sql`, `PROJECT_ACTIVITY.md` |
| **2026-12-16** | Added workspace rule requiring all coding agents in new sessions to read `PROJECT_ACTIVITY.md` first and update the Activity Log after changes. | `AGENTS.md`, `.agents/rules/project-activity.md`, `PROJECT_ACTIVITY.md` |
| **2026-12-16** | Security & research-integrity hardening from review feedback: (1) role escalation fixed — new users always `student`, profiles role update trigger, `profiles.role` used everywhere (middleware, callback, `useAuth`, faculty login, analytics API), recursive RLS predicates replaced with `is_faculty_or_admin()`; (2) AITE persistence errors now fail loudly with 503; (3) outcome idempotency via unique `submission_id`/`decision_event_id`, server-derived arm/propensity from decision row; (4) quiz answer keys removed from client bundle — `/api/quiz/questions` sanitized, `/api/quiz/check` grading, server-side scoring in `/api/aite/outcome`; (5) low-N warning in faculty panel. | `lib/db/schema.sql`, `lib/supabase/middleware.ts`, `hooks/useAuth.ts`, `app/auth/callback/route.ts`, `app/faculty/login/page.tsx`, `app/api/quiz/*`, `lib/courses/quiz-server.ts`, `app/api/aite/*`, `app/learn/page.tsx`, `components/faculty/AiteExperimentPanel.tsx` |
| **2026-12-17** | Investigated reported hydration mismatch (`matching <span> in <div>`). Cold-loaded every route in a clean browser profile — no hydration errors reproduced; likely stale `.next`/Fast Refresh state or browser extension DOM injection. Hardened `/learn`: quiz submission IDs are now generated only on client quiz start/outcome submit instead of during SSR state init, removing a server/client random mismatch. Verified `npx tsc --noEmit`. | `app/learn/page.tsx` |
| **2026-12-17** | Implemented **AITE Phase 0**: server-owned `aite_episodes` (one active per user/concept, terminal escalation), RPC-only research-data writes with read-only RLS/table grants, server-owned catalog arms & SQL-recomputed propensities, score-derived mastery, idempotent outcomes returning original stored values, separated observed immediate/delayed bandit counts, delayed due-check guard, item-level `quiz_item_responses`, resource/hint event logging API, versioned policy/catalog fields, updated first-attempt/delayed analytics & faculty panel, reference-only header + `__main__` guard for `aite_module.py`, and `docs/AITE_PHASE0.md`. Applied migrations to Supabase and smoke-tested authenticated RPC flow (eligible arms, propensity 0.20/0.25, duplicate replay, delayed accounting) inside rolled-back transactions. | `lib/db/schema.sql`, `lib/aite/*`, `app/api/aite/*`, `app/learn/page.tsx`, `components/faculty/AiteExperimentPanel.tsx`, `aite_module.py`, `docs/AITE_PHASE0.md`, `PROJECT_ACTIVITY.md` |
| **2026-12-17** | Closed the direct authenticated-RPC write loophole and hardened Phase 0: added server-only service-role admin client (`lib/supabase/admin.ts`), moved all AITE write/quiz routes to verified `p_user_id` + service-role RPCs, revoked browser `EXECUTE` on all write RPCs and dropped legacy overloads, added server-issued `aite_quiz_attempts` + per-question answer binding (`aite_create_or_get_quiz_attempt`, `aite_record_quiz_answer`), made decisions idempotent per episode round (sticky replay), restricted `concept_bandit_state` reads to faculty/admin and made `aite_quiz_attempts`/`quiz_item_responses` service-role only, added same-origin/JSON guards and route rate limiting (`lib/api/security.ts`), updated `/learn` and quiz routes to pass `attemptId`, synced `lib/db/schema.sql`, `.env.example`, and `docs/AITE_PHASE0.md`. Applied Supabase migrations (`aite_phase0_server_only_writes_and_attempt_binding`, `aite_phase0_harden_quiz_attempts_access`, `aite_phase0_idempotent_decision_and_item_response_privacy`, `aite_phase0_decision_replay_payload`), verified grants/RLS and service-role full pre/post/delayed smoke test plus browser-role denial in rolled-back SQL transactions; verified `npx tsc --noEmit`. | `lib/supabase/admin.ts`, `lib/api/security.ts`, `app/api/quiz/*`, `app/api/aite/*`, `app/learn/page.tsx`, `lib/aite/types.ts`, `lib/db/schema.sql`, `docs/AITE_PHASE0.md`, `.env.example`, `PROJECT_ACTIVITY.md` |
| **2026-12-17** | Unified login pages: applied shared burgundy Porcelain theme to `/faculty/login`, replaced Sign In/Create Account tabs with minimal Student/Faculty portal switcher links on both `/login` and `/faculty/login`, removed signup UI/toggle rows and cross-portal footer links, kept OAuth + email sign-in with a single `Sign In` button, and sign out non-faculty accounts on the faculty gate. Verified `npx tsc --noEmit`. | `app/login/page.tsx`, `app/faculty/login/page.tsx`, `PROJECT_ACTIVITY.md` |
| **2026-12-17** | Added a compact secondary "Don't have an account? Create Account" button below the primary Sign In button on both login pages, toggling email/password signup mode (student signup routes to dashboard; faculty-portal signup creates a student profile awaiting admin promotion) while keeping the minimal burgundy theme. Verified `npx tsc --noEmit`. | `app/login/page.tsx`, `app/faculty/login/page.tsx`, `PROJECT_ACTIVITY.md` |
| **2026-12-17** | Implemented email-verified password reset: converted the "Forgot password?" labels on both `/login` and `/faculty/login` into working buttons that switch to a forgot-password mode and call `supabase.auth.resetPasswordForEmail` with `redirectTo=/auth/callback?next=/reset-password` plus generic success notices; added `/reset-password` page that verifies the recovery session, collects new + confirm password, calls `supabase.auth.updateUser({ password })` (no user/email passed, so only the authenticated owner can change their own password), signs out, and shows invalid/expired/updated states; added `/reset-password` to public middleware paths and routed callback exchange failures for recovery links to `/reset-password?error=invalid_link`. Verified `npx tsc --noEmit`. | `app/login/page.tsx`, `app/faculty/login/page.tsx`, `app/reset-password/page.tsx`, `app/auth/callback/route.ts`, `lib/supabase/middleware.ts`, `PROJECT_ACTIVITY.md` |
| **2026-12-17** | Hardened faculty portal role gate and alert UX: non-faculty email sign-ins are signed out with a method-aware `Invalid email or user` alert; OAuth callback rejects student Google/GitHub accounts with provider-specific alerts (derived from verified provider metadata) and clears recovery/fallback sessions; existing student sessions on `/faculty/login` are cleared with the same alert; middleware lets non-faculty sessions reach `/faculty/login` for the alert while redirecting verified faculty/admin to `/faculty/analytics`; login pages now show Google/GitHub OAuth buttons only in Sign In mode, hiding them in Create Account and forgot-password modes. Verified `npx tsc --noEmit`. | `app/faculty/login/page.tsx`, `app/auth/callback/route.ts`, `lib/supabase/middleware.ts`, `app/login/page.tsx`, `hooks/useAuth.ts`, `PROJECT_ACTIVITY.md` |
| **2026-12-17** | Audited working tree against this log and filled documentation gaps: listed the root AITE research/design reference (`AITE_latest_research_and_design.md`) and documented the required Supabase Auth URL Configuration allowlist for localhost development (otherwise OAuth falls back to the hosted Site URL). No application code changed in this audit. | `PROJECT_ACTIVITY.md` |
| **2026-12-18** | Implemented **AITE Phase 1 (Knowledge Tracing + Prerequisite-Aware Trigger)**: added server-owned BKT-lite `concept_knowledge_state` (`bkt-lite-v1` parameters, own/faculty read RLS), seeded `concept_prerequisites` graph (`bfs->fund_queue`, `dfs->fund_stack`, `bst->fund_tree`, `max_min_heap->fund_tree`), internal `apply_aite_knowledge_update` called from `aite_log_outcome` over server-graded `quiz_item_responses`, and service-role-only `aite_evaluate_trigger` (`aite-trigger-v1`: deficit -> remediation, >=0.95 ceiling with >=3 opportunities -> no trigger, else intervene; unassessed prerequisites do not block). Wired `lib/aite/knowledge.ts`, `/api/aite/knowledge`, trigger gating + `trigger_fired` telemetry in `/api/aite/recommend`, knowledge/trigger return in `/api/aite/outcome`, knowledge-tracing analytics in `/api/aite/analytics`, `/learn` knowledge pulse + `trigger_hold` remediation screen, `/dashboard` knowledge overview, faculty knowledge panel, and `docs/AITE_PHASE1.md`. Applied Supabase migrations `aite_phase1_knowledge_state_and_prerequisites`, `aite_phase1_trigger_and_bkt_rpcs`, and `aite_phase1_outcome_updates_knowledge_state`; verified RLS/grants and trigger/BKT/outcome flows in rolled-back SQL transactions; verified `npx tsc --noEmit`. | `lib/aite/knowledge.ts`, `lib/aite/types.ts`, `lib/db/schema.sql`, `app/api/aite/{knowledge,recommend,outcome,analytics}/route.ts`, `app/learn/page.tsx`, `app/dashboard/page.tsx`, `components/faculty/AiteExperimentPanel.tsx`, `docs/AITE_PHASE1.md`, `PROJECT_ACTIVITY.md` |
| **2026-12-18** | Implemented **AITE Phase 2 (Difficulty Diagnosis, Rule-Based Intervention Selection & Previous-Intervention History)**: added `aite_difficulty_intervention_rules` (6 seeded categories), `aite_quiz_item_metadata` (72 items seeded matching `phased-quizzes.ts`), `concept_difficulty_diagnosis` (PK user+concept, status/difficulty/confidence/evidence/error/accuracy/category_stats/policy_version), and `aite_intervention_history` (append-only outcome history with decision/outcome/submission references, pre/post/score-change/difficulty/assessment-difficulty/item-count/time-spent/attempt-count/round/mastery/experiment_group). Internal `apply_aite_difficulty_diagnosis` + service-role-only `aite_diagnose_difficulty` RPC deterministically diagnoses difficulty from server-recorded `quiz_item_responses` joined to `aite_quiz_item_metadata` (threshold: accuracy < 0.80 with >=1 error; tie-break weakest accuracy then error count then fixed category priority). Updated `aite_log_decision` to filter eligible arms via diagnosis + previous history (mirroring `selectRuleEligibleArms`), reject ineligible arms, recompute propensity over filtered eligible set, and store rule metadata. Updated `aite_log_outcome` to call difficulty diagnosis post-submission, derive assessment difficulty from attempted-item metadata, append intervention history on post outcomes, and return `difficultyDiagnosis`/`interventionHistoryId`. RLS + grants: reference tables read-only for authenticated; diagnosis/history own/faculty reads, service-role-only writes; append-only history revokes UPDATE/DELETE from service_role. Internal helper revoked from all roles. Wired `/api/aite/diagnose` (GET read + POST recompute), enriched `/api/aite/recommend` (diagnosis + ruleSelection + `allowedArms`), `/api/aite/outcome` (diagnosis + history + ruleSelection), `/api/aite/knowledge` (diagnosis/history/ruleSelection), `/api/aite/analytics` (diagnosisAnalytics via `buildDiagnosisAnalytics`). UI: `/learn` shows diagnosed difficulty, previous intervention, rule-selection explanation, latest outcome; `/dashboard` shows diagnosis per concept; `AiteExperimentPanel` shows diagnosis/intervention-history analytics tables. `npx tsc --noEmit` passed; `docs/AITE_PHASE2.md` created. All changes kept uncommitted/unpushed. | `lib/aite/diagnosis.ts`, `lib/aite/diagnosis-server.ts`, `lib/aite/types.ts`, `lib/aite/engine.ts`, `lib/db/schema.sql`, `app/api/aite/diagnose/route.ts`, `app/api/aite/recommend/route.ts`, `app/api/aite/outcome/route.ts`, `app/api/aite/knowledge/route.ts`, `app/api/aite/analytics/route.ts`, `app/learn/page.tsx`, `app/dashboard/page.tsx`, `components/faculty/AiteExperimentPanel.tsx`, `docs/AITE_PHASE2.md`, `PROJECT_ACTIVITY.md` |
| **2026-12-18** | Verified **AITE Phase 2** Supabase migrations (`aite_phase2_difficulty_diagnosis_and_history_tables`, `aite_phase2_diagnosis_rpcs`, `aite_phase2_rule_selection_and_outcome_history`) are applied: all 4 tables, 6 rule rows, 72 item metadata rows, indexes/constraints, RLS policies, service-role-only RPC privileges, and extended `aite_log_decision`/`aite_log_outcome` bodies are present. Applied hardening migration `aite_phase2_harden_table_privileges` to revoke residual Supabase default table privileges (`TRUNCATE`/`REFERENCES`/`TRIGGER`) from `anon`, `authenticated`, and `service_role`, then re-grant minimal privileges (`SELECT` to authenticated; CRUD to service_role except append-only `aite_intervention_history` = `SELECT, INSERT` only). Verified `has_table_privilege` checks and ran a rolled-back service-role smoke test: seeded conceptual/recall responses diagnosed as `conceptual` with accuracy 0.0, confidence 1.0, evidence 2, errors 2. Synced `lib/db/schema.sql` grant statements. | `lib/db/schema.sql`, `docs/AITE_PHASE2.md`, `PROJECT_ACTIVITY.md` |
| **2026-12-20** | Audited `projectdetails (1).md` read-only against the codebase, identified stack/algorithm conflicts (Supabase Auth vs NextAuth, ε-greedy vs LinUCB, Next RPCs vs FastAPI, PG vs Neo4j, missing `framer-motion` in `package.json`, `AttentionTracker` privacy gap), and prepared a phased plan + proposed schema. | `projectdetails (1).md`, `PROJECT_ACTIVITY.md` |
| **2026-12-20** | **Branch Preservation (`partail-build`):** Archived and pushed the complete existing build (Supabase Auth + AITE Phase 0/1/2 + `VisualTracer` + password reset + docs) to branch `partail-build` on `origin`, cleanly separating it from the `projectdetails (1).md` migration track on `main`. | `partail-build` branch, `PROJECT_ACTIVITY.md` |
| **2026-12-20** | **Baseline Revert (`main` → `b249bc7`):** Reverted `main` working tree cleanly back to the pre-Supabase NextAuth/SynaptiQ snapshot (`b249bc7`) matching `projectdetails (1).md` §2.1, removing post-`b249bc7` renamed/duplicate folders while preserving `projectdetails (1).md`, `PROJECT_ACTIVITY.md`, `AGENTS.md`, `.agents/rules/project-activity.md`, and `.npmrc`. Authored detailed implementation plan in `docs/AURA_IMPLEMENTATION_PLAN.md`. | `main` tree (`b249bc7`), `docs/AURA_IMPLEMENTATION_PLAN.md`, `PROJECT_ACTIVITY.md` |
