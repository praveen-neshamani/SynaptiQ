# AITE Phase 0 - Server-Owned Episodes & Research-Data Integrity

Phase 0 hardens the AITE research loop before any new adaptive-policy work. The goal is not a new algorithm; it is to make every recorded observation trustworthy and every experiment-state transition server-owned.

> **Research status:** SynaptiQ's live AITE data is **pilot data**, not confirmatory evidence. `aite_module.py` is a reference/demo simulation only and must never be used to prove the production algorithm.

## What Phase 0 changes

### 1. Server-owned episodes (`aite_episodes`)

- One active episode per `(user_id, concept_id)`, enforced by a partial unique index.
- The server owns:
  - sticky `experiment_group` assignment (`control` vs `aite`),
  - `rounds_used` (the old client-supplied `round` is no longer accepted),
  - `failed_arms` (the old client-supplied `excludedArms` is no longer accepted),
  - `assignment_probability`, `policy_version`, and `catalog_version`.
- Escalated episodes are terminal for the automated loop. `aite_start_or_resume_episode` returns the escalated episode instead of silently opening a new active episode.

### 2. Server-only write RPCs (`service_role`)

The browser roles `anon` and `authenticated` cannot execute any AITE write RPC and have no `INSERT`, `UPDATE`, or `DELETE` table grants on AITE research tables.

Write path:

1. A Next.js route handler verifies the learner with the cookie-bound session client (`supabase.auth.getUser()`).
2. It derives `p_user_id` only from that verified user (never from request JSON).
3. It calls the RPC with the server-only admin client in `lib/supabase/admin.ts` using `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`).
4. Every write RPC rejects callers unless `auth.role() = 'service_role'`.

| RPC | Purpose |
| :--- | :--- |
| `aite_create_or_get_quiz_attempt` | Create or reuse one active server-issued quiz attempt for `(user_id, concept_id, phase)`. |
| `aite_record_quiz_answer` | Record a question answer against an active attempt; a question can only be answered once per attempt. |
| `aite_start_or_resume_episode` | Create or resume the single active episode; derive sticky assignment from the verified `user_id`. |
| `aite_log_decision` | Append a server-owned decision; derive eligible arms from `aite_catalog_arms` (or the universal fallback), recompute propensity from pooled posteriors, and return the stored decision on repeated calls for the same episode round. |
| `aite_log_outcome` | Atomically append an outcome, item-level responses, pooled bandit update, mastery update, and episode transition. Grades only from the server-recorded quiz attempt. Idempotent on `submission_id` and `decision_event_id`; mastery is derived from the unseen score (`>= 0.80`). |
| `aite_log_resource_event` | Append `resource_started`, `resource_completed`, `hint_requested`, or `trigger_fired` events. The arm is derived from the latest decision event for the episode. |
| `aite_escalate_episode` | Terminate an active episode into faculty escalation and append an `escalated` event. |

Internal bandit mutators (`record_aite_bandit_outcome`, `record_aite_delayed_outcome`) are not executable by `PUBLIC`, `anon`, `authenticated`, or `service_role`; they are called only from `aite_log_outcome`.

Legacy browser-callable overloads (without `p_user_id`) were dropped so no old PostgREST signatures remain.

### 3. Server-issued quiz attempts and answer binding

- `aite_quiz_attempts` stores the question IDs and per-question answer evidence server-side. It is service-role only: no browser grants and no RLS read policy.
- An active attempt is reused only when its course and question IDs still match the server quiz bank; a mismatched active attempt is closed instead of scoring a mixed question set.
- Active attempts expire after 2 hours (clamped 300s-14400s) and creation is capped at 6 per user/concept/phase per hour.
- `/api/quiz/questions` returns sanitized questions plus an `attemptId` created by the server; keys (`correctIndex`, `explanation`) never reach the browser.
- `/api/quiz/check` requires the `attemptId` in production, grades using the server-side question bank, and records the answer through `aite_record_quiz_answer`. Replaying a question returns the stored answer result.
- `/api/aite/outcome` requires the `attemptId` in production. `aite_log_outcome` refuses to score until every attempt question has a stored answer, consumes the attempt, and derives item-level `quiz_item_responses` from those stored answers. Client-supplied scores, mastery flags, rounds, arms, and propensities are ignored.
- `quiz_item_responses` contains correct answer indexes and is therefore service-role only (no browser reads).

