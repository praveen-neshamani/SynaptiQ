-- =====================================================================
-- AURA Migration 0003: Learning Evidence, Mastery, Playlist, AITE,
-- Revision, Notifications, Outbox & Audit Logs
-- Depends on: 0001 (identity & courses), 0002 (curriculum & assessment)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Learning Evidence
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS aura.assessment_attempts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  assessment_id   TEXT NOT NULL REFERENCES aura.assessments(id) ON DELETE RESTRICT,
  concept_id      TEXT REFERENCES aura.concepts(id) ON DELETE SET NULL,
  phase           TEXT CHECK (phase IN ('pre', 'post', 'confirmation', 'revision', 'practice', 'diagnostic')),
  status          TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'submitted', 'abandoned', 'expired')),
  score           NUMERIC(5,4) CHECK (score IS NULL OR (score BETWEEN 0 AND 1)),
  answered_count  INT NOT NULL DEFAULT 0 CHECK (answered_count >= 0),
  skipped_count   INT NOT NULL DEFAULT 0 CHECK (skipped_count >= 0),
  total_questions INT NOT NULL DEFAULT 0 CHECK (total_questions >= 0),
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at    TIMESTAMPTZ,
  expires_at      TIMESTAMPTZ,
  metadata        JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aura.question_responses (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id         UUID NOT NULL REFERENCES aura.assessment_attempts(id) ON DELETE CASCADE,
  user_id            UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  question_id        TEXT NOT NULL REFERENCES aura.question_bank(id) ON DELETE RESTRICT,
  concept_id         TEXT REFERENCES aura.concepts(id) ON DELETE SET NULL,
  status             TEXT NOT NULL CHECK (status IN ('answered', 'skipped')),
  submitted_answer   JSONB,
  is_correct         BOOLEAN,                -- NULL when skipped (skipped != incorrect)
  confidence_pre     NUMERIC(4,3) CHECK (confidence_pre IS NULL OR (confidence_pre BETWEEN 0 AND 1)),
  response_time_ms   INT CHECK (response_time_ms IS NULL OR response_time_ms >= 0),
  hints_nudge_count  INT NOT NULL DEFAULT 0 CHECK (hints_nudge_count >= 0),
  hints_reveal_count INT NOT NULL DEFAULT 0 CHECK (hints_reveal_count >= 0),
  semantic_eval      JSONB,                  -- rubric-grounded LLM evaluation payload
  idempotency_key    TEXT UNIQUE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (status = 'skipped' AND is_correct IS NULL) OR
    (status = 'answered' AND is_correct IS NOT NULL)
  ),
  UNIQUE (attempt_id, question_id)
);

