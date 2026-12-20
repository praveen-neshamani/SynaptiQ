-- ====================================================================
-- SynaptiQ LMS -- Supabase PostgreSQL Schema & Security Rules
-- Run this script in the Supabase SQL Editor to initialize all tables
-- ====================================================================

-- 1. Profiles Table (extends auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id            UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email         TEXT NOT NULL,
  display_name  TEXT,
  avatar_url    TEXT,
  role          TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'faculty', 'admin')),
  preferences   JSONB DEFAULT '{
    "theme": "light",
    "codeLabFontSize": 14,
    "codeLabTabSize": 2
  }'::jsonb,
  created_at    TIMESTAMPTZ DEFAULT now(),
  last_login_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Course Progress Table
CREATE TABLE IF NOT EXISTS public.course_progress (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id           UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id         TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'completed')),
  modules_completed INT DEFAULT 0,
  total_modules     INT DEFAULT 0,
  overall_score     NUMERIC(5,2) DEFAULT 0,
  started_at        TIMESTAMPTZ,
  completed_at      TIMESTAMPTZ,
  last_accessed_at  TIMESTAMPTZ DEFAULT now(),
  UNIQUE (user_id, course_id)
);

-- 3. Module Progress Table
CREATE TABLE IF NOT EXISTS public.module_progress (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id       TEXT NOT NULL,
  module_id       TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('locked', 'available', 'in_progress', 'completed')),
  video_watched   BOOLEAN DEFAULT false,
  quiz_passed     BOOLEAN DEFAULT false,
  score           NUMERIC(5,2),
  completed_at    TIMESTAMPTZ,
  UNIQUE (user_id, course_id, module_id)
);

-- 4. Quiz Attempts Table
CREATE TABLE IF NOT EXISTS public.quiz_attempts (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id       TEXT NOT NULL,
  module_id       TEXT NOT NULL,
  questions       JSONB NOT NULL,
  score           NUMERIC(5,2) NOT NULL,
  total_questions INT NOT NULL,
  weak_concepts   TEXT[] DEFAULT '{}',
  attempted_at    TIMESTAMPTZ DEFAULT now()
);

-- 5. Lab Submissions Table (Code Lab interactive coding environment)
CREATE TABLE IF NOT EXISTS public.lab_submissions (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id           UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  challenge_id      TEXT NOT NULL,
  code              TEXT NOT NULL,
  language          TEXT NOT NULL DEFAULT 'javascript',
  passed            BOOLEAN NOT NULL,
  test_results      JSONB,
  execution_time_ms INT,
  submitted_at      TIMESTAMPTZ DEFAULT now()
);

-- 6. Daily Analytics Table
CREATE TABLE IF NOT EXISTS public.analytics_daily (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id            UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  date               DATE NOT NULL DEFAULT CURRENT_DATE,
  study_time_minutes INT DEFAULT 0,
  concepts_mastered  INT DEFAULT 0,
  quizzes_completed  INT DEFAULT 0,
  average_score      NUMERIC(5,2) DEFAULT 0,
  streak_days        INT DEFAULT 0,
  UNIQUE (user_id, date)
);

-- ====================================================================
-- Automated User Profile Creation Trigger
-- ====================================================================
-- SECURITY: New accounts ALWAYS start as students.
-- User-editable auth metadata (raw_user_meta_data->>'role') is NEVER trusted.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name, avatar_url, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'avatar_url',
    'student'
  )
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    display_name = COALESCE(EXCLUDED.display_name, public.profiles.display_name),
    last_login_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Backfill existing auth.users into public.profiles.
-- Existing profiles keep their role; all newly backfilled users start as students.
INSERT INTO public.profiles (id, email, display_name, avatar_url, role)
SELECT
  u.id,
  COALESCE(u.email, ''),
  COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(COALESCE(u.email, ''), '@', 1)),
  u.raw_user_meta_data->>'avatar_url',
  'student'
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

-- SECURITY: Users cannot promote themselves (or change anyone else's role) via the API.
-- Role changes are only permitted from the SQL Editor / service_role / postgres.
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role
     AND current_user NOT IN ('postgres', 'supabase_admin')
     AND COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Profile role can only be changed by an administrator';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS protect_profile_role ON public.profiles;
CREATE TRIGGER protect_profile_role
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_role_escalation();

-- SECURITY DEFINER helper avoids recursive RLS checks on public.profiles.
CREATE OR REPLACE FUNCTION public.is_faculty_or_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('faculty', 'admin')
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

-- To grant faculty access after running this script, run in the SQL Editor:
--   UPDATE public.profiles SET role = 'faculty' WHERE email = 'your-faculty@email.com';

-- ====================================================================
-- Row Level Security (RLS) Policies
-- ====================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.module_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lab_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_daily ENABLE ROW LEVEL SECURITY;

-- Profiles: users read & update their own, faculty can read all
DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
CREATE POLICY "Users read own profile" ON public.profiles FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Faculty read all profiles" ON public.profiles;
CREATE POLICY "Faculty read all profiles" ON public.profiles FOR SELECT USING (public.is_faculty_or_admin());

-- Course Progress
DROP POLICY IF EXISTS "Users read own course progress" ON public.course_progress;
CREATE POLICY "Users read own course progress" ON public.course_progress FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users write own course progress" ON public.course_progress;
CREATE POLICY "Users write own course progress" ON public.course_progress FOR ALL USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Faculty read all course progress" ON public.course_progress;
CREATE POLICY "Faculty read all course progress" ON public.course_progress FOR SELECT USING (public.is_faculty_or_admin());

-- Module Progress
DROP POLICY IF EXISTS "Users read own module progress" ON public.module_progress;
CREATE POLICY "Users read own module progress" ON public.module_progress FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users write own module progress" ON public.module_progress;
CREATE POLICY "Users write own module progress" ON public.module_progress FOR ALL USING (auth.uid() = user_id);

-- Quiz Attempts
DROP POLICY IF EXISTS "Users read own quiz attempts" ON public.quiz_attempts;
CREATE POLICY "Users read own quiz attempts" ON public.quiz_attempts FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own quiz attempts" ON public.quiz_attempts;
CREATE POLICY "Users insert own quiz attempts" ON public.quiz_attempts FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Faculty read all quiz attempts" ON public.quiz_attempts;
CREATE POLICY "Faculty read all quiz attempts" ON public.quiz_attempts FOR SELECT USING (public.is_faculty_or_admin());

-- Lab Submissions
DROP POLICY IF EXISTS "Users read own lab submissions" ON public.lab_submissions;
CREATE POLICY "Users read own lab submissions" ON public.lab_submissions FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own lab submissions" ON public.lab_submissions;
CREATE POLICY "Users insert own lab submissions" ON public.lab_submissions FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Daily Analytics
DROP POLICY IF EXISTS "Users read own analytics" ON public.analytics_daily;
CREATE POLICY "Users read own analytics" ON public.analytics_daily FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users write own analytics" ON public.analytics_daily;
CREATE POLICY "Users write own analytics" ON public.analytics_daily FOR ALL USING (auth.uid() = user_id);

-- ====================================================================
-- Performance Indexes
-- ====================================================================
CREATE INDEX IF NOT EXISTS idx_course_progress_user ON public.course_progress(user_id);
CREATE INDEX IF NOT EXISTS idx_module_progress_user ON public.module_progress(user_id, course_id);
CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user ON public.quiz_attempts(user_id, course_id);
CREATE INDEX IF NOT EXISTS idx_lab_submissions_user ON public.lab_submissions(user_id);
CREATE INDEX IF NOT EXISTS idx_analytics_daily_user_date ON public.analytics_daily(user_id, date);

-- ====================================================================
-- 7. AITE Phase 0: Server-Owned Episodes, Append-Only Event Log,
--    Pooled Bandit, Mastery State & Item-Level Evidence
-- ====================================================================
--
-- Research-integrity rules enforced here:
--   1. The client never supplies round, excluded arms, scores, or propensities.
--   2. All writes go through SECURITY DEFINER RPCs. Authenticated users can
--      only SELECT their own rows; direct INSERT/UPDATE/DELETE is revoked.
--   3. One active episode per (user, concept). An escalated episode is terminal
--      until faculty review; the automated loop cannot silently restart.
--   4. Observed immediate and delayed outcomes are stored separately from the
--      Beta pseudo-counts used by the selection policy.
--
-- Keep the SQL constants below in sync with lib/aite/engine.ts:
--   DEFAULT_BANDIT_EPSILON = 0.20
--   MAX_INTERVENTION_ROUNDS = 3
--   AITE_POLICY_VERSION / AITE_CATALOG_VERSION

-- Append-only audit log of every AITE decision, outcome, and resource event.
CREATE TABLE IF NOT EXISTS public.aite_events (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id          UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id        TEXT NOT NULL,
  concept_id       TEXT NOT NULL,
  event_type       TEXT NOT NULL DEFAULT 'decision' CHECK (event_type IN (
                     'decision', 'outcome', 'episode_started', 'resource_started',
                     'resource_completed', 'hint_requested', 'quiz_item_answered',
                     'trigger_fired', 'escalated'
                   )),
  experiment_group TEXT NOT NULL CHECK (experiment_group IN ('control', 'aite')),
  round            INT NOT NULL DEFAULT 0,
  quiz_phase       TEXT NOT NULL DEFAULT 'post' CHECK (quiz_phase IN ('pre', 'post', 'delayed')),
  eligible_arms    TEXT[] DEFAULT '{}',
  excluded_arms    TEXT[] DEFAULT '{}',
  chosen_arm       TEXT NOT NULL,
  propensity       NUMERIC(8,6) NOT NULL DEFAULT 1.0,
  pre_score        NUMERIC(5,4),
  post_score       NUMERIC(5,4),
  delayed_score    NUMERIC(5,4),
  reward           NUMERIC(5,4),
  mastery_achieved BOOLEAN DEFAULT false,
  decision_event_id BIGINT REFERENCES public.aite_events(id) ON DELETE SET NULL,
  submission_id    TEXT,
  created_at       TIMESTAMPTZ DEFAULT now()
);

-- Backfill Phase 0 columns for databases created before this update.
ALTER TABLE public.aite_events ADD COLUMN IF NOT EXISTS decision_event_id BIGINT REFERENCES public.aite_events(id) ON DELETE SET NULL;
ALTER TABLE public.aite_events ADD COLUMN IF NOT EXISTS submission_id TEXT;
ALTER TABLE public.aite_events ADD COLUMN IF NOT EXISTS episode_id BIGINT;
ALTER TABLE public.aite_events ADD COLUMN IF NOT EXISTS policy_version TEXT;
ALTER TABLE public.aite_events ADD COLUMN IF NOT EXISTS catalog_version TEXT;
ALTER TABLE public.aite_events ADD COLUMN IF NOT EXISTS assignment_probability NUMERIC(6,5);
ALTER TABLE public.aite_events ADD COLUMN IF NOT EXISTS resource_id TEXT;
ALTER TABLE public.aite_events ADD COLUMN IF NOT EXISTS item_id TEXT;
ALTER TABLE public.aite_events ADD COLUMN IF NOT EXISTS response_time_ms INT;
ALTER TABLE public.aite_events ADD COLUMN IF NOT EXISTS hint_level INT;
ALTER TABLE public.aite_events ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

-- One outcome per quiz submission and one outcome per decision event (prevents double counting).
CREATE UNIQUE INDEX IF NOT EXISTS idx_aite_events_submission_id ON public.aite_events(submission_id) WHERE submission_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_aite_events_decision_event_id ON public.aite_events(decision_event_id) WHERE decision_event_id IS NOT NULL;
-- One decision per episode round (prevents duplicate decisions for the same round).
CREATE UNIQUE INDEX IF NOT EXISTS idx_aite_events_one_decision_per_episode_round
  ON public.aite_events(episode_id, round)
  WHERE event_type = 'decision' AND episode_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_aite_events_user_created
  ON public.aite_events(user_id, created_at DESC);

-- Server-owned stuck-concept episode. The server derives round and exclusions
-- from this row; the browser never sends them.
CREATE TABLE IF NOT EXISTS public.aite_episodes (
  id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id                 UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id               TEXT NOT NULL,
  concept_id              TEXT NOT NULL,
  experiment_group        TEXT NOT NULL CHECK (experiment_group IN ('control', 'aite')),
  assignment_probability  NUMERIC(6,5) NOT NULL DEFAULT 0.5,
  policy_version          TEXT NOT NULL DEFAULT 'aite-phase0-v1',
  catalog_version         TEXT NOT NULL DEFAULT 'catalog-2026-12-17',
  status                  TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'mastered', 'escalated', 'abandoned')),
  rounds_used             INT NOT NULL DEFAULT 0 CHECK (rounds_used >= 0),
  failed_arms             TEXT[] NOT NULL DEFAULT '{}',
  pre_score               NUMERIC(5,4),
  started_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at                TIMESTAMPTZ,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_aite_episodes_one_active
  ON public.aite_episodes(user_id, concept_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_aite_episodes_user_concept ON public.aite_episodes(user_id, concept_id);
CREATE INDEX IF NOT EXISTS idx_aite_episodes_status ON public.aite_episodes(status);

-- Add the episode foreign key after the episode table exists.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.aite_events'::regclass
      AND conname = 'aite_events_episode_id_fkey'
  ) THEN
    ALTER TABLE public.aite_events
      ADD CONSTRAINT aite_events_episode_id_fkey
      FOREIGN KEY (episode_id) REFERENCES public.aite_episodes(id) ON DELETE SET NULL;
  END IF;
END;
$$;