### 4. Corrected accounting and sticky decisions

- Each outcome is recorded once. Duplicate submissions return the originally stored score/mastery/round values with `duplicate: true` and `correctCount: null` / `totalQuestions: null`, rather than trusting the replay request.
- Each episode round has at most one decision event. Repeated `POST /api/aite/recommend` calls return the originally stored decision (same `eventId`, arm, eligible/excluded arms, propensity, resource, and reason) instead of drawing a new arm.
- Pooled bandit state separates:
  - `alpha` / `beta`: Beta pseudo-counts used for selection,
  - `trials` / `successes`: observed immediate post-test outcomes,
  - `delayed_trials` / `delayed_successes`: observed delayed retention outcomes.
- Analytics reports first-attempt post mastery (`round = 0`) separately from pooled rescue rounds, and delayed retention separately from immediate mastery.
- Delayed retention checks are accepted only for a mastered concept with a due `delayed_due_at`; once completed, the due timestamp is cleared and replay returns the original submission.

### 5. Versioned policy, catalog, and item evidence

- `policy_version` (`aite-phase0-v1`) and `catalog_version` (`catalog-2026-12-17`) are stored on episodes and decision/outcome events. Bump them when policy parameters or the tagged catalog change.
- `assignment_probability` is recorded on episodes and decision events.
- Every outcome stores item-level responses in `quiz_item_responses` (`item_id`, selected/correct index, correctness) as a foundation for later knowledge tracing.
- `aite_events.event_type` supports `decision`, `outcome`, `episode_started`, `resource_started`, `resource_completed`, `hint_requested`, `quiz_item_answered`, `trigger_fired`, and `escalated`.
- `aite_catalog_arms` seeds server-owned arms for `bfs`, `dfs`, `bst`, `insertion_sort`, and `max_min_heap`; other concepts use the universal fallback arms (`visual_tracer`, `compiler`, `ai_tutor`).

### 6. Request hardening

- `lib/api/security.ts` guards mutation routes with same-origin checks (`Sec-Fetch-Site` and `Origin`), requires `Content-Type: application/json`, and applies best-effort per-user/per-route in-process rate limiting.
- The authoritative rate limits live in SQL (decisions, outcomes, resource events, and quiz attempts), because serverless in-process counters are not shared across instances.
- Routes validate lengths/types of identifiers and reject unsupported phases/event types.

### 7. Reference-only simulation

`aite_module.py` carries a prominent reference-only header and a `__main__` guard. It is not imported by the app. Its hardcoded synthetic success probabilities are illustrative only.

## Client/API contract after Phase 0

- `GET /api/quiz/questions?courseId=&conceptId=&phase=` returns `{ conceptId, phase, attemptId, expiresAt, reused, questions }`. Question keys are stripped. In development only, an unauthenticated request or missing service credential returns `attemptId: null` with a `persistenceWarning`.
- `POST /api/quiz/check` accepts `{ attemptId, conceptId, phase, questionId, selectedIndex }` and returns the server-graded result (`isCorrect`, `correctIndex`, `correctAnswer`, `explanation`, `alreadyAnswered`).
- `POST /api/aite/recommend` accepts only `{ courseId?, conceptId }`. It returns a decision computed from the server-owned episode and logs it through `aite_log_decision`.
- `POST /api/aite/outcome` accepts `{ courseId?, conceptId, phase, attemptId, submissionId, eventId? }`. In service-backed mode the client's optional `answers` map is ignored and grading uses the server-recorded attempt. Development-only fallback grading uses `answers` when no service credential is configured.
- `POST /api/aite/resource-event` accepts `{ episodeId, eventType, resourceId?, arm?, hintLevel?, metadata? }`.
- Mutation routes require `application/json` and same-origin browser requests. Production requests without an authenticated user return `401`; missing configuration/schema/RPCs return `503` with setup guidance; cross-origin/wrong-content-type/rate-limit rejections return `403`/`415`/`429`.

