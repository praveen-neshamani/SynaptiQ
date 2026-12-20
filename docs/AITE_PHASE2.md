# AITE Phase 2 — Difficulty Diagnosis, Rule-Based Intervention Selection & Previous-Intervention History

## Overview

Phase 2 extends the Adaptive Intervention Transition Engine (AITE) with three server-owned capabilities:

1. **Difficulty Diagnosis**: deterministic categorization of each learner's learning difficulty from server-recorded quiz item responses joined to server-owned item metadata. No LLM in the critical path.
2. **Rule-Based Intervention Selection**: each diagnosed difficulty maps to preferred intervention modalities; the previous intervention is avoided when an alternative mapped modality exists; the bandit then selects within the filtered eligible set, with exact propensity recomputed over that set.
3. **Previous-Intervention History**: append-only record of every intervention outcome (student/concept/intervention/pre/post score/score change/diagnosed difficulty/assessment difficulty/item count/time spent/attempt count/round/mastery/date), treated as correlational evidence only (never causal proof).

All Phase 2 writes are service-role-only via `SECURITY DEFINER` RPCs; browser roles read only their own rows (or faculty-permitted rows); internal helpers are revoked from both browser roles and `service_role`.

## Security Model

- **`aite_difficulty_intervention_rules`**: `SELECT` for `authenticated`; writes revoked from `anon`, `authenticated`; full CRUD for `service_role`.
- **`aite_quiz_item_metadata`**: `SELECT` for `authenticated`; writes revoked from `anon`, `authenticated`; full CRUD for `service_role`.
- **`concept_difficulty_diagnosis`**: `SELECT` for own rows (`auth.uid() = user_id`) and faculty (`is_faculty_or_admin()`); `INSERT/UPDATE/DELETE` revoked from `anon`, `authenticated`; full CRUD for `service_role`.
- **`aite_intervention_history`**: `SELECT` for own rows and faculty reads; `service_role` gets `SELECT, INSERT` only — `UPDATE, DELETE` revoked from `PUBLIC, anon, authenticated, service_role` (append-only enforcement).
- **`apply_aite_difficulty_diagnosis`** (internal): `REVOKE ALL` from `PUBLIC, anon, authenticated, service_role`; callable only from `SECURITY DEFINER` RPCs that first check `auth.role() = 'service_role'`.
- **`aite_diagnose_difficulty`** (RPC): `REVOKE ALL` from `PUBLIC, anon, authenticated`; `GRANT EXECUTE` to `service_role` only.

## Database Schema

### `public.aite_difficulty_intervention_rules`

| Column | Type | Notes |
|---|---|---|
| `difficulty_type` | TEXT PK | CHECK: one of `conceptual, visualization, procedural, programming, recall, application` |
| `preferred_arms` | TEXT[] NOT NULL | CHECK: non-empty subset of `video, simulation, visual_tracer, flashcards, compiler, ai_tutor` |
| `policy_version` | TEXT NOT NULL | Default `'aite-selection-v1'` |
| `updated_at` | TIMESTAMPTZ | Default `now()` |

Seeded rows (policy `aite-selection-v1`):

| difficulty_type | preferred_arms |
|---|---|
| conceptual | ai_tutor, simulation |
| visualization | visual_tracer, simulation |
| procedural | visual_tracer, flashcards |
| programming | compiler, ai_tutor |
| recall | flashcards, ai_tutor |
| application | compiler, simulation |

### `public.aite_quiz_item_metadata`

All 72 quiz items seeded (matching `lib/courses/phased-quizzes.ts` `difficultyType` tags):

| Column | Type | Notes |
|---|---|---|
| `item_id` | TEXT PK | |
| `course_id` | TEXT | Default `'tree-graph-traversals'` |
| `concept_id` | TEXT NOT NULL | |
| `phase` | TEXT NOT NULL | CHECK: `pre`, `post`, `delayed` |
| `difficulty` | TEXT NOT NULL | CHECK: `easy`, `medium`, `hard` |
| `difficulty_type` | TEXT NOT NULL | CHECK: one of the 6 categories |
| `updated_at` | TIMESTAMPTZ | Default `now()` |

Index: `idx_aite_quiz_item_metadata_concept(concept_id, phase)`.

