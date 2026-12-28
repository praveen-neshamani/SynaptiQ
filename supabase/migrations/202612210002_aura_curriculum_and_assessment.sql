-- =====================================================================
-- AURA Migration 0002: Curriculum, PKG Source Edges & Assessment Engine
-- =====================================================================

-- ---------------------------------------------------------------------
-- Curriculum Hierarchy: Course -> Chapters -> Concepts -> Objectives
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS aura.chapters (
  id          TEXT PRIMARY KEY,              -- e.g. 'ch01-arrays' .. 'ch10-sliding-window'
  course_id   TEXT NOT NULL REFERENCES aura.courses(id) ON DELETE CASCADE,
  seq_order   INT NOT NULL CHECK (seq_order > 0), -- display order != prerequisite order
  title       TEXT NOT NULL,
  description TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (course_id, seq_order)
);

CREATE TABLE IF NOT EXISTS aura.concepts (
  id                  TEXT PRIMARY KEY,      -- stable shared ID across PG & Neo4j
  course_id           TEXT NOT NULL REFERENCES aura.courses(id) ON DELETE CASCADE,
  chapter_id          TEXT REFERENCES aura.chapters(id) ON DELETE SET NULL,
  title               TEXT NOT NULL,
  description         TEXT,
  concept_is_code     BOOLEAN NOT NULL DEFAULT false,
  concept_is_abstract BOOLEAN NOT NULL DEFAULT false,
  decay_lambda        NUMERIC(8,6) NOT NULL DEFAULT 0.030000 CHECK (decay_lambda >= 0),
  mastery_target      NUMERIC(4,3) NOT NULL DEFAULT 0.850 CHECK (mastery_target BETWEEN 0.5 AND 1.0),
  embedding           vector(1536),          -- pgvector; nullable until embedding model locked
  metadata            JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Authoritative PG prerequisite edges (mirrors Neo4j PREREQUISITE_OF)
CREATE TABLE IF NOT EXISTS aura.concept_prerequisites (
  concept_id              TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  prerequisite_concept_id TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  weight                  NUMERIC(4,3) NOT NULL DEFAULT 1.000 CHECK (weight BETWEEN 0 AND 1),
  rationale               TEXT,
  edge_version            INT NOT NULL DEFAULT 1,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (concept_id <> prerequisite_concept_id),
  PRIMARY KEY (concept_id, prerequisite_concept_id)
);

CREATE TABLE IF NOT EXISTS aura.learning_objectives (
  id          TEXT PRIMARY KEY,
  concept_id  TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  statement   TEXT NOT NULL,
  rubric      JSONB NOT NULL DEFAULT '{}'::JSONB,
  bloom_level TEXT CHECK (bloom_level IN ('remember','understand','apply','analyze','evaluate','create')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Exactly 10 interactive tool categories + video segments
-- Note: Spot Errors & Fill Missing Code are two modes of `code_debug_complete`
CREATE TABLE IF NOT EXISTS aura.learning_resources (
  id               TEXT PRIMARY KEY,
  concept_id       TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  objective_id     TEXT REFERENCES aura.learning_objectives(id) ON DELETE SET NULL,
  tool_category    TEXT NOT NULL CHECK (tool_category IN (
                     'video', 'simulator', 'flashcards', 'ai_tutor', 'game',
                     'tracer', 'solved_example', 'code_debug_complete',
                     'podcast', 'text_learning', 'feynman'
                   )),
  mode             TEXT,                     -- video: 'fundamentals'|'operations'|'complexity'|'applications'; debug: 'spot_errors'|'fill_missing_code'
  title            TEXT NOT NULL,
  description      TEXT,
  difficulty       TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
  provider         TEXT NOT NULL CHECK (provider IN ('youtube', 'supabase_storage', 'internal', 'external')),
  external_ref     TEXT,                     -- YouTube video ID or storage path (never raw video bytes)
  duration_seconds INT CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  is_passive       BOOLEAN NOT NULL DEFAULT false,
  requires_audio   BOOLEAN NOT NULL DEFAULT false,
  requires_mic     BOOLEAN NOT NULL DEFAULT false,
  content_payload  JSONB NOT NULL DEFAULT '{}'::JSONB,
  review_status    TEXT NOT NULL DEFAULT 'draft' CHECK (review_status IN ('draft', 'approved', 'archived')),
  embedding        vector(1536),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Assessment Engine (EXACTLY 5 categories per §11)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS aura.assessments (
  id            TEXT PRIMARY KEY,
  course_id     TEXT NOT NULL REFERENCES aura.courses(id) ON DELETE CASCADE,
  chapter_id    TEXT REFERENCES aura.chapters(id) ON DELETE SET NULL,
  category      TEXT NOT NULL CHECK (category IN ('objective', 'programming', 'application', 'diagnostic', 'adaptive')),
  title         TEXT NOT NULL,
  phase         TEXT CHECK (phase IN ('pre', 'post', 'confirmation', 'revision', 'practice', 'diagnostic')),
  config        JSONB NOT NULL DEFAULT '{}'::JSONB,
  review_status TEXT NOT NULL DEFAULT 'approved' CHECK (review_status IN ('draft', 'approved', 'archived')),
  created_by    UUID REFERENCES aura.users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aura.question_bank (
  id                TEXT PRIMARY KEY,
  category          TEXT NOT NULL CHECK (category IN ('objective', 'programming', 'application', 'diagnostic', 'adaptive')),
  item_format       TEXT NOT NULL CHECK (item_format IN ('mcq', 'multi_select', 'true_false', 'code', 'scenario')),
  difficulty        TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
  difficulty_type   TEXT NOT NULL CHECK (difficulty_type IN ('conceptual', 'recall', 'visualization', 'procedural', 'programming', 'application')),
  phase_pool        TEXT CHECK (phase_pool IN ('pre', 'post', 'delayed', 'confirmation', 'diagnostic', 'practice')),
  prompt            TEXT NOT NULL,
  options           JSONB,                   -- client-safe choices (no correct flags)
  correct_answer    JSONB NOT NULL,          -- SERVER-ONLY; never exposed to browser
  rubric            JSONB,                   -- objective/rubric grounding for LLM evaluation
  hints             JSONB NOT NULL DEFAULT '[]'::JSONB, -- array of {level, kind: 'nudge'|'reveal', text}
  expected_time_sec INT NOT NULL DEFAULT 60 CHECK (expected_time_sec > 0),
  explanation       TEXT,
  ai_generated      BOOLEAN NOT NULL DEFAULT false,
  reviewed_by       UUID REFERENCES aura.users(id) ON DELETE SET NULL,
  review_status     TEXT NOT NULL DEFAULT 'approved' CHECK (review_status IN ('draft', 'approved', 'archived')),
  embedding         vector(1536),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS aura.question_concept_map (
  question_id     TEXT NOT NULL REFERENCES aura.question_bank(id) ON DELETE CASCADE,
  concept_id      TEXT NOT NULL REFERENCES aura.concepts(id) ON DELETE CASCADE,
  is_primary      BOOLEAN NOT NULL DEFAULT true,
  is_prereq_probe BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (question_id, concept_id)
);

CREATE TABLE IF NOT EXISTS aura.assessment_questions (
  assessment_id TEXT NOT NULL REFERENCES aura.assessments(id) ON DELETE CASCADE,
  question_id   TEXT NOT NULL REFERENCES aura.question_bank(id) ON DELETE RESTRICT,
  seq_order     INT NOT NULL CHECK (seq_order > 0),
  PRIMARY KEY (assessment_id, question_id),
  UNIQUE (assessment_id, seq_order)
);

CREATE TABLE IF NOT EXISTS aura.programming_test_cases (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  question_id   TEXT NOT NULL REFERENCES aura.question_bank(id) ON DELETE CASCADE,
  stdin         TEXT NOT NULL DEFAULT '',
  expected_out  TEXT NOT NULL,
  is_private    BOOLEAN NOT NULL DEFAULT true,
  time_limit_ms INT NOT NULL DEFAULT 2000 CHECK (time_limit_ms BETWEEN 100 AND 15000),
  memory_kb     INT NOT NULL DEFAULT 262144 CHECK (memory_kb BETWEEN 16384 AND 1048576),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_aura_chapters_updated_at ON aura.chapters;
CREATE TRIGGER trg_aura_chapters_updated_at
  BEFORE UPDATE ON aura.chapters FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();

DROP TRIGGER IF EXISTS trg_aura_concepts_updated_at ON aura.concepts;
CREATE TRIGGER trg_aura_concepts_updated_at
  BEFORE UPDATE ON aura.concepts FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();

DROP TRIGGER IF EXISTS trg_aura_resources_updated_at ON aura.learning_resources;
CREATE TRIGGER trg_aura_resources_updated_at
  BEFORE UPDATE ON aura.learning_resources FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();

DROP TRIGGER IF EXISTS trg_aura_assessments_updated_at ON aura.assessments;
CREATE TRIGGER trg_aura_assessments_updated_at
  BEFORE UPDATE ON aura.assessments FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();

DROP TRIGGER IF EXISTS trg_aura_questions_updated_at ON aura.question_bank;
CREATE TRIGGER trg_aura_questions_updated_at
  BEFORE UPDATE ON aura.question_bank FOR EACH ROW EXECUTE FUNCTION aura.set_updated_at();