-- Server-owned catalog of intervention arms per concept. The decision RPC uses
-- this table (plus the universal fallback) to derive eligible arms; it never
-- trusts a caller-provided arm subset.
CREATE TABLE IF NOT EXISTS public.aite_catalog_arms (
  concept_id TEXT NOT NULL,
  arm        TEXT NOT NULL CHECK (arm IN ('video', 'simulation', 'visual_tracer', 'flashcards', 'compiler', 'ai_tutor')),
  PRIMARY KEY (concept_id, arm)
);

INSERT INTO public.aite_catalog_arms (concept_id, arm)
SELECT c.concept_id, a.arm
FROM unnest(ARRAY['bfs', 'dfs', 'bst', 'insertion_sort', 'max_min_heap']) AS c(concept_id)
CROSS JOIN unnest(ARRAY['video', 'simulation', 'visual_tracer', 'flashcards', 'compiler', 'ai_tutor']) AS a(arm)
ON CONFLICT (concept_id, arm) DO NOTHING;

-- Pooled per-concept bandit posteriors (shared across students in AITE).
-- alpha/beta drive selection; trials/successes are observed immediate outcomes;
-- delayed_trials/delayed_successes are observed retention outcomes. Keeping
-- these separate prevents pseudo-counts from being misreported as sample sizes.
CREATE TABLE IF NOT EXISTS public.concept_bandit_state (
  concept_id         TEXT NOT NULL,
  arm                TEXT NOT NULL,
  alpha              INT NOT NULL DEFAULT 1,
  beta               INT NOT NULL DEFAULT 1,
  pulls              INT NOT NULL DEFAULT 0,
  total_reward       NUMERIC(10,4) NOT NULL DEFAULT 0,
  trials             INT NOT NULL DEFAULT 0,
  successes          INT NOT NULL DEFAULT 0,
  delayed_trials     INT NOT NULL DEFAULT 0,
  delayed_successes  INT NOT NULL DEFAULT 0,
  updated_at         TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (concept_id, arm)
);

ALTER TABLE public.concept_bandit_state ADD COLUMN IF NOT EXISTS trials INT NOT NULL DEFAULT 0;
ALTER TABLE public.concept_bandit_state ADD COLUMN IF NOT EXISTS successes INT NOT NULL DEFAULT 0;
ALTER TABLE public.concept_bandit_state ADD COLUMN IF NOT EXISTS delayed_trials INT NOT NULL DEFAULT 0;
ALTER TABLE public.concept_bandit_state ADD COLUMN IF NOT EXISTS delayed_successes INT NOT NULL DEFAULT 0;

-- Best-effort backfill for pre-Phase-0 rows. `pulls` counted immediate outcomes,
-- so use it for trials and clamp successes to the observed immediate range.
-- Historical delayed outcomes cannot be separated retroactively; new delayed
-- outcomes are counted in delayed_trials/delayed_successes.
UPDATE public.concept_bandit_state
SET trials = GREATEST(pulls, 0),
    successes = LEAST(GREATEST(alpha - 1, 0), GREATEST(pulls, 0))
WHERE trials = 0 AND pulls > 0;

-- Individual learner concept state (outcome/read model, kept separate from
-- the future knowledge-tracing model).
CREATE TABLE IF NOT EXISTS public.concept_mastery (
  user_id              UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  concept_id           TEXT NOT NULL,
  course_id            TEXT DEFAULT 'tree-graph-traversals',
  last_arm             TEXT DEFAULT 'video',
  experiment_group     TEXT NOT NULL CHECK (experiment_group IN ('control', 'aite')),
  pre_score            NUMERIC(5,4),
  current_mastery      NUMERIC(5,4) DEFAULT 0,
  delayed_score        NUMERIC(5,4),
  delayed_due_at       TIMESTAMPTZ,
  rounds_used          INT DEFAULT 0,
  escalated_to_faculty BOOLEAN DEFAULT false,
  updated_at           TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (user_id, concept_id)
);

