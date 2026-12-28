# AURA — Finalized Database Schema & Sync Specification (Phase 2)

> **Status:** Finalized & Approved for Implementation (`2026-12-21`)
> **Alignment:** Strictly implements `projectdetails (1).md` §§2.3–2.4, 4–14, 17, 19.
> **Isolation Strategy:** Dedicated PostgreSQL schema **`aura`** — zero collision with existing `public` tables (`public.users`, `public.documents`, `public.analysis_reports`, etc.) or the archived `partail-build` tables (`public.profiles`, `public.aite_*`).

---

## 1. Live Supabase Audit Findings (Verified Read-Only)

- **`pgvector`:** Available (`vector 0.8.2`, not yet installed). Enabled by migration `0001`.
- **Existing `public` tables (untouched):** `aite_*`, `analytics_daily`, `analysis_reports`, `case_analyses`, `comparison_analyses`, `concept_*`, `course_progress`, `documents`, `lab_submissions`, `module_progress`, `profiles`, `quiz_attempts`, `quiz_item_responses`, `users`.
- **Why schema `aura`:** Prevents collisions with `public.users` and keeps `partail-build` completely intact. Add `aura` to **Supabase Dashboard → Settings → API → Exposed schemas** when accessing through Supabase JS/PostgREST.

---

## 2. Entity Groups & Migrations

| Migration | Contents |
| :--- | :--- |
| `supabase/migrations/202612210001_aura_extensions_and_identity.sql` | `vector` extension, `aura` schema, `users`, `roles`, `role_assignments`, `identity_mappings`, `role_audit_log`, `courses`, `course_memberships`, `faculty_assignments`, `updated_at` trigger helper. |
| `supabase/migrations/202612210002_aura_curriculum_and_assessment.sql` | `chapters`, `concepts`, `concept_prerequisites`, `learning_objectives`, `learning_resources` (pgvector), `assessments` (5 exact categories), `question_bank` (pgvector, private `correct_answer`), `question_concept_map`, `assessment_questions`, `programming_test_cases` (`is_private`). |
| `supabase/migrations/202612210003_aura_evidence_mastery_playlist_aite.sql` | `assessment_attempts`, `question_responses` (skipped ≠ wrong, confidence, hints), `code_submissions` (retention `expires_at`), `hint_usage_logs`, `learning_activity_logs`, `mastery_model_versions`, `learner_concept_mastery`, `mastery_evidence`, `mastery_history`, `learning_sessions`, `playlist_instances`, `playlist_activities`, `playlist_transitions`, `aite_model_versions`, `aite_interventions` (10 exact categories), `aite_decisions`, `aite_outcomes`, `aite_eligibility_logs`, `aite_linucb_state`, `revision_schedules` (Day 1/3/5/7/14), `revision_attempts`, `notifications`, `announcements`, `graph_outbox`, `system_audit_logs`. |
| `supabase/migrations/202612210004_aura_rls_indexes_and_views.sql` | Minimal grants, strict RLS policies using `aura.current_user_id()`, append-only `REVOKE UPDATE, DELETE` locks, indexes, and 4 course-scoped faculty analytics views. |
| `supabase/migrations/202612210005_aura_seed_reference_and_dsa_chapters.sql` | Idempotent seed for roles, course `dsa-101`, exactly **10 DSA chapters**, **10 interactive tool categories** (`aite_interventions`), baseline `mastery_model_versions` (`bayes-v1-proposed`), and `aite_model_versions` (`aite-linucb-v1`). |

---

## 3. NextAuth.js → Supabase Identity Mapping (§2.4 & §17.1)