### `public.concept_difficulty_diagnosis`

| Column | Type | Notes |
|---|---|---|
| `user_id` | UUID NOT NULL | FK `profiles(id)` ON DELETE CASCADE |
| `concept_id` | TEXT NOT NULL | PK part 1 |
| `course_id` | TEXT | Default `'tree-graph-traversals'` |
| `difficulty_type` | TEXT | NULL or one of 6 categories |
| `status` | TEXT NOT NULL | CHECK: `insufficient_evidence`, `no_deficit`, `diagnosed` |
| `confidence` | NUMERIC(6,5) | 0–1 |
| `evidence_count` | INT | >= 0 |
| `error_count` | INT | >= 0 |
| `accuracy` | NUMERIC(6,5) | 0–1 |
| `category_stats` | JSONB | per-category stat array |
| `policy_version` | TEXT | Default `'aite-diagnosis-v1'` |
| `updated_at` | TIMESTAMPTZ | Default `now()` |

PK: `(user_id, concept_id)`. CHECK: `status <> 'diagnosed' OR difficulty_type IS NOT NULL`. Index: `idx_concept_difficulty_diagnosis_concept(concept_id, difficulty_type)`.

### `public.aite_intervention_history`

Append-only outcome history table. `id` is `BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY`.

| Column | Type | Notes |
|---|---|---|
| `user_id` | UUID NOT NULL | FK `profiles(id)` ON DELETE CASCADE |
| `course_id` | TEXT | Default `'tree-graph-traversals'` |
| `concept_id` | TEXT NOT NULL | |
| `episode_id` | BIGINT | FK `aite_episodes(id)` ON DELETE SET NULL |
| `decision_event_id` | BIGINT | FK `aite_events(id)` ON DELETE SET NULL |
| `outcome_event_id` | BIGINT | FK `aite_events(id)` ON DELETE SET NULL |
| `submission_id` | TEXT | |
| `intervention` | TEXT NOT NULL | CHECK: `video, simulation, visual_tracer, flashcards, compiler, ai_tutor` |
| `difficulty_type` | TEXT | NULL or one of 6 categories |
| `pre_score` | NUMERIC(5,4) | |
| `post_score` | NUMERIC(5,4) NOT NULL | |
| `score_change` | NUMERIC(6,4) | post − pre |
| `assessment_difficulty` | TEXT | NULL or `easy`, `medium`, `hard` |
| `assessment_item_count` | INT | >= 0 |
| `time_spent_seconds` | INT | >= 0 |
| `attempt_count` | INT | >= 1 |
| `round` | INT | >= 0 |
| `mastery_achieved` | BOOLEAN NOT NULL | Default false |
| `experiment_group` | TEXT | NULL or `control`, `aite` |
| `created_at` | TIMESTAMPTZ | Default `now()` |

Indexes:
- `idx_aite_intervention_history_decision` — unique partial on `decision_event_id` (idempotency guard)
- `idx_aite_intervention_history_user_concept(user_id, concept_id, created_at DESC)`
- `idx_aite_intervention_history_concept_intervention(concept_id, intervention)`

## RPCs

### `apply_aite_difficulty_diagnosis(p_user_id, p_course_id, p_concept_id, p_submission_id) RETURNS JSONB`

Internal `SECURITY DEFINER` helper. Requires `auth.role() = 'service_role'`. Deterministically diagnoses difficulty:

1. Resolves the latest submission for `(user_id, concept_id)` if `p_submission_id` is null.
2. Joins `quiz_item_responses` to `aite_quiz_item_metadata` on `item_id`, grouping by `difficulty_type`.
3. Computes per-category `attempts`, `correct_count`, `error_count`, `accuracy`.
4. Candidate deficit categories: `error_count > 0 AND accuracy < 0.80`.
5. Tie-break: weakest accuracy ascending → highest error count descending → fixed priority order (`conceptual, recall, visualization, procedural, programming, application`).
6. Upserts `concept_difficulty_diagnosis` (PK `user_id, concept_id`).
7. Returns JSON with `conceptId`, `courseId`, `difficultyType`, `status`, `confidence`, `evidenceCount`, `errorCount`, `accuracy`, `categoryStats`, `policyVersion`, `updatedAt`.