## Required server environment

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_SECRET_KEY` (server-only, never prefixed with `NEXT_PUBLIC_`, never committed)

Set the service credential in `.env.local` for local runs and in Vercel Project Environment Variables for deployments. Without it, development routes fall back with a visible persistence warning, while production AITE write and quiz-attempt routes fail closed with HTTP `503`.

## Applying and verifying the migration

1. Apply the current `lib/db/schema.sql` in the Supabase SQL Editor (or apply the Phase 0 migrations through your normal migration flow). The applied Phase 0 hardening migrations include:
   - `aite_phase0_server_only_writes_and_attempt_binding`
   - `aite_phase0_harden_quiz_attempts_access`
   - `aite_phase0_idempotent_decision_and_item_response_privacy`
   - `aite_phase0_decision_replay_payload`
2. Verify function signatures and grants:

```sql
SELECT p.proname,
       pg_get_function_identity_arguments(p.oid) AS args,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND (p.proname LIKE 'aite_%' OR p.proname LIKE 'record_aite_%')
ORDER BY p.proname, args;
```

Expect `anon_exec = false` and `auth_exec = false` for every AITE write RPC, and `service_exec = true` for the public write RPCs only.

```sql
SELECT c.relname,
       has_table_privilege('authenticated', c.oid, 'SELECT') AS auth_select,
       has_table_privilege('authenticated', c.oid, 'INSERT') AS auth_insert
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('aite_quiz_attempts', 'quiz_item_responses', 'aite_events', 'aite_episodes')
ORDER BY c.relname;
```

Expect `auth_select = false` for `aite_quiz_attempts` and `quiz_item_responses`; the other research tables allow RLS-scoped reads only and deny browser writes.

3. Smoke-test the service-role flow inside a transaction that you roll back (set JWT claims to `{"role":"service_role"}`, then `SET LOCAL ROLE service_role`):
   - create a pre attempt, record answers, log the pre outcome;
   - start/resume an episode and confirm `pre_score` is copied;
   - log a decision twice and confirm the same `eventId` is returned with `reused: true` on the second call;
   - create a post attempt, answer all questions, log the post outcome, replay the same submission (`duplicate: true`, original score returned, no extra event);
   - set `delayed_due_at` in the past, log a delayed attempt/outcome, and confirm `concept_bandit_state` updates `trials/successes` and `delayed_trials/delayed_successes` separately.
4. Run `npx tsc --noEmit` with enough heap (for example `NODE_OPTIONS="--max-old-space-size=4096"`).

## Research and engineering caveats (keep visible)

- **Pilot only:** small samples (for example 60 students) are directional, not proof. The faculty panel labels data as pilot/non-confirmatory and warns on small N.
- **Quiz set length:** current concept sets have 3 items per phase, so an 80% mastery threshold requires 3/3. Expand to 5+ items per phase before confirmatory analysis to reduce floor/ceiling noise.
- **Repeated measures:** Wilson intervals treat outcomes as independent binomial observations; they do not account for repeated measures per student/concept.
- **Instrumentation gaps:** time-on-task, dropout/attrition, tutor interactions, and full hint logs are not yet modeled.
- **Model/eval caveat:** verify the OpenRouter model string used for AxonBuddy before citing tutor behavior in research notes.
- **Prior comparison caveat:** the earlier CK-12 comparison was learned vs random selection, not vs repeating the same study method.
- **Service-role blast radius:** the service credential can bypass RLS and write all research tables. Keep it server-only, restrict environment access, rotate it if exposed, and keep deriving `p_user_id` exclusively from a verified session.
- **In-process rate limiting:** the route-level limiter is best effort per serverless instance; SQL rate limits remain authoritative.
- **`aite_module.py`:** demonstration only; its assumptions are not evidence about production effects.