Because NextAuth.js sessions are **not** automatically Supabase Auth JWTs:
1. Every authenticated user has a canonical row in `aura.users` (`id UUID PRIMARY KEY`), linked via `aura.identity_mappings` (`provider`, `provider_account_id`, `user_id`) for `credentials`, `google`, and `github`.
2. Next.js BFF API routes verify the NextAuth session server-side, look up `aura.users.id` and active roles from `aura.role_assignments`, and execute privileged writes via the **server-only** Supabase `service_role` client.
3. For RLS enforcement when executing user-scoped SQL/RPCs, the server sets transaction-local context `SET LOCAL app.current_user_id = '<uuid>';` (or passes a signed JWT claim `app_user_id`), read by `aura.current_user_id()`.
4. Browser roles (`anon`, `authenticated`) receive **zero direct write access** to `aura` tables and **zero read access** to `aura.users.password_hash`, `aura.question_bank.correct_answer`, or `aura.programming_test_cases` where `is_private = true`.

---

## 4. Neo4j AuraDB Free LPG Schema & Outbox Sync (§6, §14.3)

### Node Labels & Constraints
```cypher
CREATE CONSTRAINT course_id IF NOT EXISTS FOR (n:Course) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT chapter_id IF NOT EXISTS FOR (n:Chapter) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT concept_id IF NOT EXISTS FOR (n:Concept) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT objective_id IF NOT EXISTS FOR (n:LearningObjective) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT resource_id IF NOT EXISTS FOR (n:LearningResource) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT assessment_id IF NOT EXISTS FOR (n:Assessment) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT question_id IF NOT EXISTS FOR (n:Question) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT intervention_id IF NOT EXISTS FOR (n:Intervention) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT learner_id IF NOT EXISTS FOR (n:Learner) REQUIRE n.id IS UNIQUE;
```

### Relationship Types
- `(Course)-[:CONTAINS]->(Chapter)` and `(Chapter)-[:CONTAINS]->(Concept)`
- `(Concept)-[:HAS_OBJECTIVE]->(LearningObjective)`
- `(Concept)-[:PREREQUISITE_OF {weight, rationale}]->(Concept)`
- `(Concept)-[:HAS_RESOURCE]->(LearningResource)`
- `(Assessment)-[:ASSESSES]->(Concept)` and `(Question)-[:ASSESSES]->(Concept)`
- `(Concept)-[:HAS_INTERVENTION]->(Intervention)`
- `(Learner)-[:ATTEMPTED]->(Assessment|Question)` (reference only; PG owns records)
- `(Learner)-[:HAS_MASTERY {prob, status, model_version, updated_at}]->(Concept)` (read-replica projection only)

### Transactional Outbox Reconciliation
1. Any curriculum/prerequisite write in Next.js writes both the normalized `aura.*` table **and** a row in `aura.graph_outbox` (`status = 'pending'`) inside the **same PostgreSQL transaction**.
2. A lightweight idempotent worker reads `WHERE status = 'pending' ORDER BY id LIMIT 100`, executes `MERGE` Cypher against Neo4j AuraDB Free using shared stable IDs, and marks rows `synced` (or increments `attempts` + `last_error` up to retry cap → `failed`).
3. **Outage behaviour:** If Neo4j AuraDB Free is paused/unreachable, `aura.graph_outbox` buffers safely and the Diagnostic Engine queries `aura.concept_prerequisites` directly from PostgreSQL.

---

## 5. Retention, Deletion & Free-Tier Backup Rules

| Data Class | Policy |
| :--- | :--- |
| `aura.code_submissions.source_code` | Null out after `expires_at` (default 90 days post-pilot); retain pass/fail scores and timings. |
| `aura.learning_activity_logs` & `aura.system_audit_logs` | Purge rows older than 180 days (keep aggregate analytics). |
| Append-only research logs (`aite_decisions`, `aite_outcomes`, `aite_eligibility_logs`, `mastery_evidence`, `mastery_history`) | `UPDATE`/`DELETE` revoked from all roles; export anonymized before any account purge. |
| Account deletion | Delete/anonymize PII (`aura.users.email`, `display_name`, `avatar_url`, `password_hash`), clear `identity_mappings` & `notifications`. |
| Backup & Restore (free-tier) | Scheduled `pg_dump --schema=aura` logical export + Neo4j Cypher node/edge export to separate access-controlled storage; restore test mandatory before pilot (target RPO ≤ 24h, RTO ≤ 8h where free tier permits). |