### `aite_diagnose_difficulty(p_user_id, p_course_id, p_concept_id) RETURNS JSONB`

Service-role-only `SECURITY DEFINER` RPC wrapper. Defaults `p_course_id` to `'tree-graph-traversals'` if blank. Delegates to `apply_aite_difficulty_diagnosis`.

### `aite_log_decision` (updated, Phase 2)

After computing episode-eligible arms (control → `video`; AITE → catalog minus failed arms minus `video`), applies rule-based filtering:

1. Reads latest `concept_difficulty_diagnosis` for `(user_id, concept_id)` where `status = 'diagnosed'`.
2. Reads latest `aite_intervention_history` row for `(user_id, concept_id)` → `v_prior_arm`.
3. If a diagnosed difficulty exists and has mapped preferred arms:
   - `v_rule_candidates` = preferred arms for that difficulty.
   - If >1 candidate and `v_prior_arm` is in preferred arms → drop `v_prior_arm` (avoid repeat).
   - Intersect candidates with episode-eligible arms → `v_rule_filtered`.
   - If `v_rule_filtered` is empty → fall back to full preferred list intersect eligible.
   - If still non-empty → `v_eligible` = `v_rule_filtered`.
4. Recomputes exact propensity over the final `v_eligible` set.
5. Stores `v_decision_metadata` with `reason`, `diagnosisDifficultyType`, `previousIntervention`, `avoidedRepeat`, `selectionPolicyVersion`.

### `aite_log_outcome` (updated, Phase 2)

After Phase 1 knowledge update:

1. Captures `v_prior_difficulty` from `concept_difficulty_diagnosis` before this outcome (for post phases).
2. Measures `v_time_spent_seconds` from attempt `created_at` to `now()` (clamped 0–86400).
3. Calls `apply_aite_difficulty_diagnosis(...)` → `v_diagnosis`.
4. Derives `v_assessment_difficulty` from attempted item metadata (average easy=1/medium=2/hard=3; `<1.75` easy, `<2.5` medium, else hard).
5. On post outcomes: appends `aite_intervention_history` row with `intervention = chosen arm`, `difficulty_type = prior diagnosed difficulty`, `pre_score`, `post_score`, `score_change`, `assessment_difficulty`, `assessment_item_count`, `time_spent_seconds`, `attempt_count`, `round`, `mastery_achieved`, `experiment_group`.
6. Returns `correctCount`, `totalQuestions`, `knowledgeState`, `difficultyDiagnosis`, `interventionHistoryId`.

## TypeScript Layer

### `lib/aite/diagnosis.ts`

Constants and types mirroring SQL:

- `AITE_DIAGNOSIS_POLICY_VERSION = 'aite-diagnosis-v1'`
- `AITE_SELECTION_POLICY_VERSION = 'aite-selection-v1'`
- `DIAGNOSIS_ACCURACY_THRESHOLD = 0.8`
- `DIFFICULTY_TYPES = ['conceptual', 'recall', 'visualization', 'procedural', 'programming', 'application']`
- `DIFFICULTY_INTERVENTION_MAP` (same 6 rules as SQL)
- Interfaces: `AiteDifficultyDiagnosis`, `AiteRuleSelection`, `InterventionHistoryEntry`, `AiteDiagnosisAnalytics`
- Helpers: `isDifficultyType`, `isInterventionModality`, `difficultyLabel`, `interventionLabel`, `getPreferredModalities`, `selectRuleEligibleArms`, `buildRuleSelection`, `diagnoseDifficultyFromResponses`, `normalizeDiagnosis`, `normalizeRuleSelection`, `normalizeInterventionHistoryEntry`, `buildDiagnosisAnalytics`

`diagnoseDifficultyFromResponses` is the pure TS mirror of the SQL diagnosis logic (same threshold, tie-break, priority). `selectRuleEligibleArms` mirrors the SQL filtering: preferred arms → drop previous if >1 candidate → intersect available → fall back to preferred → fall back to all available.

### `lib/aite/diagnosis-server.ts`

`loadDiagnosisContext(admin, { userId, courseId, conceptId?, historyLimit? })` loads diagnosis, diagnoses list, intervention history, previous intervention, and builds rule selection via `buildRuleSelection`. Degrades gracefully if Phase 2 schema is missing.