CREATE TABLE IF NOT EXISTS aura.code_submissions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id         UUID REFERENCES aura.assessment_attempts(id) ON DELETE SET NULL,
  response_id        UUID REFERENCES aura.question_responses(id) ON DELETE SET NULL,
  user_id            UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  question_id        TEXT NOT NULL REFERENCES aura.question_bank(id) ON DELETE RESTRICT,
  language           TEXT NOT NULL CHECK (language IN ('python', 'java', 'c', 'cpp')),
  source_code        TEXT,                   -- nulled out after expires_at per retention policy
  execution_status   TEXT NOT NULL CHECK (execution_status IN (
                       'queued', 'running', 'passed', 'failed',
                       'compile_error', 'runtime_error', 'time_limit_exceeded', 'error'
                     )),
  public_results     JSONB NOT NULL DEFAULT '[]'::JSONB,
  private_pass_count INT NOT NULL DEFAULT 0 CHECK (private_pass_count >= 0),
  private_total      INT NOT NULL DEFAULT 0 CHECK (private_total >= 0),
  runtime_ms         INT CHECK (runtime_ms IS NULL OR runtime_ms >= 0),
  memory_kb          INT CHECK (memory_kb IS NULL OR memory_kb >= 0),
  stderr_summary     TEXT,
  idempotency_key    TEXT UNIQUE,
  expires_at         TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '90 days'),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aura.hint_usage_logs (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  attempt_id  UUID REFERENCES aura.assessment_attempts(id) ON DELETE SET NULL,
  question_id TEXT REFERENCES aura.question_bank(id) ON DELETE SET NULL,
  concept_id  TEXT REFERENCES aura.concepts(id) ON DELETE SET NULL,
  hint_level  INT NOT NULL CHECK (hint_level >= 1),
  hint_kind   TEXT NOT NULL CHECK (hint_kind IN ('nudge', 'reveal')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aura.learning_activity_logs (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  course_id   TEXT REFERENCES aura.courses(id) ON DELETE SET NULL,
  concept_id  TEXT REFERENCES aura.concepts(id) ON DELETE SET NULL,
  resource_id TEXT REFERENCES aura.learning_resources(id) ON DELETE SET NULL,
  event_type  TEXT NOT NULL,                 -- e.g. 'resource_opened', 'video_segment_done', 'tool_completed' (never mastery!)
  duration_ms INT CHECK (duration_ms IS NULL OR duration_ms >= 0),
  payload     JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 2. Mastery Estimator (Probabilistic / Bayesian)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS aura.mastery_model_versions (
  version          TEXT PRIMARY KEY,         -- e.g. 'bayes-v1-proposed'
  description      TEXT NOT NULL,
  parameters       JSONB NOT NULL,           -- priors, likelihoods, difficulty weights, hint lambda_h, decay p_inf/lambda
  mastery_eligible NUMERIC(4,3) NOT NULL DEFAULT 0.850 CHECK (mastery_eligible BETWEEN 0.5 AND 1.0),
  is_active        BOOLEAN NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aura.learner_concept_mastery (
  user_id             UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  concept_id          TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  mastery_prob        NUMERIC(6,5) NOT NULL DEFAULT 0.20000 CHECK (mastery_prob BETWEEN 0 AND 1),
  status              TEXT NOT NULL DEFAULT 'unseen' CHECK (status IN (
                        'unseen', 'learning', 'eligible_for_confirmation',
                        'confirmed', 'needs_revision'
                      )),
  evidence_count      INT NOT NULL DEFAULT 0 CHECK (evidence_count >= 0),
  model_version       TEXT NOT NULL REFERENCES aura.mastery_model_versions(version) ON DELETE RESTRICT,
  last_evidence_at    TIMESTAMPTZ,
  confirmed_at        TIMESTAMPTZ,
  next_revision_at    TIMESTAMPTZ,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, concept_id)
);

-- Append-only deduplicated evidence ledger (prevents double-counting)
CREATE TABLE IF NOT EXISTS aura.mastery_evidence (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  concept_id      TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  source_type     TEXT NOT NULL CHECK (source_type IN (
                    'question_response', 'code_submission', 'semantic_eval',
                    'confirmation_assessment', 'revision_attempt', 'decay_update'
                  )),
  source_id       TEXT NOT NULL,
  evidence_weight NUMERIC(6,4) NOT NULL CHECK (evidence_weight >= 0),
  direction       TEXT NOT NULL CHECK (direction IN ('positive', 'negative', 'neutral')),
  prior_prob      NUMERIC(6,5) NOT NULL CHECK (prior_prob BETWEEN 0 AND 1),
  posterior_prob  NUMERIC(6,5) NOT NULL CHECK (posterior_prob BETWEEN 0 AND 1),
  model_version   TEXT NOT NULL REFERENCES aura.mastery_model_versions(version) ON DELETE RESTRICT,
  details         JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source_type, source_id, concept_id)
);

-- Append-only mastery trajectory history
CREATE TABLE IF NOT EXISTS aura.mastery_history (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id        UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  concept_id     TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  mastery_prob   NUMERIC(6,5) NOT NULL CHECK (mastery_prob BETWEEN 0 AND 1),
  status         TEXT NOT NULL CHECK (status IN (
                   'unseen', 'learning', 'eligible_for_confirmation',
                   'confirmed', 'needs_revision'
                 )),
  trigger_reason TEXT NOT NULL,
  evidence_id    BIGINT REFERENCES aura.mastery_evidence(id) ON DELETE SET NULL,
  model_version  TEXT NOT NULL REFERENCES aura.mastery_model_versions(version) ON DELETE RESTRICT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 3. Adaptive Learning Playlist & State Transitions
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS aura.learning_sessions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  course_id       TEXT NOT NULL REFERENCES aura.courses(id) ON DELETE CASCADE,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed', 'abandoned')),
  turns_completed INT NOT NULL DEFAULT 0 CHECK (turns_completed >= 0),
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at        TIMESTAMPTZ,
  context         JSONB NOT NULL DEFAULT '{}'::JSONB,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aura.playlist_instances (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id         UUID REFERENCES aura.learning_sessions(id) ON DELETE SET NULL,
  user_id            UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  course_id          TEXT NOT NULL REFERENCES aura.courses(id) ON DELETE CASCADE,
  target_concept_id  TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  current_concept_id TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN (
                       'active', 'awaiting_confirmation', 'completed',
                       'escalated', 'paused'
                     )),
  rounds_used        INT NOT NULL DEFAULT 0 CHECK (rounds_used >= 0),
  resume_state       JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aura.playlist_activities (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  playlist_id   UUID NOT NULL REFERENCES aura.playlist_instances(id) ON DELETE CASCADE,
  concept_id    TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  activity_type TEXT NOT NULL CHECK (activity_type IN (
                  'video', 'assessment', 'intervention',
                  'prerequisite_remediation', 'confirmation', 'revision'
                )),
  resource_id   TEXT REFERENCES aura.learning_resources(id) ON DELETE SET NULL,
  assessment_id TEXT REFERENCES aura.assessments(id) ON DELETE SET NULL,
  seq_order     INT NOT NULL CHECK (seq_order > 0),
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'completed', 'skipped')),
  started_at    TIMESTAMPTZ,
  completed_at  TIMESTAMPTZ,
  metadata      JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (playlist_id, seq_order)
);

CREATE TABLE IF NOT EXISTS aura.playlist_transitions (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  playlist_id      UUID NOT NULL REFERENCES aura.playlist_instances(id) ON DELETE CASCADE,
  from_activity_id UUID REFERENCES aura.playlist_activities(id) ON DELETE SET NULL,
  to_activity_id   UUID REFERENCES aura.playlist_activities(id) ON DELETE SET NULL,
  diagnosis_result TEXT CHECK (diagnosis_result IN (
                     'prerequisite_gap', 'target_concept_difficulty', 'inconclusive'
                   )),
  reason           TEXT NOT NULL,
  mastery_snapshot NUMERIC(6,5) CHECK (mastery_snapshot IS NULL OR (mastery_snapshot BETWEEN 0 AND 1)),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 4. AITE (4-Stage Pipeline, Tier 0/1/2 LinUCB, Guardrails)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS aura.aite_model_versions (
  version                TEXT PRIMARY KEY,   -- e.g. 'aite-linucb-v1'
  algorithm              TEXT NOT NULL CHECK (algorithm IN ('deterministic', 'eps_greedy', 'linucb')),
  alpha                  NUMERIC(5,3) NOT NULL DEFAULT 0.500 CHECK (alpha >= 0),
  warmup_obs             INT NOT NULL DEFAULT 20 CHECK (warmup_obs >= 0),
  discount_gamma         NUMERIC(5,4) NOT NULL DEFAULT 0.9900 CHECK (discount_gamma > 0 AND discount_gamma <= 1),
  cooldown_turns         INT NOT NULL DEFAULT 2 CHECK (cooldown_turns >= 0),
  max_consecutive_passive INT NOT NULL DEFAULT 2 CHECK (max_consecutive_passive >= 1),
  tie_epsilon            NUMERIC(6,5) NOT NULL DEFAULT 0.00500 CHECK (tie_epsilon >= 0),
  parameters             JSONB NOT NULL DEFAULT '{}'::JSONB,
  is_active              BOOLEAN NOT NULL DEFAULT false,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Exactly 10 interactive tool categories (§12)
CREATE TABLE IF NOT EXISTS aura.aite_interventions (
  arm_id           TEXT PRIMARY KEY CHECK (arm_id IN (
                     'simulator', 'flashcards', 'ai_tutor', 'game',
                     'tracer', 'solved_example', 'code_debug_complete',
                     'podcast', 'text_learning', 'feynman'
                   )),
  display_name     TEXT NOT NULL,
  description      TEXT NOT NULL,
  is_passive       BOOLEAN NOT NULL DEFAULT false,
  min_mastery      NUMERIC(4,3) NOT NULL DEFAULT 0.000 CHECK (min_mastery BETWEEN 0 AND 1),
  max_mastery      NUMERIC(4,3) CHECK (max_mastery IS NULL OR (max_mastery BETWEEN 0 AND 1)),
  requires_code    BOOLEAN NOT NULL DEFAULT false,
  requires_audio   BOOLEAN NOT NULL DEFAULT false,
  requires_mic     BOOLEAN NOT NULL DEFAULT false,
  eligibility_spec JSONB NOT NULL DEFAULT '{}'::JSONB,
  is_active        BOOLEAN NOT NULL DEFAULT true,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Append-only AITE decision log (IPS / DR evaluation ready)
CREATE TABLE IF NOT EXISTS aura.aite_decisions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  concept_id      TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  playlist_id     UUID REFERENCES aura.playlist_instances(id) ON DELETE SET NULL,
  session_id      UUID REFERENCES aura.learning_sessions(id) ON DELETE SET NULL,
  model_version   TEXT NOT NULL REFERENCES aura.aite_model_versions(version) ON DELETE RESTRICT,
  routing_mode    TEXT NOT NULL CHECK (routing_mode IN (
                    'deterministic_tier0', 'eps_greedy_tier1', 'linucb_tier2',
                    'fallback', 'mastery_band_override'
                  )),
  session_turn    INT NOT NULL DEFAULT 1 CHECK (session_turn >= 1),
  context_x       JSONB NOT NULL,            -- feature vector snapshot
  eligible_arms   TEXT[] NOT NULL CHECK (cardinality(eligible_arms) > 0),
  chosen_arm      TEXT NOT NULL REFERENCES aura.aite_interventions(arm_id) ON DELETE RESTRICT,
  resource_id     TEXT REFERENCES aura.learning_resources(id) ON DELETE SET NULL,
  propensity      NUMERIC(8,6) NOT NULL CHECK (propensity > 0 AND propensity <= 1),
  ucb_scores      JSONB,
  idempotency_key TEXT UNIQUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Append-only AITE outcome log
CREATE TABLE IF NOT EXISTS aura.aite_outcomes (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_id      UUID NOT NULL REFERENCES aura.aite_decisions(id) ON DELETE RESTRICT,
  user_id          UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  concept_id       TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  outcome_type     TEXT NOT NULL CHECK (outcome_type IN ('immediate', 'delayed', 'abandoned', 'rapid_skip')),
  pre_mastery      NUMERIC(6,5) CHECK (pre_mastery IS NULL OR (pre_mastery BETWEEN 0 AND 1)),
  post_mastery     NUMERIC(6,5) CHECK (post_mastery IS NULL OR (post_mastery BETWEEN 0 AND 1)),
  reward           NUMERIC(6,4) NOT NULL,    -- delta mastery / accuracy gain minus small skip/abandon penalty
  attempt_id       UUID REFERENCES aura.assessment_attempts(id) ON DELETE SET NULL,
  passed_threshold BOOLEAN,
  idempotency_key  TEXT UNIQUE,
  details          JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Append-only deterministic eligibility & veto audit log
CREATE TABLE IF NOT EXISTS aura.aite_eligibility_logs (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  decision_id UUID REFERENCES aura.aite_decisions(id) ON DELETE SET NULL,
  user_id     UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  concept_id  TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  arm_id      TEXT NOT NULL REFERENCES aura.aite_interventions(arm_id) ON DELETE RESTRICT,
  is_eligible BOOLEAN NOT NULL,
  veto_reason TEXT,
  context     JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Mutable LinUCB matrix state per (model_version, concept_id, arm_id)
CREATE TABLE IF NOT EXISTS aura.aite_linucb_state (
  model_version TEXT NOT NULL REFERENCES aura.aite_model_versions(version) ON DELETE CASCADE,
  concept_id    TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  arm_id        TEXT NOT NULL REFERENCES aura.aite_interventions(arm_id) ON DELETE RESTRICT,
  obs_count     INT NOT NULL DEFAULT 0 CHECK (obs_count >= 0),
  reward_sum    NUMERIC(12,6) NOT NULL DEFAULT 0,
  a_matrix      JSONB NOT NULL,              -- d x d matrix (identity initialized)
  b_vector      JSONB NOT NULL,              -- d-length vector (zero initialized)
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (model_version, concept_id, arm_id)
);

-- ---------------------------------------------------------------------
-- 5. Spaced Revision (Day 1, 3, 5, 7, 14) & Notifications
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS aura.revision_schedules (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  concept_id   TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  interval_day INT NOT NULL CHECK (interval_day IN (1, 3, 5, 7, 14)),
  due_at       TIMESTAMPTZ NOT NULL,
  status       TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'due', 'completed', 'missed', 'cancelled')),
  completed_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aura.revision_attempts (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id    UUID NOT NULL REFERENCES aura.revision_schedules(id) ON DELETE CASCADE,
  user_id        UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  attempt_id     UUID REFERENCES aura.assessment_attempts(id) ON DELETE SET NULL,
  score          NUMERIC(5,4) CHECK (score IS NULL OR (score BETWEEN 0 AND 1)),
  passed         BOOLEAN NOT NULL,
  next_action    TEXT NOT NULL CHECK (next_action IN ('advance_interval', 'return_to_remediation')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aura.notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES aura.users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('revision_due', 'confirmation_ready', 'announcement', 'escalation', 'system')),
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  link_url   TEXT,
  is_read    BOOLEAN NOT NULL DEFAULT false,
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aura.announcements (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id  TEXT NOT NULL REFERENCES aura.courses(id) ON DELETE CASCADE,
  author_id  UUID REFERENCES aura.users(id) ON DELETE SET NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  is_pinned  BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- 6. Transactional Outbox (PG -> Neo4j AuraDB Free) & System Audit Log
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS aura.graph_outbox (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  aggregate_type TEXT NOT NULL,              -- e.g. 'Concept', 'ConceptPrerequisite', 'LearningResource'
  aggregate_id   TEXT NOT NULL,
  operation      TEXT NOT NULL CHECK (operation IN ('UPSERT', 'DELETE')),
  payload        JSONB NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'synced', 'failed')),
  attempts       INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error     TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  synced_at      TIMESTAMPTZ
);

-- Append-only system & admin audit trail
CREATE TABLE IF NOT EXISTS aura.system_audit_logs (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id       UUID REFERENCES aura.users(id) ON DELETE SET NULL,
  action         TEXT NOT NULL,
  entity_type    TEXT NOT NULL,
  entity_id      TEXT,
  correlation_id TEXT,
  metadata       JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Updated-At Triggers for Mutable Tables
-- ---------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_aura_attempts_updated_at ON aura.assessment_attempts;
CREATE TRIGGER trg_aura_attempts_updated_at
  BEFORE UPDATE ON aura.assessment_attempts FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();

DROP TRIGGER IF EXISTS trg_aura_mastery_updated_at ON aura.learner_concept_mastery;
CREATE TRIGGER trg_aura_mastery_updated_at
  BEFORE UPDATE ON aura.learner_concept_mastery FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();

DROP TRIGGER IF EXISTS trg_aura_sessions_updated_at ON aura.learning_sessions;
CREATE TRIGGER trg_aura_sessions_updated_at
  BEFORE UPDATE ON aura.learning_sessions FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();

DROP TRIGGER IF EXISTS trg_aura_playlists_updated_at ON aura.playlist_instances;
CREATE TRIGGER trg_aura_playlists_updated_at
  BEFORE UPDATE ON aura.playlist_instances FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();

DROP TRIGGER IF EXISTS trg_aura_linucb_updated_at ON aura.aite_linucb_state;
CREATE TRIGGER trg_aura_linucb_updated_at
  BEFORE UPDATE ON aura.aite_linucb_state FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();

DROP TRIGGER IF EXISTS trg_aura_revisions_updated_at ON aura.revision_schedules;
CREATE TRIGGER trg_aura_revisions_updated_at
  BEFORE UPDATE ON aura.revision_schedules FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();

DROP TRIGGER IF EXISTS trg_aura_announcements_updated_at ON aura.announcements;
CREATE TRIGGER trg_aura_announcements_updated_at
  BEFORE UPDATE ON aura.announcements FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();