-- Item-level evidence for future knowledge tracing (BKT/logistic KT).
-- This is intentionally separate from the aggregate quiz score.
CREATE TABLE IF NOT EXISTS public.quiz_item_responses (
  id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  submission_id    TEXT NOT NULL,
  user_id          UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id        TEXT NOT NULL,
  concept_id       TEXT NOT NULL,
  phase            TEXT NOT NULL CHECK (phase IN ('pre', 'post', 'delayed')),
  item_id          TEXT NOT NULL,
  selected_index   INT,
  correct_index    INT,
  is_correct       BOOLEAN NOT NULL DEFAULT false,
  response_time_ms INT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (submission_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_quiz_item_responses_user_concept
  ON public.quiz_item_responses(user_id, concept_id, phase);
CREATE INDEX IF NOT EXISTS idx_quiz_item_responses_item
  ON public.quiz_item_responses(concept_id, phase, item_id);

-- Server-issued quiz attempts bind per-question answers to the server quiz bank.
-- Service-role only: the browser must never read attempts or answer records.
CREATE TABLE IF NOT EXISTS public.aite_quiz_attempts (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id              TEXT NOT NULL DEFAULT 'tree-graph-traversals',
  concept_id             TEXT NOT NULL,
  phase                  TEXT NOT NULL CHECK (phase IN ('pre', 'post', 'delayed')),
  question_ids           TEXT[] NOT NULL,
  answers                JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at             TIMESTAMPTZ NOT NULL,
  consumed_at            TIMESTAMPTZ,
  consumed_submission_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_aite_quiz_attempts_user_concept_phase
  ON public.aite_quiz_attempts(user_id, concept_id, phase, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_aite_quiz_attempts_one_active
  ON public.aite_quiz_attempts(user_id, concept_id, phase)
  WHERE consumed_at IS NULL;

-- --------------------------------------------------------------------
-- AITE Phase 1: Knowledge tracing (BKT-lite), prerequisite graph, and
-- prerequisite-aware trigger rules.
--
-- Keep these constants in sync with lib/aite/knowledge.ts:
--   p_init = 0.25, p_transit = 0.15, p_slip = 0.10, p_guess = 0.20
--   mastery threshold = 0.80, prerequisite threshold = 0.60
--   trigger ceiling = 0.95 (requires >= 3 opportunities)
--   model version = bkt-lite-v1, trigger policy = aite-trigger-v1
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.concept_knowledge_state (
  user_id        UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  concept_id     TEXT NOT NULL,
  course_id      TEXT NOT NULL DEFAULT 'tree-graph-traversals',
  p_know         NUMERIC(6,5) NOT NULL DEFAULT 0.25 CHECK (p_know >= 0 AND p_know <= 1),
  opportunities  INT NOT NULL DEFAULT 0 CHECK (opportunities >= 0),
  correct_count  INT NOT NULL DEFAULT 0 CHECK (correct_count >= 0),
  last_phase     TEXT CHECK (last_phase IN ('pre', 'post', 'delayed')),
  model_version  TEXT NOT NULL DEFAULT 'bkt-lite-v1',
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, concept_id)
);

CREATE TABLE IF NOT EXISTS public.concept_prerequisites (
  concept_id                 TEXT NOT NULL,
  prerequisite_concept_id    TEXT NOT NULL,
  course_id                  TEXT NOT NULL DEFAULT 'tree-graph-traversals',
  prerequisite_course_id     TEXT NOT NULL DEFAULT 'tree-graph-traversals',
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (concept_id, prerequisite_concept_id),
  CHECK (concept_id <> prerequisite_concept_id)
);

INSERT INTO public.concept_prerequisites (
  concept_id, prerequisite_concept_id, course_id, prerequisite_course_id
) VALUES
  ('bfs', 'fund_queue', 'tree-graph-traversals', 'tree-graph-traversals'),
  ('dfs', 'fund_stack', 'tree-graph-traversals', 'tree-graph-traversals'),
  ('bst', 'fund_tree', 'tree-graph-traversals', 'tree-graph-traversals'),
  ('max_min_heap', 'fund_tree', 'sorting-searching', 'tree-graph-traversals')
ON CONFLICT (concept_id, prerequisite_concept_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_concept_knowledge_state_concept
  ON public.concept_knowledge_state(concept_id, p_know);
CREATE INDEX IF NOT EXISTS idx_concept_prerequisites_target
  ON public.concept_prerequisites(concept_id);

-- --------------------------------------------------------------------
-- AITE Phase 2: Difficulty diagnosis, rule-based intervention selection,
-- and complete previous-intervention history.
--
-- Keep these constants in sync with lib/aite/diagnosis.ts:
--   diagnosis policy = aite-diagnosis-v1, selection policy = aite-selection-v1
--   deficit threshold = 0.80 accuracy with >= 1 incorrect response
--   category priority = conceptual, recall, visualization, procedural,
--                       programming, application
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.aite_difficulty_intervention_rules (
  difficulty_type TEXT PRIMARY KEY CHECK (
    difficulty_type IN ('conceptual', 'visualization', 'procedural', 'programming', 'recall', 'application')
  ),
  preferred_arms  TEXT[] NOT NULL CHECK (
    array_length(preferred_arms, 1) > 0
    AND preferred_arms <@ ARRAY['video', 'simulation', 'visual_tracer', 'flashcards', 'compiler', 'ai_tutor']::text[]
  ),
  policy_version  TEXT NOT NULL DEFAULT 'aite-selection-v1',
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.aite_difficulty_intervention_rules (difficulty_type, preferred_arms, policy_version)
VALUES
  ('conceptual',    ARRAY['ai_tutor', 'simulation'], 'aite-selection-v1'),
  ('visualization', ARRAY['visual_tracer', 'simulation'], 'aite-selection-v1'),
  ('procedural',    ARRAY['visual_tracer', 'flashcards'], 'aite-selection-v1'),
  ('programming',   ARRAY['compiler', 'ai_tutor'], 'aite-selection-v1'),
  ('recall',        ARRAY['flashcards', 'ai_tutor'], 'aite-selection-v1'),
  ('application',   ARRAY['compiler', 'simulation'], 'aite-selection-v1')
ON CONFLICT (difficulty_type) DO UPDATE SET
  preferred_arms = EXCLUDED.preferred_arms,
  policy_version = EXCLUDED.policy_version,
  updated_at = now();

-- Server-owned question metadata mapping each quiz item to its cognitive
-- difficulty category. Diagnosis never trusts client-supplied metadata.
CREATE TABLE IF NOT EXISTS public.aite_quiz_item_metadata (
  item_id         TEXT PRIMARY KEY,
  course_id       TEXT NOT NULL DEFAULT 'tree-graph-traversals',
  concept_id      TEXT NOT NULL,
  phase           TEXT NOT NULL CHECK (phase IN ('pre', 'post', 'delayed')),
  difficulty      TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
  difficulty_type TEXT NOT NULL CHECK (
    difficulty_type IN ('conceptual', 'visualization', 'procedural', 'programming', 'recall', 'application')
  ),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_aite_quiz_item_metadata_concept
  ON public.aite_quiz_item_metadata(concept_id, phase);

INSERT INTO public.aite_quiz_item_metadata (item_id, concept_id, phase, difficulty, difficulty_type)
VALUES
  ('bfs-pre-1', 'bfs', 'pre', 'easy', 'conceptual'),
  ('bfs-pre-2', 'bfs', 'pre', 'easy', 'conceptual'),
  ('bfs-pre-3', 'bfs', 'pre', 'medium', 'recall'),
  ('bfs-post-1', 'bfs', 'post', 'easy', 'visualization'),
  ('bfs-post-2', 'bfs', 'post', 'medium', 'conceptual'),
  ('bfs-post-3', 'bfs', 'post', 'medium', 'application'),
  ('bfs-del-1', 'bfs', 'delayed', 'medium', 'application'),
  ('bfs-del-2', 'bfs', 'delayed', 'hard', 'application'),
  ('bfs-del-3', 'bfs', 'delayed', 'easy', 'procedural'),
  ('dfs-pre-1', 'dfs', 'pre', 'easy', 'conceptual'),
  ('dfs-pre-2', 'dfs', 'pre', 'easy', 'programming'),
  ('dfs-pre-3', 'dfs', 'pre', 'medium', 'recall'),
  ('dfs-post-1', 'dfs', 'post', 'easy', 'visualization'),
  ('dfs-post-2', 'dfs', 'post', 'medium', 'procedural'),
  ('dfs-post-3', 'dfs', 'post', 'medium', 'conceptual'),
  ('dfs-del-1', 'dfs', 'delayed', 'hard', 'application'),
  ('dfs-del-2', 'dfs', 'delayed', 'easy', 'procedural'),
  ('dfs-del-3', 'dfs', 'delayed', 'medium', 'recall'),
  ('bst-pre-1', 'bst', 'pre', 'easy', 'recall'),
  ('bst-pre-2', 'bst', 'pre', 'easy', 'recall'),
  ('bst-pre-3', 'bst', 'pre', 'hard', 'recall'),
  ('bst-post-1', 'bst', 'post', 'easy', 'conceptual'),
  ('bst-post-2', 'bst', 'post', 'medium', 'visualization'),
  ('bst-post-3', 'bst', 'post', 'easy', 'procedural'),
  ('bst-del-1', 'bst', 'delayed', 'medium', 'application'),
  ('bst-del-2', 'bst', 'delayed', 'hard', 'conceptual'),
  ('bst-del-3', 'bst', 'delayed', 'easy', 'procedural'),
  ('ins-pre-1', 'insertion_sort', 'pre', 'easy', 'recall'),
  ('ins-pre-2', 'insertion_sort', 'pre', 'medium', 'conceptual'),
  ('ins-pre-3', 'insertion_sort', 'pre', 'medium', 'recall'),
  ('ins-post-1', 'insertion_sort', 'post', 'easy', 'visualization'),
  ('ins-post-2', 'insertion_sort', 'post', 'medium', 'programming'),
  ('ins-post-3', 'insertion_sort', 'post', 'easy', 'recall'),
  ('ins-del-1', 'insertion_sort', 'delayed', 'easy', 'recall'),
  ('ins-del-2', 'insertion_sort', 'delayed', 'medium', 'procedural'),
  ('ins-del-3', 'insertion_sort', 'delayed', 'hard', 'application'),
  ('heap-pre-1', 'max_min_heap', 'pre', 'easy', 'recall'),
  ('heap-pre-2', 'max_min_heap', 'pre', 'easy', 'recall'),
  ('heap-pre-3', 'max_min_heap', 'pre', 'medium', 'recall'),
  ('heap-post-1', 'max_min_heap', 'post', 'easy', 'visualization'),
  ('heap-post-2', 'max_min_heap', 'post', 'medium', 'programming'),
  ('heap-post-3', 'max_min_heap', 'post', 'medium', 'visualization'),
  ('heap-del-1', 'max_min_heap', 'delayed', 'easy', 'recall'),
  ('heap-del-2', 'max_min_heap', 'delayed', 'hard', 'application'),
  ('heap-del-3', 'max_min_heap', 'delayed', 'medium', 'procedural'),
  ('fq-pre-1', 'fund_queue', 'pre', 'easy', 'recall'),
  ('fq-pre-2', 'fund_queue', 'pre', 'easy', 'recall'),
  ('fq-pre-3', 'fund_queue', 'pre', 'easy', 'recall'),
  ('fq-post-1', 'fund_queue', 'post', 'easy', 'procedural'),
  ('fq-post-2', 'fund_queue', 'post', 'medium', 'programming'),
  ('fq-post-3', 'fund_queue', 'post', 'easy', 'application'),
  ('fq-del-1', 'fund_queue', 'delayed', 'easy', 'procedural'),
  ('fq-del-2', 'fund_queue', 'delayed', 'medium', 'visualization'),
  ('fq-del-3', 'fund_queue', 'delayed', 'easy', 'conceptual'),
  ('fs-pre-1', 'fund_stack', 'pre', 'easy', 'recall'),
  ('fs-pre-2', 'fund_stack', 'pre', 'easy', 'recall'),
  ('fs-pre-3', 'fund_stack', 'pre', 'easy', 'recall'),
  ('fs-post-1', 'fund_stack', 'post', 'easy', 'procedural'),
  ('fs-post-2', 'fund_stack', 'post', 'easy', 'conceptual'),
  ('fs-post-3', 'fund_stack', 'post', 'medium', 'application'),
  ('fs-del-1', 'fund_stack', 'delayed', 'easy', 'procedural'),
  ('fs-del-2', 'fund_stack', 'delayed', 'medium', 'conceptual'),
  ('fs-del-3', 'fund_stack', 'delayed', 'easy', 'recall'),
  ('ft-pre-1', 'fund_tree', 'pre', 'easy', 'recall'),
  ('ft-pre-2', 'fund_tree', 'pre', 'easy', 'recall'),
  ('ft-pre-3', 'fund_tree', 'pre', 'easy', 'conceptual'),
  ('ft-post-1', 'fund_tree', 'post', 'medium', 'application'),
  ('ft-post-2', 'fund_tree', 'post', 'easy', 'recall'),
  ('ft-post-3', 'fund_tree', 'post', 'medium', 'conceptual'),
  ('ft-del-1', 'fund_tree', 'delayed', 'easy', 'recall'),
  ('ft-del-2', 'fund_tree', 'delayed', 'medium', 'conceptual'),
  ('ft-del-3', 'fund_tree', 'delayed', 'medium', 'conceptual')
ON CONFLICT (item_id) DO UPDATE SET
  concept_id = EXCLUDED.concept_id,
  phase = EXCLUDED.phase,
  difficulty = EXCLUDED.difficulty,
  difficulty_type = EXCLUDED.difficulty_type,
  updated_at = now();

-- Server-owned latest difficulty diagnosis per learner/concept. Updated only
-- by apply_aite_difficulty_diagnosis (called from outcome/diagnose RPCs).
CREATE TABLE IF NOT EXISTS public.concept_difficulty_diagnosis (
  user_id         UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  concept_id      TEXT NOT NULL,
  course_id       TEXT NOT NULL DEFAULT 'tree-graph-traversals',
  difficulty_type TEXT CHECK (
    difficulty_type IS NULL OR difficulty_type IN ('conceptual', 'visualization', 'procedural', 'programming', 'recall', 'application')
  ),
  status          TEXT NOT NULL DEFAULT 'insufficient_evidence' CHECK (
    status IN ('insufficient_evidence', 'no_deficit', 'diagnosed')
  ),
  confidence      NUMERIC(6,5) NOT NULL DEFAULT 0 CHECK (confidence >= 0 AND confidence <= 1),
  evidence_count  INT NOT NULL DEFAULT 0 CHECK (evidence_count >= 0),
  error_count     INT NOT NULL DEFAULT 0 CHECK (error_count >= 0),
  accuracy        NUMERIC(6,5) NOT NULL DEFAULT 0 CHECK (accuracy >= 0 AND accuracy <= 1),
  category_stats  JSONB NOT NULL DEFAULT '[]'::jsonb,
  policy_version  TEXT NOT NULL DEFAULT 'aite-diagnosis-v1',
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, concept_id),
  CHECK (status <> 'diagnosed' OR difficulty_type IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_concept_difficulty_diagnosis_concept
  ON public.concept_difficulty_diagnosis(concept_id, difficulty_type);

-- Append-only previous-intervention history. Every post outcome appends one
-- row preserving pre/post scores, diagnosed difficulty, assessment difficulty,
-- server-measured attempt time, attempt number, and mastery.
CREATE TABLE IF NOT EXISTS public.aite_intervention_history (
  id                      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id                 UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id               TEXT NOT NULL DEFAULT 'tree-graph-traversals',
  concept_id              TEXT NOT NULL,
  episode_id              BIGINT REFERENCES public.aite_episodes(id) ON DELETE SET NULL,
  decision_event_id       BIGINT REFERENCES public.aite_events(id) ON DELETE SET NULL,
  outcome_event_id        BIGINT REFERENCES public.aite_events(id) ON DELETE SET NULL,
  submission_id           TEXT,
  intervention            TEXT NOT NULL CHECK (
    intervention IN ('video', 'simulation', 'visual_tracer', 'flashcards', 'compiler', 'ai_tutor')
  ),
  difficulty_type         TEXT CHECK (
    difficulty_type IS NULL OR difficulty_type IN ('conceptual', 'visualization', 'procedural', 'programming', 'recall', 'application')
  ),
  pre_score               NUMERIC(5,4),
  post_score              NUMERIC(5,4) NOT NULL,
  score_change            NUMERIC(6,4),
  assessment_difficulty   TEXT CHECK (
    assessment_difficulty IS NULL OR assessment_difficulty IN ('easy', 'medium', 'hard')
  ),
  assessment_item_count   INT NOT NULL DEFAULT 0 CHECK (assessment_item_count >= 0),
  time_spent_seconds      INT NOT NULL DEFAULT 0 CHECK (time_spent_seconds >= 0),
  attempt_count           INT NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  round                   INT NOT NULL DEFAULT 0 CHECK (round >= 0),
  mastery_achieved        BOOLEAN NOT NULL DEFAULT false,
  experiment_group        TEXT CHECK (
    experiment_group IS NULL OR experiment_group IN ('control', 'aite')
  ),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_aite_intervention_history_decision
  ON public.aite_intervention_history(decision_event_id)
  WHERE decision_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_aite_intervention_history_user_concept
  ON public.aite_intervention_history(user_id, concept_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aite_intervention_history_concept_intervention
  ON public.aite_intervention_history(concept_id, intervention);

-- --------------------------------------------------------------------
-- RLS: read-only for users; all writes go through the RPCs below.
-- --------------------------------------------------------------------
ALTER TABLE public.aite_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aite_episodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aite_catalog_arms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.concept_bandit_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.concept_mastery ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_item_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aite_quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.concept_knowledge_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.concept_prerequisites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own aite events" ON public.aite_events;
CREATE POLICY "Users read own aite events" ON public.aite_events FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users insert own aite events" ON public.aite_events;

DROP POLICY IF EXISTS "Faculty read all aite events" ON public.aite_events;
CREATE POLICY "Faculty read all aite events" ON public.aite_events FOR SELECT USING (public.is_faculty_or_admin());

DROP POLICY IF EXISTS "Users read own aite episodes" ON public.aite_episodes;
CREATE POLICY "Users read own aite episodes" ON public.aite_episodes FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Faculty read all aite episodes" ON public.aite_episodes;
CREATE POLICY "Faculty read all aite episodes" ON public.aite_episodes FOR SELECT USING (public.is_faculty_or_admin());

DROP POLICY IF EXISTS "Authenticated read catalog arms" ON public.aite_catalog_arms;
CREATE POLICY "Authenticated read catalog arms" ON public.aite_catalog_arms
  FOR SELECT USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "Authenticated read bandit state" ON public.concept_bandit_state;
DROP POLICY IF EXISTS "Faculty read bandit state" ON public.concept_bandit_state;
CREATE POLICY "Faculty read bandit state" ON public.concept_bandit_state FOR SELECT USING (public.is_faculty_or_admin());

DROP POLICY IF EXISTS "Users manage own concept mastery" ON public.concept_mastery;
DROP POLICY IF EXISTS "Users read own concept mastery" ON public.concept_mastery;
CREATE POLICY "Users read own concept mastery" ON public.concept_mastery FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Faculty read all concept mastery" ON public.concept_mastery;
CREATE POLICY "Faculty read all concept mastery" ON public.concept_mastery FOR SELECT USING (public.is_faculty_or_admin());

-- Item-level responses contain correct answer indexes. They are research data
-- for server-side analytics only; browsers must never read them.
DROP POLICY IF EXISTS "Users read own quiz item responses" ON public.quiz_item_responses;

DROP POLICY IF EXISTS "Faculty read all quiz item responses" ON public.quiz_item_responses;
CREATE POLICY "Faculty read all quiz item responses" ON public.quiz_item_responses FOR SELECT USING (public.is_faculty_or_admin());

-- Defense in depth: RLS already denies these, but remove the table grants too.
REVOKE INSERT, UPDATE, DELETE ON public.aite_events FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.aite_episodes FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.aite_catalog_arms FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.concept_bandit_state FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.concept_mastery FROM anon, authenticated;
REVOKE ALL ON TABLE public.quiz_item_responses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.quiz_item_responses TO service_role;
-- Quiz attempts are server-only for every operation (service role bypasses RLS).
REVOKE ALL ON TABLE public.aite_quiz_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.aite_quiz_attempts TO service_role;

-- Knowledge state and prerequisite graph: scoped reads, server-only writes.
DROP POLICY IF EXISTS "Users read own concept knowledge state" ON public.concept_knowledge_state;
CREATE POLICY "Users read own concept knowledge state" ON public.concept_knowledge_state
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Faculty read all concept knowledge state" ON public.concept_knowledge_state;
CREATE POLICY "Faculty read all concept knowledge state" ON public.concept_knowledge_state
  FOR SELECT USING (public.is_faculty_or_admin());

DROP POLICY IF EXISTS "Authenticated read concept prerequisites" ON public.concept_prerequisites;
CREATE POLICY "Authenticated read concept prerequisites" ON public.concept_prerequisites
  FOR SELECT USING (auth.role() = 'authenticated');

REVOKE INSERT, UPDATE, DELETE ON public.concept_knowledge_state FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.concept_prerequisites FROM anon, authenticated;
GRANT SELECT ON public.concept_knowledge_state TO authenticated;
GRANT SELECT ON public.concept_prerequisites TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.concept_knowledge_state TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.concept_prerequisites TO service_role;

-- Phase 2: difficulty diagnosis & previous-intervention history access.
-- Reference tables (rules + question metadata) are authenticated read-only;
-- learner diagnosis/history are own/faculty reads and server-only writes.
ALTER TABLE public.aite_difficulty_intervention_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aite_quiz_item_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.concept_difficulty_diagnosis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aite_intervention_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated read difficulty intervention rules" ON public.aite_difficulty_intervention_rules;
CREATE POLICY "Authenticated read difficulty intervention rules" ON public.aite_difficulty_intervention_rules
  FOR SELECT USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "Authenticated read quiz item metadata" ON public.aite_quiz_item_metadata;
CREATE POLICY "Authenticated read quiz item metadata" ON public.aite_quiz_item_metadata
  FOR SELECT USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "Users read own difficulty diagnosis" ON public.concept_difficulty_diagnosis;
CREATE POLICY "Users read own difficulty diagnosis" ON public.concept_difficulty_diagnosis
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Faculty read all difficulty diagnosis" ON public.concept_difficulty_diagnosis;
CREATE POLICY "Faculty read all difficulty diagnosis" ON public.concept_difficulty_diagnosis
  FOR SELECT USING (public.is_faculty_or_admin());

DROP POLICY IF EXISTS "Users read own intervention history" ON public.aite_intervention_history;
CREATE POLICY "Users read own intervention history" ON public.aite_intervention_history
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Faculty read all intervention history" ON public.aite_intervention_history;
CREATE POLICY "Faculty read all intervention history" ON public.aite_intervention_history
  FOR SELECT USING (public.is_faculty_or_admin());

-- Defense in depth: remove all default Supabase table privileges
-- (including TRUNCATE/REFERENCES/TRIGGER) before granting the minimal set.
REVOKE ALL ON TABLE public.aite_difficulty_intervention_rules FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.aite_quiz_item_metadata FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.concept_difficulty_diagnosis FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.aite_intervention_history FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON public.aite_difficulty_intervention_rules TO authenticated;
GRANT SELECT ON public.aite_quiz_item_metadata TO authenticated;
GRANT SELECT ON public.concept_difficulty_diagnosis TO authenticated;
GRANT SELECT ON public.aite_intervention_history TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.aite_difficulty_intervention_rules TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.aite_quiz_item_metadata TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.concept_difficulty_diagnosis TO service_role;
-- Append-only history: service role may read/insert, never rewrite/delete/truncate.
GRANT SELECT, INSERT ON public.aite_intervention_history TO service_role;

-- --------------------------------------------------------------------
-- Drop legacy authenticated-callable overloads before creating the
-- server-only (p_user_id) signatures so no old overload remains behind.
-- --------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.aite_start_or_resume_episode(TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.aite_log_decision(BIGINT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.aite_log_outcome(TEXT, TEXT, TEXT, NUMERIC, BOOLEAN, NUMERIC, TEXT, BIGINT, BIGINT, JSONB);
DROP FUNCTION IF EXISTS public.aite_log_resource_event(BIGINT, TEXT, TEXT, TEXT, INT, JSONB);
DROP FUNCTION IF EXISTS public.aite_escalate_episode(BIGINT, TEXT);

-- --------------------------------------------------------------------
-- RPC: create or reuse an active quiz attempt for (user, concept, phase).
-- Server-only. The caller supplies question ids from the server quiz bank.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aite_create_or_get_quiz_attempt(
  p_user_id UUID,
  p_course_id TEXT,
  p_concept_id TEXT,
  p_phase TEXT,
  p_question_ids TEXT[],
  p_ttl_seconds INT DEFAULT 7200
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_attempt public.aite_quiz_attempts;
  v_course_id TEXT := COALESCE(NULLIF(btrim(COALESCE(p_course_id, '')), ''), 'tree-graph-traversals');
  v_ttl INT := LEAST(GREATEST(COALESCE(p_ttl_seconds, 7200), 300), 14400);
  v_created_count INT;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'AITE writes are server-only' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_concept_id IS NULL OR btrim(p_concept_id) = '' THEN
    RAISE EXCEPTION 'concept_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_phase IS NULL OR p_phase NOT IN ('pre', 'post', 'delayed') THEN
    RAISE EXCEPTION 'Invalid quiz phase' USING ERRCODE = '22023';
  END IF;
  IF p_question_ids IS NULL OR array_length(p_question_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'question_ids are required' USING ERRCODE = '22023';
  END IF;
  IF array_length(p_question_ids, 1) > 50 THEN
    RAISE EXCEPTION 'Too many questions in one attempt' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(DISTINCT q) FROM unnest(p_question_ids) AS q) <> array_length(p_question_ids, 1) THEN
    RAISE EXCEPTION 'question_ids must be unique' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text || '|' || p_concept_id || '|' || p_phase, 0));

  UPDATE public.aite_quiz_attempts
  SET consumed_at = now(),
      consumed_submission_id = COALESCE(consumed_submission_id, '__expired__')
  WHERE user_id = p_user_id
    AND concept_id = p_concept_id
    AND phase = p_phase
    AND consumed_at IS NULL
    AND expires_at <= now();

  SELECT * INTO v_attempt
  FROM public.aite_quiz_attempts
  WHERE user_id = p_user_id
    AND concept_id = p_concept_id
    AND phase = p_phase
    AND consumed_at IS NULL
    AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_attempt.course_id = v_course_id AND v_attempt.question_ids = p_question_ids THEN
      RETURN jsonb_build_object(
        'attemptId', v_attempt.id,
        'expiresAt', v_attempt.expires_at,
        'reused', true
      );
    END IF;
    -- Question bank/course changed while an attempt was open: close it rather
    -- than scoring a mismatched question set.
    UPDATE public.aite_quiz_attempts
    SET consumed_at = now(),
        consumed_submission_id = COALESCE(consumed_submission_id, '__superseded__')
    WHERE id = v_attempt.id;
  END IF;

  SELECT count(*) INTO v_created_count
  FROM public.aite_quiz_attempts
  WHERE user_id = p_user_id
    AND concept_id = p_concept_id
    AND phase = p_phase
    AND created_at > now() - interval '1 hour';
  IF v_created_count >= 6 THEN
    RAISE EXCEPTION 'Too many quiz attempts for this concept and phase; try again later'
      USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.aite_quiz_attempts (
    user_id, course_id, concept_id, phase, question_ids, expires_at
  ) VALUES (
    p_user_id, v_course_id, p_concept_id, p_phase,
    p_question_ids, now() + make_interval(secs => v_ttl)
  )
  RETURNING * INTO v_attempt;

  RETURN jsonb_build_object(
    'attemptId', v_attempt.id,
    'expiresAt', v_attempt.expires_at,
    'reused', false
  );
END;
$$;

-- --------------------------------------------------------------------
-- RPC: record one question's answer on an active attempt. A question can
-- only be answered once per attempt; repeat calls return the stored answer.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aite_record_quiz_answer(
  p_user_id UUID,
  p_attempt_id UUID,
  p_concept_id TEXT,
  p_phase TEXT,
  p_question_id TEXT,
  p_selected_index INT,
  p_correct_index INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_attempt public.aite_quiz_attempts;
  v_existing JSONB;
  v_is_correct BOOLEAN;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'AITE writes are server-only' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_attempt_id IS NULL THEN
    RAISE EXCEPTION 'user_id and attempt_id are required' USING ERRCODE = '22023';
  END IF;
  IF p_question_id IS NULL OR btrim(p_question_id) = '' THEN
    RAISE EXCEPTION 'question_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_selected_index IS NULL OR p_correct_index IS NULL
     OR p_selected_index < 0 OR p_correct_index < 0
     OR p_selected_index > 20 OR p_correct_index > 20 THEN
    RAISE EXCEPTION 'Invalid answer indices' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_attempt
  FROM public.aite_quiz_attempts
  WHERE id = p_attempt_id AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND OR v_attempt.concept_id <> p_concept_id OR v_attempt.phase <> p_phase THEN
    RAISE EXCEPTION 'Quiz attempt not found for this user/concept/phase' USING ERRCODE = '42501';
  END IF;
  IF v_attempt.consumed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Quiz attempt has already been submitted' USING ERRCODE = '22023';
  END IF;
  IF v_attempt.expires_at <= now() THEN
    RAISE EXCEPTION 'Quiz attempt has expired' USING ERRCODE = '22023';
  END IF;
  IF NOT (p_question_id = ANY(v_attempt.question_ids)) THEN
    RAISE EXCEPTION 'Question does not belong to this quiz attempt' USING ERRCODE = '22023';
  END IF;

  v_existing := v_attempt.answers -> p_question_id;
  IF v_existing IS NOT NULL THEN
    RETURN jsonb_build_object(
      'attemptId', v_attempt.id,
      'questionId', p_question_id,
      'selectedIndex', (v_existing->>'selectedIndex')::int,
      'correctIndex', (v_existing->>'correctIndex')::int,
      'isCorrect', COALESCE((v_existing->>'isCorrect')::boolean, false),
      'alreadyAnswered', true
    );
  END IF;

  v_is_correct := p_selected_index = p_correct_index;
  UPDATE public.aite_quiz_attempts
  SET answers = answers || jsonb_build_object(
    p_question_id,
    jsonb_build_object(
      'selectedIndex', p_selected_index,
      'correctIndex', p_correct_index,
      'isCorrect', v_is_correct
    )
  )
  WHERE id = v_attempt.id;

  RETURN jsonb_build_object(
    'attemptId', v_attempt.id,
    'questionId', p_question_id,
    'selectedIndex', p_selected_index,
    'correctIndex', p_correct_index,
    'isCorrect', v_is_correct,
    'alreadyAnswered', false
  );
END;
$$;

-- --------------------------------------------------------------------
-- RPC: start or resume the one active episode for (user, concept).
-- Server-only; the experiment group is derived from user_id, never client.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aite_start_or_resume_episode(
  p_user_id UUID,
  p_course_id TEXT,
  p_concept_id TEXT,
  p_policy_version TEXT DEFAULT 'aite-phase0-v1',
  p_catalog_version TEXT DEFAULT 'catalog-2026-12-17'
)
RETURNS public.aite_episodes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_group TEXT;
  v_episode public.aite_episodes;
  v_pre NUMERIC(5,4);
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'AITE writes are server-only' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_concept_id IS NULL OR btrim(p_concept_id) = '' THEN
    RAISE EXCEPTION 'concept_id is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_episode
  FROM public.aite_episodes
  WHERE user_id = p_user_id AND concept_id = p_concept_id AND status = 'active'
  FOR UPDATE;

  IF FOUND THEN
    RETURN v_episode;
  END IF;

  SELECT * INTO v_episode
  FROM public.aite_episodes
  WHERE user_id = p_user_id AND concept_id = p_concept_id AND status = 'escalated'
  ORDER BY started_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN v_episode;
  END IF;

  v_group := CASE
    WHEN (get_byte(decode(md5(p_user_id::text || '|' || p_concept_id), 'hex'), 15) % 2) = 1
    THEN 'aite' ELSE 'control'
  END;

  SELECT pre_score INTO v_pre
  FROM public.aite_events
  WHERE user_id = p_user_id
    AND concept_id = p_concept_id
    AND event_type = 'outcome'
    AND quiz_phase = 'pre'
  ORDER BY created_at DESC
  LIMIT 1;

  INSERT INTO public.aite_episodes (
    user_id, course_id, concept_id, experiment_group,
    assignment_probability, policy_version, catalog_version, pre_score
  ) VALUES (
    p_user_id, COALESCE(p_course_id, 'tree-graph-traversals'), p_concept_id, v_group,
    0.5, p_policy_version, p_catalog_version, v_pre
  )
  ON CONFLICT (user_id, concept_id) WHERE status = 'active' DO NOTHING
  RETURNING * INTO v_episode;

  IF v_episode.id IS NULL THEN
    SELECT * INTO v_episode
    FROM public.aite_episodes
    WHERE user_id = p_user_id AND concept_id = p_concept_id AND status = 'active'
    FOR UPDATE;
  END IF;

  IF v_episode.id IS NULL THEN
    RAISE EXCEPTION 'Could not start or resume AITE episode';
  END IF;

  RETURN v_episode;
END;
$$;

-- --------------------------------------------------------------------
-- RPC: append a server-owned decision. Eligible arms and propensity are
-- derived from the server-owned catalog + pooled bandit state. Server-only.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aite_log_decision(
  p_user_id UUID,
  p_episode_id BIGINT,
  p_chosen_arm TEXT,
  p_resource_id TEXT DEFAULT NULL,
  p_reason TEXT DEFAULT NULL,
  p_quiz_phase TEXT DEFAULT 'post'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ep public.aite_episodes;
  v_round INT;
  v_excluded TEXT[];
  v_eligible TEXT[];
  v_chosen TEXT;
  v_propensity NUMERIC(8,6) := 1.0;
  v_event_id BIGINT;
  v_eps CONSTANT NUMERIC := 0.20; -- keep in sync with DEFAULT_BANDIT_EPSILON
  v_max NUMERIC;
  v_top_count INT;
  v_is_top BOOLEAN;
  v_catalog TEXT[];
  v_existing RECORD;
  v_difficulty TEXT := NULL;
  v_prior_arm TEXT := NULL;
  v_preferred TEXT[] := NULL;
  v_rule_candidates TEXT[] := NULL;
  v_rule_filtered TEXT[] := NULL;
  v_decision_metadata JSONB := '{}'::jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'AITE writes are server-only' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_quiz_phase <> 'post' THEN
    RAISE EXCEPTION 'Decisions are logged for the post phase' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_ep
  FROM public.aite_episodes
  WHERE id = p_episode_id
  FOR UPDATE;

  IF NOT FOUND OR v_ep.user_id <> p_user_id THEN
    RAISE EXCEPTION 'Episode not found for this user' USING ERRCODE = '42501';
  END IF;
  IF v_ep.status <> 'active' THEN
    RAISE EXCEPTION 'Episode is not active (status=%)', v_ep.status USING ERRCODE = '22023';
  END IF;

  v_round := v_ep.rounds_used;

  -- Sticky decision: if this round already has a decision, return it unchanged.
  SELECT id, chosen_arm, eligible_arms, excluded_arms, propensity,
         round, experiment_group, assignment_probability,
         policy_version, catalog_version, resource_id, metadata
    INTO v_existing
  FROM public.aite_events
  WHERE episode_id = v_ep.id
    AND event_type = 'decision'
    AND round = v_round
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'eventId', v_existing.id,
      'episodeId', v_ep.id,
      'round', v_existing.round,
      'experimentGroup', v_existing.experiment_group,
      'assignmentProbability', v_existing.assignment_probability,
      'chosenArm', v_existing.chosen_arm,
      'eligibleArms', COALESCE(v_existing.eligible_arms, '{}'),
      'excludedArms', COALESCE(v_existing.excluded_arms, '{}'),
      'propensity', v_existing.propensity,
      'policyVersion', v_existing.policy_version,
      'catalogVersion', v_existing.catalog_version,
      'resourceId', v_existing.resource_id,
      'reason', v_existing.metadata->>'reason',
      'diagnosisDifficultyType', v_existing.metadata->>'diagnosisDifficultyType',
      'previousIntervention', v_existing.metadata->>'previousIntervention',
      'reused', true
    );
  END IF;

  IF (SELECT count(*) FROM public.aite_events
      WHERE user_id = p_user_id AND event_type = 'decision'
        AND created_at > now() - interval '1 minute') >= 20 THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = '54000';
  END IF;

  v_decision_metadata := jsonb_build_object('reason', p_reason);

  IF v_ep.experiment_group = 'control' THEN
    v_excluded := COALESCE(v_ep.failed_arms, '{}');
    v_eligible := ARRAY['video'];
    v_chosen := 'video';
    v_propensity := 1.0;
  ELSE
    v_excluded := (
      SELECT COALESCE(array_agg(DISTINCT a ORDER BY a), '{}'::text[])
      FROM unnest(COALESCE(v_ep.failed_arms, '{}'::text[]) || ARRAY['video']) AS a
    );

    SELECT COALESCE(array_agg(arm ORDER BY arm), '{}'::text[])
      INTO v_catalog
    FROM public.aite_catalog_arms
    WHERE concept_id = v_ep.concept_id
      AND arm <> 'video';

    IF array_length(v_catalog, 1) IS NULL THEN
      v_catalog := ARRAY['visual_tracer', 'compiler', 'ai_tutor'];
    END IF;

    SELECT COALESCE(array_agg(a ORDER BY a), '{}'::text[])
      INTO v_eligible
    FROM unnest(v_catalog) AS a
    WHERE NOT (a = ANY(v_excluded));

    IF array_length(v_eligible, 1) IS NULL THEN
      RAISE EXCEPTION 'No eligible arms for this episode' USING ERRCODE = '22023';
    END IF;

    -- Phase 2 rule-based selection: restrict to the diagnosed difficulty's
    -- mapped interventions and avoid repeating the previous intervention when
    -- an alternative mapped intervention exists. Propensity is still computed
    -- over the resulting eligible set.
    SELECT d.difficulty_type INTO v_difficulty
    FROM public.concept_difficulty_diagnosis d
    WHERE d.user_id = p_user_id
      AND d.concept_id = v_ep.concept_id
      AND d.status = 'diagnosed'
    LIMIT 1;

    SELECT h.intervention INTO v_prior_arm
    FROM public.aite_intervention_history h
    WHERE h.user_id = p_user_id
      AND h.concept_id = v_ep.concept_id
    ORDER BY h.created_at DESC, h.id DESC
    LIMIT 1;

    IF v_difficulty IS NOT NULL THEN
      SELECT r.preferred_arms INTO v_preferred
      FROM public.aite_difficulty_intervention_rules r
      WHERE r.difficulty_type = v_difficulty;

      IF v_preferred IS NOT NULL AND array_length(v_preferred, 1) > 0 THEN
        v_rule_candidates := v_preferred;
        IF array_length(v_preferred, 1) > 1
           AND v_prior_arm IS NOT NULL
           AND v_prior_arm = ANY(v_preferred) THEN
          SELECT COALESCE(array_agg(a), '{}'::text[])
            INTO v_rule_candidates
          FROM unnest(v_preferred) AS a
          WHERE a <> v_prior_arm;
        END IF;

        SELECT COALESCE(array_agg(a ORDER BY a), '{}'::text[])
          INTO v_rule_filtered
        FROM unnest(v_eligible) AS a
        WHERE a = ANY(v_rule_candidates);

        IF array_length(v_rule_filtered, 1) IS NULL THEN
          SELECT COALESCE(array_agg(a ORDER BY a), '{}'::text[])
            INTO v_rule_filtered
          FROM unnest(v_eligible) AS a
          WHERE a = ANY(v_preferred);
        END IF;

        IF array_length(v_rule_filtered, 1) IS NOT NULL THEN
          v_eligible := v_rule_filtered;
        END IF;
      END IF;
    END IF;

    v_decision_metadata := jsonb_build_object(
      'reason', p_reason,
      'diagnosisDifficultyType', v_difficulty,
      'previousIntervention', v_prior_arm,
      'avoidedRepeat',
        (v_difficulty IS NOT NULL
          AND v_preferred IS NOT NULL
          AND array_length(v_preferred, 1) > 1
          AND v_prior_arm IS NOT NULL
          AND v_prior_arm = ANY(v_preferred)),
      'selectionPolicyVersion', 'aite-selection-v1'
    );

    v_chosen := p_chosen_arm;
    IF v_chosen IS NULL OR NOT (v_chosen = ANY(v_eligible)) THEN
      RAISE EXCEPTION 'Chosen arm % is not eligible', v_chosen USING ERRCODE = '22023';
    END IF;

    WITH means AS (
      SELECT a.arm,
             COALESCE(s.alpha::numeric / NULLIF(s.alpha + s.beta, 0), 0.5) AS mean
      FROM unnest(v_eligible) AS a(arm)
      LEFT JOIN public.concept_bandit_state s
        ON s.concept_id = v_ep.concept_id AND s.arm = a.arm
    )
    SELECT max(mean) INTO v_max FROM means;

    WITH means AS (
      SELECT a.arm,
             COALESCE(s.alpha::numeric / NULLIF(s.alpha + s.beta, 0), 0.5) AS mean
      FROM unnest(v_eligible) AS a(arm)
      LEFT JOIN public.concept_bandit_state s
        ON s.concept_id = v_ep.concept_id AND s.arm = a.arm
    )
    SELECT count(*) FILTER (WHERE abs(mean - v_max) < 1e-9),
           COALESCE(bool_or(arm = v_chosen AND abs(mean - v_max) < 1e-9), false)
      INTO v_top_count, v_is_top
    FROM means;

    v_propensity := v_eps / array_length(v_eligible, 1)
      + (1 - v_eps) * CASE WHEN v_is_top THEN 1.0 / GREATEST(v_top_count, 1) ELSE 0 END;
  END IF;

  INSERT INTO public.aite_events (
    user_id, course_id, concept_id, event_type, experiment_group,
    round, quiz_phase, eligible_arms, excluded_arms, chosen_arm, propensity,
    episode_id, resource_id, policy_version, catalog_version,
    assignment_probability, metadata
  ) VALUES (
    p_user_id, v_ep.course_id, v_ep.concept_id, 'decision', v_ep.experiment_group,
    v_round, p_quiz_phase, v_eligible, v_excluded, v_chosen, v_propensity,
    v_ep.id, p_resource_id, v_ep.policy_version, v_ep.catalog_version,
    v_ep.assignment_probability, v_decision_metadata
  )
  RETURNING id INTO v_event_id;

  RETURN jsonb_build_object(
    'eventId', v_event_id,
    'episodeId', v_ep.id,
    'round', v_round,
    'experimentGroup', v_ep.experiment_group,
    'assignmentProbability', v_ep.assignment_probability,
    'chosenArm', v_chosen,
    'eligibleArms', v_eligible,
    'excludedArms', v_excluded,
    'propensity', v_propensity,
    'policyVersion', v_ep.policy_version,
    'catalogVersion', v_ep.catalog_version,
    'resourceId', p_resource_id,
    'reason', p_reason,
    'reused', false
  );
END;
$$;

-- --------------------------------------------------------------------
-- RPC: evaluate prerequisite-aware trigger state for a learner/concept.
-- Server-only. Reads only the server-owned knowledge state and prerequisite
-- graph; the browser cannot supply pKnow, deficits, or trigger decisions.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aite_evaluate_trigger(
  p_user_id UUID,
  p_course_id TEXT,
  p_concept_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_course_id TEXT := COALESCE(NULLIF(btrim(COALESCE(p_course_id, '')), ''), 'tree-graph-traversals');
  v_state public.concept_knowledge_state;
  v_model_version TEXT := 'bkt-lite-v1';
  v_p_know NUMERIC := 0.25;
  v_opportunities INT := 0;
  v_correct_count INT := 0;
  v_prereqs JSONB := '[]'::jsonb;
  v_deficits TEXT[] := '{}';
  v_prereq RECORD;
  v_prereq_state public.concept_knowledge_state;
  v_status TEXT;
  v_p_state NUMERIC;
  v_should BOOLEAN := true;
  v_action TEXT := 'intervene';
  v_remediation TEXT := NULL;
  v_remediation_course TEXT := NULL;
  v_reason TEXT;
  v_mastery_threshold CONSTANT NUMERIC := 0.80;
  v_prereq_threshold CONSTANT NUMERIC := 0.60;
  v_trigger_ceiling CONSTANT NUMERIC := 0.95;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'AITE trigger evaluation is server-only' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_concept_id IS NULL OR btrim(p_concept_id) = '' THEN
    RAISE EXCEPTION 'concept_id is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_state
  FROM public.concept_knowledge_state
  WHERE user_id = p_user_id AND concept_id = p_concept_id;

  IF FOUND THEN
    v_p_know := v_state.p_know;
    v_opportunities := v_state.opportunities;
    v_correct_count := v_state.correct_count;
    v_model_version := COALESCE(v_state.model_version, v_model_version);
    v_course_id := COALESCE(NULLIF(v_state.course_id, ''), v_course_id);
  END IF;

  FOR v_prereq IN
    SELECT cp.prerequisite_concept_id,
           cp.prerequisite_course_id,
           cp.course_id AS target_course_id
    FROM public.concept_prerequisites cp
    WHERE cp.concept_id = p_concept_id
    ORDER BY cp.prerequisite_concept_id
  LOOP
    SELECT * INTO v_prereq_state
    FROM public.concept_knowledge_state
    WHERE user_id = p_user_id
      AND concept_id = v_prereq.prerequisite_concept_id;

    IF NOT FOUND THEN
      v_prereqs := v_prereqs || jsonb_build_array(jsonb_build_object(
        'conceptId', v_prereq.prerequisite_concept_id,
        'label', initcap(replace(v_prereq.prerequisite_concept_id, '_', ' ')),
        'courseId', v_prereq.prerequisite_course_id,
        'status', 'unassessed',
        'pKnow', NULL,
        'opportunities', 0
      ));
    ELSE
      v_p_state := v_prereq_state.p_know;
      IF v_p_state >= v_prereq_threshold THEN
        v_status := 'ready';
      ELSE
        v_status := 'deficit';
        v_deficits := array_append(v_deficits, v_prereq.prerequisite_concept_id);
      END IF;
      v_prereqs := v_prereqs || jsonb_build_array(jsonb_build_object(
        'conceptId', v_prereq.prerequisite_concept_id,
        'label', initcap(replace(v_prereq.prerequisite_concept_id, '_', ' ')),
        'courseId', COALESCE(NULLIF(v_prereq_state.course_id, ''), v_prereq.prerequisite_course_id),
        'status', v_status,
        'pKnow', v_p_state,
        'opportunities', v_prereq_state.opportunities
      ));
    END IF;
  END LOOP;

  IF array_length(v_deficits, 1) IS NOT NULL THEN
    v_should := false;
    v_action := 'remediate_prerequisite';
    v_remediation := v_deficits[1];
    SELECT cp.prerequisite_course_id INTO v_remediation_course
    FROM public.concept_prerequisites cp
    WHERE cp.concept_id = p_concept_id
      AND cp.prerequisite_concept_id = v_remediation
    LIMIT 1;
    v_remediation_course := COALESCE(v_remediation_course, 'tree-graph-traversals');
    v_reason := format(
      'Estimated prerequisite knowledge for %s is below %s%%; review the prerequisite before starting an AITE intervention.',
      initcap(replace(v_remediation, '_', ' ')),
      round(v_prereq_threshold * 100)::int
    );
  ELSIF v_p_know >= v_trigger_ceiling AND v_opportunities >= 3 THEN
    v_should := false;
    v_action := 'no_trigger';
    v_reason := format(
      'Estimated knowledge is already high (%s%%); a repeat intervention is unlikely to add value.',
      round(v_p_know * 100)::int
    );
  ELSE
    v_should := true;
    v_action := 'intervene';
    v_reason := format(
      'Estimated knowledge %s%% is below the %s%% mastery target and prerequisites are ready; AITE intervention triggered.',
      round(v_p_know * 100)::int,
      round(v_mastery_threshold * 100)::int
    );
  END IF;

  RETURN jsonb_build_object(
    'conceptId', p_concept_id,
    'courseId', v_course_id,
    'modelVersion', v_model_version,
    'triggerPolicyVersion', 'aite-trigger-v1',
    'pKnow', v_p_know,
    'estimatedMastery', v_p_know,
    'opportunities', v_opportunities,
    'correctCount', v_correct_count,
    'masteryThreshold', v_mastery_threshold,
    'prerequisiteThreshold', v_prereq_threshold,
    'prerequisites', v_prereqs,
    'prerequisiteDeficits', to_jsonb(v_deficits),
    'shouldTrigger', v_should,
    'recommendedAction', v_action,
    'remediationConceptId', v_remediation,
    'remediationCourseId', v_remediation_course,
    'reason', v_reason
  );
END;
$$;

-- --------------------------------------------------------------------
-- Internal helper: apply BKT-lite updates from the item responses that were
-- just recorded for a submission. Called only from the SECURITY DEFINER
-- outcome RPC. Pre/post/delayed item evidence all update the same state.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_aite_knowledge_update(
  p_user_id UUID,
  p_course_id TEXT,
  p_concept_id TEXT,
  p_phase TEXT,
  p_submission_id TEXT,
  p_question_ids TEXT[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_state public.concept_knowledge_state;
  v_course_id TEXT := COALESCE(NULLIF(btrim(COALESCE(p_course_id, '')), ''), 'tree-graph-traversals');
  v_p NUMERIC := 0.25;
  v_posterior NUMERIC;
  v_correct_count INT := 0;
  v_total_count INT := 0;
  v_is_correct BOOLEAN;
  v_init CONSTANT NUMERIC := 0.25;
  v_transit CONSTANT NUMERIC := 0.15;
  v_slip CONSTANT NUMERIC := 0.10;
  v_guess CONSTANT NUMERIC := 0.20;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_concept_id IS NULL OR btrim(p_concept_id) = '' THEN
    RAISE EXCEPTION 'concept_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_phase IS NULL OR p_phase NOT IN ('pre', 'post', 'delayed') THEN
    RAISE EXCEPTION 'Invalid quiz phase' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.concept_knowledge_state (
    user_id, concept_id, course_id, p_know, opportunities, correct_count,
    last_phase, model_version, updated_at
  ) VALUES (
    p_user_id, p_concept_id, v_course_id, v_init, 0, 0, NULL, 'bkt-lite-v1', now()
  )
  ON CONFLICT (user_id, concept_id) DO NOTHING;

  SELECT * INTO v_state
  FROM public.concept_knowledge_state
  WHERE user_id = p_user_id AND concept_id = p_concept_id
  FOR UPDATE;

  v_p := COALESCE(v_state.p_know, v_init);
  v_correct_count := COALESCE(v_state.correct_count, 0);
  v_total_count := COALESCE(v_state.opportunities, 0);

  FOR v_is_correct IN
    SELECT COALESCE(r.is_correct, false)
    FROM unnest(COALESCE(p_question_ids, '{}'::text[])) WITH ORDINALITY AS q(qid, ord)
    JOIN public.quiz_item_responses r
      ON r.submission_id = p_submission_id
     AND r.item_id = q.qid
     AND r.user_id = p_user_id
     AND r.concept_id = p_concept_id
    ORDER BY q.ord
  LOOP
    IF v_is_correct THEN
      v_posterior := (v_p * (1 - v_slip)) /
        NULLIF(v_p * (1 - v_slip) + (1 - v_p) * v_guess, 0);
      v_correct_count := v_correct_count + 1;
    ELSE
      v_posterior := (v_p * v_slip) /
        NULLIF(v_p * v_slip + (1 - v_p) * (1 - v_guess), 0);
    END IF;
    v_posterior := LEAST(1, GREATEST(0, COALESCE(v_posterior, v_p)));
    v_p := v_posterior + (1 - v_posterior) * v_transit;
    v_p := LEAST(1, GREATEST(0, round(v_p, 5)));
    v_total_count := v_total_count + 1;
  END LOOP;

  UPDATE public.concept_knowledge_state
  SET p_know = round(v_p, 5),
      opportunities = v_total_count,
      correct_count = v_correct_count,
      last_phase = p_phase,
      model_version = 'bkt-lite-v1',
      updated_at = now()
  WHERE user_id = p_user_id AND concept_id = p_concept_id;

  RETURN jsonb_build_object(
    'conceptId', p_concept_id,
    'courseId', COALESCE(NULLIF(v_state.course_id, ''), v_course_id),
    'pKnow', round(v_p, 5),
    'opportunities', v_total_count,
    'correctCount', v_correct_count,
    'lastPhase', p_phase,
    'modelVersion', 'bkt-lite-v1'
  );
END;
$$;

-- --------------------------------------------------------------------
-- Internal helper: deterministic difficulty diagnosis from server-recorded
-- item responses + server-owned question metadata. Mirrors lib/aite/diagnosis.ts.
-- Only invoked from security-definer RPCs (revoked from all roles).
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_aite_difficulty_diagnosis(
  p_user_id UUID,
  p_course_id TEXT,
  p_concept_id TEXT,
  p_submission_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_course_id TEXT := COALESCE(NULLIF(btrim(COALESCE(p_course_id, '')), ''), 'tree-graph-traversals');
  v_submission_id TEXT := p_submission_id;
  v_category_stats JSONB := '[]'::jsonb;
  v_total_evidence INT := 0;
  v_total_correct INT := 0;
  v_total_errors INT := 0;
  v_evidence_count INT := 0;
  v_correct_count INT := 0;
  v_error_count INT := 0;
  v_accuracy NUMERIC(6,5) := 0;
  v_diagnosed_type TEXT := NULL;
  v_status TEXT := 'insufficient_evidence';
  v_confidence NUMERIC(6,5) := 0;
  v_updated_at TIMESTAMPTZ := now();
  v_cand_attempts INT := NULL;
  v_cand_correct INT := NULL;
  v_cand_errors INT := NULL;
  v_threshold CONSTANT NUMERIC := 0.80; -- DIAGNOSIS_ACCURACY_THRESHOLD
  v_priority CONSTANT TEXT[] := ARRAY['conceptual','recall','visualization','procedural','programming','application'];
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'AITE diagnosis writes are server-only' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_concept_id IS NULL OR btrim(p_concept_id) = '' THEN
    RAISE EXCEPTION 'user_id and concept_id are required' USING ERRCODE = '22023';
  END IF;

  IF v_submission_id IS NULL THEN
    SELECT r.submission_id INTO v_submission_id
    FROM public.quiz_item_responses r
    WHERE r.user_id = p_user_id AND r.concept_id = p_concept_id
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT 1;
  END IF;

  WITH stats AS (
    SELECT m.difficulty_type,
           count(*)::int AS attempts,
           count(*) FILTER (WHERE r.is_correct)::int AS correct_count,
           count(*) FILTER (WHERE NOT r.is_correct)::int AS error_count
    FROM public.quiz_item_responses r
    JOIN public.aite_quiz_item_metadata m ON m.item_id = r.item_id
    WHERE r.user_id = p_user_id
      AND r.concept_id = p_concept_id
      AND (v_submission_id IS NULL OR r.submission_id = v_submission_id)
    GROUP BY m.difficulty_type
  )
  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'difficultyType', s.difficulty_type,
          'attempts', s.attempts,
          'correctCount', s.correct_count,
          'errorCount', s.error_count,
          'accuracy', round(s.correct_count::numeric / GREATEST(s.attempts, 1), 4)
        )
        ORDER BY array_position(v_priority, s.difficulty_type)
      ),
      '[]'::jsonb
    ),
    COALESCE(sum(s.attempts), 0)::int,
    COALESCE(sum(s.correct_count), 0)::int,
    COALESCE(sum(s.error_count), 0)::int
  INTO v_category_stats, v_total_evidence, v_total_correct, v_total_errors
  FROM stats s;

  v_evidence_count := v_total_evidence;
  v_correct_count := v_total_correct;
  v_error_count := v_total_errors;

  IF v_total_evidence > 0 THEN
    v_accuracy := round(v_total_correct::numeric / GREATEST(v_total_evidence, 1), 4);

    SELECT s."difficultyType", s.attempts, s."correctCount", s."errorCount"
      INTO v_diagnosed_type, v_cand_attempts, v_cand_correct, v_cand_errors
    FROM jsonb_to_recordset(v_category_stats) AS s(
      "difficultyType" TEXT,
      attempts INT,
      "correctCount" INT,
      "errorCount" INT,
      accuracy NUMERIC
    )
    WHERE s."errorCount" > 0
      AND (s."correctCount"::numeric / GREATEST(s.attempts, 1)) < v_threshold
    ORDER BY
      (s."correctCount"::numeric / GREATEST(s.attempts, 1)) ASC,
      s."errorCount" DESC,
      array_position(v_priority, s."difficultyType") ASC
    LIMIT 1;

    IF v_diagnosed_type IS NOT NULL THEN
      v_status := 'diagnosed';
      v_evidence_count := COALESCE(v_cand_attempts, v_total_evidence);
      v_correct_count := COALESCE(v_cand_correct, v_total_correct);
      v_error_count := COALESCE(v_cand_errors, v_total_errors);
      v_accuracy := round(v_correct_count::numeric / GREATEST(v_evidence_count, 1), 4);
      v_confidence := round(1 - v_accuracy, 4);
    ELSE
      v_status := 'no_deficit';
      v_confidence := 0;
    END IF;
  END IF;

  INSERT INTO public.concept_difficulty_diagnosis (
    user_id, concept_id, course_id, difficulty_type, status, confidence,
    evidence_count, error_count, accuracy, category_stats, policy_version, updated_at
  ) VALUES (
    p_user_id, p_concept_id, v_course_id, v_diagnosed_type, v_status, v_confidence,
    v_evidence_count, v_error_count, v_accuracy, v_category_stats,
    'aite-diagnosis-v1', v_updated_at
  )
  ON CONFLICT (user_id, concept_id) DO UPDATE SET
    course_id = EXCLUDED.course_id,
    difficulty_type = EXCLUDED.difficulty_type,
    status = EXCLUDED.status,
    confidence = EXCLUDED.confidence,
    evidence_count = EXCLUDED.evidence_count,
    error_count = EXCLUDED.error_count,
    accuracy = EXCLUDED.accuracy,
    category_stats = EXCLUDED.category_stats,
    policy_version = EXCLUDED.policy_version,
    updated_at = EXCLUDED.updated_at;

  RETURN jsonb_build_object(
    'conceptId', p_concept_id,
    'courseId', v_course_id,
    'difficultyType', v_diagnosed_type,
    'status', v_status,
    'confidence', v_confidence,
    'evidenceCount', v_evidence_count,
    'errorCount', v_error_count,
    'accuracy', v_accuracy,
    'categoryStats', v_category_stats,
    'policyVersion', 'aite-diagnosis-v1',
    'updatedAt', v_updated_at
  );
END;
$$;

-- --------------------------------------------------------------------
-- RPC: recompute and persist the deterministic difficulty diagnosis from
-- the latest server-recorded item responses. Server-only.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aite_diagnose_difficulty(
  p_user_id UUID,
  p_course_id TEXT,
  p_concept_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_course_id TEXT := COALESCE(NULLIF(btrim(COALESCE(p_course_id, '')), ''), 'tree-graph-traversals');
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'AITE diagnosis is server-only' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_concept_id IS NULL OR btrim(p_concept_id) = '' THEN
    RAISE EXCEPTION 'concept_id is required' USING ERRCODE = '22023';
  END IF;

  RETURN public.apply_aite_difficulty_diagnosis(
    p_user_id, v_course_id, p_concept_id, NULL
  );
END;
$$;

-- --------------------------------------------------------------------
-- RPC: append an outcome, item-level evidence, bandit update, mastery
-- update, and episode transition atomically. Server-only. The score is
-- computed in SQL from the server-recorded quiz attempt answers.
-- Idempotent on submission_id and decision_event_id.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aite_log_outcome(
  p_user_id UUID,
  p_course_id TEXT,
  p_concept_id TEXT,
  p_phase TEXT,
  p_submission_id TEXT,
  p_attempt_id UUID,
  p_episode_id BIGINT DEFAULT NULL,
  p_decision_event_id BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_attempt public.aite_quiz_attempts;
  v_episode_id BIGINT := p_episode_id;
  v_group TEXT;
  v_arm TEXT := 'video';
  v_propensity NUMERIC(8,6) := 1.0;
  v_eligible TEXT[] := ARRAY['video'];
  v_excluded TEXT[] := '{}';
  v_round INT := 0;
  v_decision RECORD;
  v_existing RECORD;
  v_event_id BIGINT;
  v_score NUMERIC(5,4);
  v_reward NUMERIC(5,4);
  v_mastery BOOLEAN;
  v_next_round INT;
  v_status TEXT;
  v_pre NUMERIC(5,4);
  v_ep_concept TEXT;
  v_ep_status TEXT;
  v_ep_rounds INT;
  v_delayed_due TIMESTAMPTZ;
  v_failed_arms TEXT[] := '{}';
  v_policy_version TEXT := 'aite-phase0-v1';
  v_catalog_version TEXT := 'catalog-2026-12-17';
  v_assignment_probability NUMERIC(6,5) := 0.5;
  v_correct_count INT := 0;
  v_total_questions INT := 0;
  v_missing_answers BOOLEAN := false;
  v_knowledge JSONB;
  v_diagnosis JSONB := NULL;
  v_prior_difficulty TEXT := NULL;
  v_assessment_difficulty TEXT := NULL;
  v_assessment_level NUMERIC;
  v_metadata_count INT := 0;
  v_history_id BIGINT := NULL;
  v_time_spent_seconds INT := 0;
  v_attempt_count INT := 1;
  v_max_rounds CONSTANT INT := 3; -- keep in sync with MAX_INTERVENTION_ROUNDS
  v_mastery_threshold CONSTANT NUMERIC := 0.8; -- keep in sync with MASTERY_THRESHOLD
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'AITE writes are server-only' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_phase NOT IN ('pre', 'post', 'delayed') THEN
    RAISE EXCEPTION 'Invalid quiz phase' USING ERRCODE = '22023';
  END IF;
  IF p_submission_id IS NULL OR length(p_submission_id) < 8 THEN
    RAISE EXCEPTION 'submission_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_concept_id IS NULL OR btrim(p_concept_id) = '' THEN
    RAISE EXCEPTION 'concept_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_attempt_id IS NULL THEN
    RAISE EXCEPTION 'attempt_id is required' USING ERRCODE = '22023';
  END IF;

  -- Idempotent replay: return the originally recorded values before touching
  -- the attempt or any aggregate state.
  SELECT id, user_id, post_score, delayed_score, pre_score, mastery_achieved,
         round, experiment_group, episode_id
    INTO v_existing
  FROM public.aite_events
  WHERE submission_id = p_submission_id;

  IF FOUND THEN
    IF v_existing.user_id <> p_user_id THEN
      RAISE EXCEPTION 'submission_id is already in use' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object(
      'recorded', true,
      'duplicate', true,
      'eventId', v_existing.id,
      'score', COALESCE(v_existing.post_score, v_existing.delayed_score, v_existing.pre_score, 0),
      'masteryAchieved', COALESCE(v_existing.mastery_achieved, false),
      'round', v_existing.round,
      'experimentGroup', v_existing.experiment_group,
      'episodeId', v_existing.episode_id,
      'correctCount', NULL,
      'totalQuestions', NULL,
      'difficultyDiagnosis', NULL,
      'interventionHistoryId', NULL
    );
  END IF;

  SELECT * INTO v_attempt
  FROM public.aite_quiz_attempts
  WHERE id = p_attempt_id AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND OR v_attempt.concept_id <> p_concept_id OR v_attempt.phase <> p_phase THEN
    RAISE EXCEPTION 'Quiz attempt not found for this user/concept/phase' USING ERRCODE = '42501';
  END IF;
  IF v_attempt.consumed_at IS NOT NULL THEN
    IF v_attempt.consumed_submission_id = p_submission_id THEN
      SELECT id, user_id, post_score, delayed_score, pre_score, mastery_achieved,
             round, experiment_group, episode_id
        INTO v_existing
      FROM public.aite_events
      WHERE submission_id = p_submission_id;
      IF FOUND AND v_existing.user_id = p_user_id THEN
        RETURN jsonb_build_object(
          'recorded', true,
          'duplicate', true,
          'eventId', v_existing.id,
          'score', COALESCE(v_existing.post_score, v_existing.delayed_score, v_existing.pre_score, 0),
          'masteryAchieved', COALESCE(v_existing.mastery_achieved, false),
          'round', v_existing.round,
          'experimentGroup', v_existing.experiment_group,
          'episodeId', v_existing.episode_id,
          'correctCount', NULL,
          'totalQuestions', NULL,
          'difficultyDiagnosis', NULL,
          'interventionHistoryId', NULL
        );
      END IF;
    END IF;
    RAISE EXCEPTION 'Quiz attempt has already been submitted' USING ERRCODE = '22023';
  END IF;
  IF v_attempt.expires_at <= now() THEN
    RAISE EXCEPTION 'Quiz attempt has expired' USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM unnest(v_attempt.question_ids) AS q(qid)
    WHERE NOT (v_attempt.answers ? q.qid)
  ) INTO v_missing_answers;
  IF v_missing_answers THEN
    RAISE EXCEPTION 'All quiz questions must be answered before submitting the outcome' USING ERRCODE = '22023';
  END IF;

  SELECT
    (count(*) FILTER (WHERE COALESCE(
      NULLIF(v_attempt.answers -> q.qid ->> 'selectedIndex', '')::int =
      NULLIF(v_attempt.answers -> q.qid ->> 'correctIndex', '')::int,
      false
    )))::int,
    count(*)::int
  INTO v_correct_count, v_total_questions
  FROM unnest(v_attempt.question_ids) AS q(qid);

  IF v_total_questions = 0 THEN
    RAISE EXCEPTION 'Quiz attempt has no questions' USING ERRCODE = '22023';
  END IF;

  v_score := round(v_correct_count::numeric / v_total_questions, 4);
  v_score := LEAST(1, GREATEST(0, v_score));
  v_reward := v_score;
  -- Mastery is derived strictly from the unseen quiz score, never from a
  -- client flag or from activity completion.
  v_mastery := v_score >= v_mastery_threshold;

  IF p_phase = 'post' THEN
    IF p_decision_event_id IS NULL THEN
      RAISE EXCEPTION 'decision_event_id is required for post outcomes' USING ERRCODE = '22023';
    END IF;

    SELECT id, episode_id, chosen_arm, propensity, eligible_arms, excluded_arms,
           round, experiment_group
      INTO v_decision
    FROM public.aite_events
    WHERE id = p_decision_event_id
      AND user_id = p_user_id
      AND concept_id = p_concept_id
      AND event_type = 'decision';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Decision event not found for this user and concept' USING ERRCODE = '42501';
    END IF;
    IF v_decision.episode_id IS NULL THEN
      RAISE EXCEPTION 'Decision event is not attached to an episode' USING ERRCODE = '22023';
    END IF;
    IF p_episode_id IS NOT NULL AND p_episode_id <> v_decision.episode_id THEN
      RAISE EXCEPTION 'episode_id does not match the decision event' USING ERRCODE = '22023';
    END IF;

    v_episode_id := v_decision.episode_id;
    v_group := v_decision.experiment_group;
    v_arm := v_decision.chosen_arm;
    v_propensity := v_decision.propensity;
    v_eligible := COALESCE(v_decision.eligible_arms, '{}');
    v_excluded := COALESCE(v_decision.excluded_arms, '{}');
    v_round := COALESCE(v_decision.round, 0);
  ELSIF p_phase = 'delayed' THEN
    SELECT experiment_group, last_arm, delayed_due_at
      INTO v_group, v_arm, v_delayed_due
    FROM public.concept_mastery
    WHERE user_id = p_user_id AND concept_id = p_concept_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'No mastered concept found for a delayed retention check' USING ERRCODE = '22023';
    END IF;
    IF v_delayed_due IS NULL THEN
      RAISE EXCEPTION 'Delayed retention check has already been completed' USING ERRCODE = '22023';
    END IF;
    IF v_delayed_due > now() THEN
      RAISE EXCEPTION 'Delayed retention check is not due yet' USING ERRCODE = '22023';
    END IF;

    v_eligible := '{}';
    v_excluded := '{}';
    v_round := 0;
  ELSE
    v_group := CASE
      WHEN (get_byte(decode(md5(p_user_id::text || '|' || p_concept_id), 'hex'), 15) % 2) = 1
      THEN 'aite' ELSE 'control'
    END;
    v_arm := 'video';
    v_propensity := 1.0;
    v_eligible := ARRAY['video'];
    v_excluded := '{}';
    v_round := 0;
  END IF;

  IF v_episode_id IS NOT NULL THEN
    SELECT concept_id, pre_score, policy_version, catalog_version,
           assignment_probability, failed_arms, status, rounds_used
      INTO v_ep_concept, v_pre, v_policy_version, v_catalog_version,
           v_assignment_probability, v_failed_arms, v_ep_status, v_ep_rounds
    FROM public.aite_episodes
    WHERE id = v_episode_id AND user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND OR v_ep_concept <> p_concept_id THEN
      RAISE EXCEPTION 'Episode not found for this user and concept' USING ERRCODE = '42501';
    END IF;
    IF p_phase = 'post' THEN
      IF v_ep_status <> 'active' THEN
        RAISE EXCEPTION 'Episode is not active (status=%)', v_ep_status USING ERRCODE = '22023';
      END IF;
      IF COALESCE(v_decision.round, 0) <> v_ep_rounds THEN
        RAISE EXCEPTION 'Decision event is stale for the current episode round' USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  IF p_phase = 'post' AND v_episode_id IS NULL THEN
    RAISE EXCEPTION 'A post outcome requires an episode' USING ERRCODE = '22023';
  END IF;

  IF (SELECT count(*) FROM public.aite_events
      WHERE user_id = p_user_id AND event_type = 'outcome'
        AND created_at > now() - interval '1 minute') >= 10
     OR (SELECT count(*) FROM public.aite_events
         WHERE user_id = p_user_id AND event_type = 'outcome'
           AND created_at > now() - interval '1 hour') >= 60 THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = '54000';
  END IF;

  -- Capture the diagnosis that was active before this outcome updates it (used
  -- as the intervention-triggering difficulty on the history row).
  IF p_phase = 'post' THEN
    SELECT d.difficulty_type INTO v_prior_difficulty
    FROM public.concept_difficulty_diagnosis d
    WHERE d.user_id = p_user_id AND d.concept_id = p_concept_id;
  END IF;

  v_time_spent_seconds := LEAST(
    86400,
    GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (now() - v_attempt.created_at))))::int
  );

  UPDATE public.aite_quiz_attempts
  SET consumed_at = now(),
      consumed_submission_id = p_submission_id
  WHERE id = v_attempt.id
    AND consumed_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quiz attempt has already been submitted' USING ERRCODE = '22023';
  END IF;

  BEGIN
    INSERT INTO public.aite_events (
      user_id, course_id, concept_id, event_type, experiment_group,
      round, quiz_phase, eligible_arms, excluded_arms, chosen_arm, propensity,
      pre_score, post_score, delayed_score, reward, mastery_achieved,
      decision_event_id, submission_id, episode_id,
      policy_version, catalog_version, assignment_probability, metadata
    ) VALUES (
      p_user_id, COALESCE(p_course_id, 'tree-graph-traversals'), p_concept_id, 'outcome', COALESCE(v_group, 'control'),
      v_round, p_phase, v_eligible, v_excluded, COALESCE(v_arm, 'video'), v_propensity,
      CASE WHEN p_phase = 'pre' THEN v_score ELSE v_pre END,
      CASE WHEN p_phase = 'post' THEN v_score ELSE NULL END,
      CASE WHEN p_phase = 'delayed' THEN v_score ELSE NULL END,
      v_reward, v_mastery,
      p_decision_event_id, p_submission_id, v_episode_id,
      v_policy_version, v_catalog_version, v_assignment_probability, '{}'::jsonb
    )
    RETURNING id INTO v_event_id;
  EXCEPTION WHEN unique_violation THEN
    SELECT id, post_score, delayed_score, pre_score, mastery_achieved,
           round, experiment_group, episode_id
      INTO v_existing
    FROM public.aite_events
    WHERE user_id = p_user_id
      AND (
        submission_id = p_submission_id
        OR (p_decision_event_id IS NOT NULL AND decision_event_id = p_decision_event_id)
      )
    ORDER BY id DESC
    LIMIT 1;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'recorded', true,
        'duplicate', true,
        'eventId', v_existing.id,
        'score', COALESCE(v_existing.post_score, v_existing.delayed_score, v_existing.pre_score, 0),
        'masteryAchieved', COALESCE(v_existing.mastery_achieved, false),
        'round', v_existing.round,
        'experimentGroup', v_existing.experiment_group,
        'episodeId', v_existing.episode_id,
        'correctCount', NULL,
        'totalQuestions', NULL,
        'difficultyDiagnosis', NULL,
        'interventionHistoryId', NULL
      );
    END IF;
    RAISE;
  END;

  -- Item-level evidence is derived from the server-recorded attempt answers.
  INSERT INTO public.quiz_item_responses (
    submission_id, user_id, course_id, concept_id, phase,
    item_id, selected_index, correct_index, is_correct, response_time_ms
  )
  SELECT
    p_submission_id, p_user_id, COALESCE(p_course_id, 'tree-graph-traversals'), p_concept_id, p_phase,
    q.qid,
    NULLIF(v_attempt.answers -> q.qid ->> 'selectedIndex', '')::int,
    NULLIF(v_attempt.answers -> q.qid ->> 'correctIndex', '')::int,
    COALESCE(
      NULLIF(v_attempt.answers -> q.qid ->> 'selectedIndex', '')::int =
      NULLIF(v_attempt.answers -> q.qid ->> 'correctIndex', '')::int,
      false
    ),
    NULL
  FROM unnest(v_attempt.question_ids) AS q(qid)
  WHERE v_attempt.answers ? q.qid
  ON CONFLICT (submission_id, item_id) DO NOTHING;

  -- Phase 1: update server-owned BKT-lite knowledge state from this
  -- submission's item-level responses before evaluating trigger rules.
  v_knowledge := public.apply_aite_knowledge_update(
    p_user_id,
    COALESCE(p_course_id, 'tree-graph-traversals'),
    p_concept_id,
    p_phase,
    p_submission_id,
    v_attempt.question_ids
  );

  -- Phase 2: deterministic difficulty diagnosis from the same server-recorded
  -- item responses + server-owned question metadata.
  v_diagnosis := public.apply_aite_difficulty_diagnosis(
    p_user_id,
    COALESCE(p_course_id, 'tree-graph-traversals'),
    p_concept_id,
    p_submission_id
  );

  -- Assessment difficulty is derived from the metadata of the attempted items
  -- (easy=1, medium=2, hard=3; average <1.75 easy, <2.5 medium, else hard).
  SELECT avg(CASE m.difficulty WHEN 'hard' THEN 3 WHEN 'medium' THEN 2 ELSE 1 END),
         count(*)::int
    INTO v_assessment_level, v_metadata_count
  FROM unnest(v_attempt.question_ids) AS q(qid)
  JOIN public.aite_quiz_item_metadata m ON m.item_id = q.qid;
  IF v_metadata_count > 0 AND v_assessment_level IS NOT NULL THEN
    v_assessment_difficulty := CASE
      WHEN v_assessment_level >= 2.5 THEN 'hard'
      WHEN v_assessment_level >= 1.75 THEN 'medium'
      ELSE 'easy'
    END;
  END IF;

  IF v_group = 'aite' AND p_phase = 'post' THEN
    PERFORM public.record_aite_bandit_outcome(p_concept_id, v_arm, v_mastery, v_reward);
  ELSIF v_group = 'aite' AND p_phase = 'delayed' THEN
    PERFORM public.record_aite_delayed_outcome(p_concept_id, v_arm, v_mastery, v_reward);
  END IF;

  IF p_phase = 'post' THEN
    v_next_round := v_round + 1;
    v_status := CASE
      WHEN v_mastery THEN 'mastered'
      WHEN v_next_round >= v_max_rounds THEN 'escalated'
      ELSE 'active'
    END;

    -- Phase 2: append the intervention history row (preserved, append-only).
    SELECT count(*)::int INTO v_attempt_count
    FROM public.aite_events
    WHERE user_id = p_user_id
      AND concept_id = p_concept_id
      AND event_type = 'outcome'
      AND quiz_phase = 'post';

    INSERT INTO public.aite_intervention_history (
      user_id, course_id, concept_id, episode_id, decision_event_id, outcome_event_id,
      submission_id, intervention, difficulty_type, pre_score, post_score, score_change,
      assessment_difficulty, assessment_item_count, time_spent_seconds, attempt_count,
      round, mastery_achieved, experiment_group, created_at
    ) VALUES (
      p_user_id, COALESCE(p_course_id, 'tree-graph-traversals'), p_concept_id, v_episode_id,
      p_decision_event_id, v_event_id, p_submission_id, COALESCE(v_arm, 'video'),
      COALESCE(v_prior_difficulty, v_diagnosis->>'difficultyType'),
      v_pre, v_score, CASE WHEN v_pre IS NULL THEN NULL ELSE (v_score - v_pre) END,
      v_assessment_difficulty, v_total_questions, v_time_spent_seconds,
      GREATEST(v_attempt_count, 1), v_round, v_mastery, COALESCE(v_group, 'control'), now()
    )
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_history_id;

    INSERT INTO public.concept_mastery (
      user_id, concept_id, course_id, last_arm, experiment_group,
      pre_score, current_mastery, delayed_score, delayed_due_at,
      rounds_used, escalated_to_faculty, updated_at
    ) VALUES (
      p_user_id, p_concept_id, COALESCE(p_course_id, 'tree-graph-traversals'), v_arm, COALESCE(v_group, 'control'),
      v_pre, v_score, NULL,
      CASE WHEN v_mastery THEN now() + interval '3 days' ELSE NULL END,
      v_next_round, (NOT v_mastery AND v_next_round >= v_max_rounds), now()
    )
    ON CONFLICT (user_id, concept_id) DO UPDATE SET
      course_id = EXCLUDED.course_id,
      last_arm = EXCLUDED.last_arm,
      experiment_group = EXCLUDED.experiment_group,
      pre_score = COALESCE(public.concept_mastery.pre_score, EXCLUDED.pre_score),
      current_mastery = EXCLUDED.current_mastery,
      delayed_due_at = EXCLUDED.delayed_due_at,
      rounds_used = EXCLUDED.rounds_used,
      escalated_to_faculty = EXCLUDED.escalated_to_faculty,
      updated_at = now();

    IF v_episode_id IS NOT NULL THEN
      UPDATE public.aite_episodes
      SET rounds_used = v_next_round,
          failed_arms = CASE
            WHEN v_group = 'aite' AND NOT v_mastery
              THEN (SELECT COALESCE(array_agg(DISTINCT a), '{}'::text[]) FROM unnest(v_failed_arms || v_arm) AS a)
            ELSE v_failed_arms
          END,
          status = v_status,
          ended_at = CASE WHEN v_status IN ('mastered', 'escalated') THEN now() ELSE NULL END,
          updated_at = now()
      WHERE id = v_episode_id AND user_id = p_user_id;
    END IF;
  ELSIF p_phase = 'delayed' THEN
    UPDATE public.concept_mastery
    SET delayed_score = v_score, delayed_due_at = NULL, updated_at = now()
    WHERE user_id = p_user_id AND concept_id = p_concept_id;
  ELSE
    IF v_episode_id IS NOT NULL THEN
      UPDATE public.aite_episodes
      SET pre_score = v_score, updated_at = now()
      WHERE id = v_episode_id AND user_id = p_user_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'recorded', true,
    'duplicate', false,
    'eventId', v_event_id,
    'score', v_score,
    'masteryAchieved', v_mastery,
    'round', v_round,
    'experimentGroup', COALESCE(v_group, 'control'),
    'episodeId', v_episode_id,
    'correctCount', v_correct_count,
    'totalQuestions', v_total_questions,
    'knowledgeState', v_knowledge,
    'difficultyDiagnosis', v_diagnosis,
    'interventionHistoryId', v_history_id
  );
END;
$$;

-- --------------------------------------------------------------------
-- RPC: append resource / hint / trigger events to the same episode log.
-- Server-only. Activity completion is never treated as mastery.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aite_log_resource_event(
  p_user_id UUID,
  p_episode_id BIGINT,
  p_event_type TEXT,
  p_resource_id TEXT DEFAULT NULL,
  p_arm TEXT DEFAULT NULL,
  p_hint_level INT DEFAULT NULL,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ep public.aite_episodes;
  v_arm TEXT;
  v_event_id BIGINT;
  v_metadata JSONB := COALESCE(p_metadata, '{}'::jsonb);
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'AITE writes are server-only' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required' USING ERRCODE = '22023';
  END IF;
  IF p_event_type NOT IN ('resource_started', 'resource_completed', 'hint_requested', 'trigger_fired') THEN
    RAISE EXCEPTION 'Invalid resource event type' USING ERRCODE = '22023';
  END IF;
  IF p_hint_level IS NOT NULL AND (p_hint_level < 1 OR p_hint_level > 20) THEN
    RAISE EXCEPTION 'hint_level is out of range' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(v_metadata) <> 'object' THEN
    RAISE EXCEPTION 'metadata must be a JSON object' USING ERRCODE = '22023';
  END IF;
  IF octet_length(v_metadata::text) > 4096 THEN
    RAISE EXCEPTION 'metadata is too large' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_ep
  FROM public.aite_episodes
  WHERE id = p_episode_id
  FOR UPDATE;

  IF NOT FOUND OR v_ep.user_id <> p_user_id THEN
    RAISE EXCEPTION 'Episode not found for this user' USING ERRCODE = '42501';
  END IF;
  IF v_ep.status <> 'active' THEN
    RAISE EXCEPTION 'Episode is not active (status=%)', v_ep.status USING ERRCODE = '22023';
  END IF;

  IF (SELECT count(*) FROM public.aite_events
      WHERE user_id = p_user_id
        AND event_type IN ('resource_started', 'resource_completed', 'hint_requested', 'trigger_fired')
        AND created_at > now() - interval '1 minute') >= 60 THEN
    RAISE EXCEPTION 'Rate limit exceeded' USING ERRCODE = '54000';
  END IF;

  SELECT chosen_arm INTO v_arm
  FROM public.aite_events
  WHERE episode_id = v_ep.id AND event_type = 'decision'
  ORDER BY id DESC
  LIMIT 1;
  IF v_arm IS NULL THEN
    v_arm := COALESCE(p_arm, 'video');
  END IF;

  INSERT INTO public.aite_events (
    user_id, course_id, concept_id, event_type, experiment_group,
    round, quiz_phase, eligible_arms, excluded_arms, chosen_arm, propensity,
    episode_id, resource_id, hint_level, policy_version, catalog_version,
    assignment_probability, metadata
  ) VALUES (
    p_user_id, v_ep.course_id, v_ep.concept_id, p_event_type, v_ep.experiment_group,
    v_ep.rounds_used, 'post', '{}', v_ep.failed_arms, v_arm, 1.0,
    v_ep.id, p_resource_id, p_hint_level, v_ep.policy_version, v_ep.catalog_version,
    v_ep.assignment_probability, v_metadata
  )
  RETURNING id INTO v_event_id;

  RETURN v_event_id;
END;
$$;

-- --------------------------------------------------------------------
-- Pooled bandit updates. alpha/beta are selection beliefs; trials/successes
-- are observed counts. Immediate and delayed outcomes are counted separately.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_aite_bandit_outcome(
  p_concept_id TEXT,
  p_arm TEXT,
  p_success BOOLEAN,
  p_reward NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.concept_bandit_state (
    concept_id, arm, alpha, beta, pulls, total_reward, trials, successes, updated_at
  ) VALUES (
    p_concept_id,
    p_arm,
    1 + CASE WHEN p_success THEN 1 ELSE 0 END,
    1 + CASE WHEN p_success THEN 0 ELSE 1 END,
    1,
    COALESCE(p_reward, 0),
    1,
    CASE WHEN p_success THEN 1 ELSE 0 END,
    now()
  )
  ON CONFLICT (concept_id, arm) DO UPDATE SET
    alpha        = public.concept_bandit_state.alpha + CASE WHEN p_success THEN 1 ELSE 0 END,
    beta         = public.concept_bandit_state.beta + CASE WHEN p_success THEN 0 ELSE 1 END,
    pulls        = public.concept_bandit_state.pulls + 1,
    total_reward = public.concept_bandit_state.total_reward + COALESCE(p_reward, 0),
    trials       = public.concept_bandit_state.trials + 1,
    successes    = public.concept_bandit_state.successes + CASE WHEN p_success THEN 1 ELSE 0 END,
    updated_at   = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.record_aite_delayed_outcome(
  p_concept_id TEXT,
  p_arm TEXT,
  p_retained BOOLEAN,
  p_delayed_score NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.concept_bandit_state
  SET
    alpha             = alpha + CASE WHEN p_retained THEN 1 ELSE 0 END,
    beta              = beta + CASE WHEN p_retained THEN 0 ELSE 1 END,
    total_reward      = total_reward + (COALESCE(p_delayed_score, 0) * 0.5),
    delayed_trials    = delayed_trials + 1,
    delayed_successes = delayed_successes + CASE WHEN p_retained THEN 1 ELSE 0 END,
    updated_at        = now()
  WHERE concept_id = p_concept_id AND arm = p_arm;
END;
$$;

-- --------------------------------------------------------------------
-- RPC: terminate an active episode into faculty escalation. Server-only.
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.aite_escalate_episode(
  p_user_id UUID,
  p_episode_id BIGINT,
  p_reason TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ep public.aite_episodes;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'AITE writes are server-only' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_ep
  FROM public.aite_episodes
  WHERE id = p_episode_id
  FOR UPDATE;

  IF NOT FOUND OR v_ep.user_id <> p_user_id THEN
    RAISE EXCEPTION 'Episode not found for this user' USING ERRCODE = '42501';
  END IF;
  IF v_ep.status = 'escalated' THEN
    RETURN;
  END IF;
  IF v_ep.status <> 'active' THEN
    RAISE EXCEPTION 'Only an active episode can be escalated (status=%)', v_ep.status USING ERRCODE = '22023';
  END IF;

  UPDATE public.aite_episodes
  SET status = 'escalated', ended_at = now(), updated_at = now()
  WHERE id = v_ep.id AND user_id = p_user_id;

  UPDATE public.concept_mastery
  SET escalated_to_faculty = true, updated_at = now()
  WHERE user_id = p_user_id AND concept_id = v_ep.concept_id;

  INSERT INTO public.aite_events (
    user_id, course_id, concept_id, event_type, experiment_group,
    round, quiz_phase, eligible_arms, excluded_arms, chosen_arm, propensity,
    episode_id, policy_version, catalog_version, assignment_probability, metadata
  ) VALUES (
    p_user_id, v_ep.course_id, v_ep.concept_id, 'escalated', v_ep.experiment_group,
    v_ep.rounds_used, 'post', '{}', v_ep.failed_arms, 'ai_tutor', 1.0,
    v_ep.id, v_ep.policy_version, v_ep.catalog_version, v_ep.assignment_probability,
    jsonb_build_object('reason', p_reason)
  );
END;
$$;

-- Internal bandit mutators are only called from the security-definer outcome RPC.
REVOKE ALL ON FUNCTION public.record_aite_bandit_outcome(TEXT, TEXT, BOOLEAN, NUMERIC) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_aite_delayed_outcome(TEXT, TEXT, BOOLEAN, NUMERIC) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.apply_aite_knowledge_update(UUID, TEXT, TEXT, TEXT, TEXT, TEXT[]) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.apply_aite_difficulty_diagnosis(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;

-- Server-only execute grants: the Next.js API routes verify the learner with
-- the cookie session, then call these RPCs with the service-role client.
REVOKE ALL ON FUNCTION public.aite_create_or_get_quiz_attempt(UUID, TEXT, TEXT, TEXT, TEXT[], INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aite_record_quiz_answer(UUID, UUID, TEXT, TEXT, TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aite_start_or_resume_episode(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aite_log_decision(UUID, BIGINT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aite_log_outcome(UUID, TEXT, TEXT, TEXT, TEXT, UUID, BIGINT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aite_log_resource_event(UUID, BIGINT, TEXT, TEXT, TEXT, INT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aite_escalate_episode(UUID, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aite_evaluate_trigger(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.aite_diagnose_difficulty(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.aite_create_or_get_quiz_attempt(UUID, TEXT, TEXT, TEXT, TEXT[], INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.aite_record_quiz_answer(UUID, UUID, TEXT, TEXT, TEXT, INT, INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.aite_start_or_resume_episode(UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.aite_log_decision(UUID, BIGINT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.aite_log_outcome(UUID, TEXT, TEXT, TEXT, TEXT, UUID, BIGINT, BIGINT) TO service_role;
GRANT EXECUTE ON FUNCTION public.aite_log_resource_event(UUID, BIGINT, TEXT, TEXT, TEXT, INT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.aite_escalate_episode(UUID, BIGINT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.aite_evaluate_trigger(UUID, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.aite_diagnose_difficulty(UUID, TEXT, TEXT) TO service_role;

CREATE INDEX IF NOT EXISTS idx_aite_events_concept ON public.aite_events(concept_id, experiment_group, round);
CREATE INDEX IF NOT EXISTS idx_aite_events_user ON public.aite_events(user_id, concept_id);
CREATE INDEX IF NOT EXISTS idx_aite_events_episode ON public.aite_events(episode_id);
CREATE INDEX IF NOT EXISTS idx_concept_mastery_due ON public.concept_mastery(user_id, delayed_due_at);