### `lib/aite/engine.ts`

`runAiteDecision` accepts optional `allowedArms: InterventionModality[]`. When provided and non-empty, eligible arms are intersected with `allowedArms` (falls back to existing eligible list if intersection is empty).

### `lib/aite/types.ts`

`AiteDecision` extended with optional `diagnosis?: AiteDifficultyDiagnosis | null` and `ruleSelection?: AiteRuleSelection | null`.

### `lib/courses/types.ts`

Added `QuestionDifficultyType` union and optional `difficultyType?: QuestionDifficultyType` on `QuizQuestion`. `QuizQuestion` items in `lib/courses/phased-quizzes.ts` are all tagged with `difficultyType`.

## API Routes

### `GET /api/aite/diagnose`

Reads latest difficulty diagnosis, all diagnoses, intervention history, previous intervention, and rule selection for the verified user. Requires service-role config; degrades to empty payload in dev without it.

### `POST /api/aite/diagnose`

Recomputes and persists the deterministic difficulty diagnosis via `aite_diagnose_difficulty` RPC (service-role only). Returns the diagnosis plus full context.

### `POST /api/aite/recommend` (enriched)

Loads diagnosis + previous-intervention history before computing the decision. Builds `ruleSelection` via `buildRuleSelection` and passes `allowedArms` to `runAiteDecision`. Attaches `diagnosis` and `ruleSelection` to the returned `AiteDecision`. Preserves sticky replay semantics.

### `POST /api/aite/outcome` (enriched)

Returns `difficultyDiagnosis`, `interventionHistoryId`, `interventionHistory`, and `ruleSelection` alongside existing Phase 0/1 fields. Dev mode computes diagnosis locally via `diagnoseDifficultyFromResponses`.

### `GET /api/aite/knowledge` (enriched)

Returns `diagnosis`, `diagnoses`, `interventionHistory`, `previousIntervention`, `ruleSelection`, `diagnosisPolicyVersion`, `selectionPolicyVersion` alongside knowledge state and trigger.

### `GET /api/aite/analytics` (enriched)

Faculty-only. Returns `diagnosisAnalytics` via `buildDiagnosisAnalytics(diagnoses, history)` — difficulty counts, intervention effectiveness, assessment difficulty effects, recent history, and the correlational caveat.

## UI Integration

### `/learn` (app/learn/page.tsx)

`KnowledgePulseCard` now displays:
- Diagnosed difficulty category (label + accuracy + evidence count + errors)
- Previous intervention label
- Recorded outcome count, latest post-test score, and score change

AITE intervention delivery screen shows:
- Diagnosed difficulty with accuracy and evidence
- Rule-based selection explanation

### `/dashboard` (app/dashboard/page.tsx)

Each concept card shows the diagnosed difficulty category, accuracy, evidence count, and error count below the mastery bar.

### `AiteExperimentPanel` (components/faculty/AiteExperimentPanel.tsx)

New `DiagnosisHistorySection` shows:
- Diagnosed / no-deficit / insufficient-evidence counts
- Difficulty category distribution table
- Intervention effectiveness table (N, avg pre/post, avg change, mastery rate, avg time)
- Recent intervention history table (concept, intervention, diagnosis, pre/post score, score change, round, mastery)
- Correlational caveat

## Caveats

- Score improvement after an intervention is correlational and does not by itself prove causation; practice effects, item difficulty, and other learning activities can contribute.
- Diagnosis is deterministic from recorded responses + metadata; it does not use an LLM and should not be treated as a clinical diagnosis.
- `aite_module.py` remains reference/demo only, never production evidence.

## Migration

Phase 2 is applied to the Supabase project via:
- `aite_phase2_difficulty_diagnosis_and_history_tables`
- `aite_phase2_diagnosis_rpcs`
- `aite_phase2_rule_selection_and_outcome_history`
- `aite_phase2_harden_table_privileges` (revokes residual `TRUNCATE`/`REFERENCES`/`TRIGGER` grants; enforces append-only `aite_intervention_history` grants)

For a fresh environment, apply the Phase 2 section of `lib/db/schema.sql` in the Supabase SQL Editor or via Supabase MCP `apply_migration`. Verify RLS policies, grants, and function privileges with rolled-back SQL smoke tests before enabling production traffic.
