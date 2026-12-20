# AITE Phase 1 - Knowledge Tracing & Prerequisite-Aware Trigger

Phase 1 adds a server-owned estimate of what each learner knows per concept and uses that estimate, together with a prerequisite graph, to decide whether an AITE intervention should run at all.

> **Research status:** All existing data remains **pilot data**, not confirmatory evidence. `aite_module.py` is a reference/demo simulation only and is never imported by or cited as evidence for the production algorithm.

## What Phase 1 adds

### 1. BKT-lite knowledge state (`concept_knowledge_state`)

- One row per `(user_id, concept_id)`, created and updated only inside the `SECURITY DEFINER` helper `apply_aite_knowledge_update`, which is called by `aite_log_outcome`.
- Evidence comes only from server-recorded item responses in `quiz_item_responses` (graded from the server-bound `aite_quiz_attempts` answers). Activity completion (`VisualTracer`, simulator, flashcards, video, hints) never touches this table.
- Parameters (kept in sync with `lib/aite/knowledge.ts`):

| Parameter | Value |
| :--- | :--- |
| Initial knowledge `p_init` | `0.25` |
| Learning transition `p_transit` | `0.15` |
| Slip `p_slip` | `0.10` |
| Guess `p_guess` | `0.20` |
| Mastery threshold | `0.80` |
| Prerequisite readiness threshold | `0.60` |
| Trigger ceiling | `0.95` (requires `opportunities >= 3`) |
| Model version | `bkt-lite-v1` |
| Trigger policy version | `aite-trigger-v1` |

- Each item response applies the standard BKT posterior for correct/incorrect evidence followed by the learning transition; `p_know` is rounded to 5 decimals. Pre, post, and delayed item evidence all update the same rollup, while `opportunities` and `correct_count` record the accumulated item evidence.

### 2. Prerequisite graph (`concept_prerequisites`)

| Concept | Prerequisite | Concept course | Prerequisite course |
| :--- | :--- | :--- | :--- |
| `bfs` | `fund_queue` | `tree-graph-traversals` | `tree-graph-traversals` |
| `dfs` | `fund_stack` | `tree-graph-traversals` | `tree-graph-traversals` |
| `bst` | `fund_tree` | `tree-graph-traversals` | `tree-graph-traversals` |
| `max_min_heap` | `fund_tree` | `sorting-searching` | `tree-graph-traversals` |

- Mirrored in TypeScript as `CONCEPT_PREREQUISITE_GRAPH` in `lib/aite/knowledge.ts`; SQL (`aite_evaluate_trigger`) is authoritative in production.
- Unassessed prerequisites are surfaced as `status: "unassessed"` and do **not** block an intervention. Only an assessed prerequisite below the `0.60` readiness threshold counts as a deficit.

### 3. Prerequisite-aware trigger rules (`aite_evaluate_trigger`)

`aite_evaluate_trigger(p_user_id, p_course_id, p_concept_id)` is server-only (`auth.role() = 'service_role'`) and returns `AiteTriggerEvaluation`:

1. **Prerequisite deficit:** at least one assessed prerequisite has `p_know < 0.60` -> `shouldTrigger = false`, `recommendedAction = 'remediate_prerequisite'`, first deficit returned as `remediationConceptId` / `remediationCourseId`.
2. **High mastery ceiling:** no deficit and `p_know >= 0.95` with `opportunities >= 3` -> `shouldTrigger = false`, `recommendedAction = 'no_trigger'`.
3. **Otherwise:** `shouldTrigger = true`, `recommendedAction = 'intervene'`.

### 4. API and UI integration

- `GET /api/aite/knowledge` returns the learner's normalized knowledge states (scoped to the verified session user), plus optional trigger evaluation and remediation CTA for `?conceptId=`. In development without a service credential it falls back to `evaluateTriggerLocally` with a `persistenceWarning`.
- `POST /api/aite/recommend` evaluates the trigger before starting or resuming an episode. When `shouldTrigger` is `false`, no episode, decision, or bandit update is created; the response carries `triggered: false`, the trigger evaluation, and any remediation. Fresh triggered decisions append one `trigger_fired` event (never blocking the decision on telemetry failure).
- `POST /api/aite/outcome` returns the updated `knowledgeState`, `trigger`, and `remediation` (duplicate replays read back the current server state).
- `GET /api/aite/analytics` includes a `knowledgeTracing` block: tracked states/learners, average estimated mastery, mastery rate, needs-support rate, per-concept rows, prerequisite deficits, and the prerequisite graph. It remains faculty/admin-only in production.
- `/learn` shows a `KnowledgePulseCard` (estimated mastery bar, opportunities, correct items, model version, prerequisite statuses, trigger reason). A non-triggered decision moves to a `trigger_hold` screen with either a remediation link to the prerequisite concept or a "no trigger" explanation.
- `/dashboard` adds a Knowledge Tracing & Estimated Mastery overview with per-concept progress, prerequisite readiness, and remediation links.
- `components/faculty/AiteExperimentPanel.tsx` renders the Knowledge Tracing & Prerequisite Readiness panel.

### 5. Security and grants

- `concept_knowledge_state` RLS: learners may `SELECT` only their own rows; faculty/admin may `SELECT` all rows. `anon`/`authenticated` have no `INSERT`/`UPDATE`/`DELETE`.
- `concept_prerequisites` RLS: authenticated `SELECT` only; no browser writes.
- `apply_aite_knowledge_update` is not executable by `PUBLIC`, `anon`, `authenticated`, or `service_role`; it runs only inside the `SECURITY DEFINER` outcome RPC.
- `aite_evaluate_trigger` is executable only by `service_role`; browser roles cannot forge trigger state.

## Applied Supabase migrations

- `aite_phase1_knowledge_state_and_prerequisites`
- `aite_phase1_trigger_and_bkt_rpcs`
- `aite_phase1_outcome_updates_knowledge_state`

## Verification performed

- Rolled-back SQL smoke tests confirmed: unassessed prerequisite does not block; assessed deficit blocks and returns remediation; ready prerequisite triggers; high ceiling returns `no_trigger`; BKT update yields the expected posterior (`0.98231` after three correct items from `0.25`); `aite_log_outcome` returns `knowledgeState`, persists item responses, and stores `p_know = 0.63151` for two of three items correct.
- Grants/RLS checked via `has_function_privilege` and `pg_class.relrowsecurity`; browser roles lack `EXECUTE` on trigger/helper functions.
- `npx tsc --noEmit` passes with `NODE_OPTIONS="--max-old-space-size=4096"`.

## Notes & limits

- Current quizzes have 3 items per phase, so 3 excellent items can already push an estimate near the trigger ceiling. Expand to 5+ items per phase and re-tune `p_transit`/ceiling before confirmatory analyses.
- Live route smoke tests (authenticated HTTP) remain pending until `SUPABASE_SERVICE_ROLE_KEY` is added to `.env.local`.
