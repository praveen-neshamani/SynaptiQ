-- =====================================================================
-- AURA Migration 0008: pgvector HNSW Indexes & Grounded Match RPCs
-- Note: `embedding public.vector(1536)` columns already exist on
--   aura.concepts, aura.learning_resources, aura.question_bank (0002).
--   Extension `vector` (0.8.2) is installed in schema `public`.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Partial HNSW Cosine Indexes (non-null embeddings only; zero bloat)
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_aura_concepts_embedding_hnsw
  ON aura.concepts
  USING hnsw (embedding public.vector_cosine_ops)
  WHERE embedding IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_aura_resources_embedding_hnsw
  ON aura.learning_resources
  USING hnsw (embedding public.vector_cosine_ops)
  WHERE embedding IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_aura_questions_embedding_hnsw
  ON aura.question_bank
  USING hnsw (embedding public.vector_cosine_ops)
  WHERE embedding IS NOT NULL;

-- ---------------------------------------------------------------------
-- 2. Service-Role-Only Cosine Similarity Match RPCs
--    - Strictly SECURITY INVOKER with explicit search_path.
--    - Never returns `correct_answer` or draft/archived content.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION aura.match_concepts(
  p_query_embedding public.vector(1536),
  p_course_id text DEFAULT NULL,
  p_match_threshold double precision DEFAULT 0.5,
  p_match_count integer DEFAULT 5
)
RETURNS TABLE (
  id text,
  course_id text,
  chapter_id text,
  title text,
  description text,
  similarity double precision
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = aura, public, pg_catalog
AS $$
  SELECT
    c.id,
    c.course_id,
    c.chapter_id,
    c.title,
    c.description,
    1.0 - (c.embedding OPERATOR(public.<=>) p_query_embedding) AS similarity
  FROM aura.concepts c
  WHERE c.embedding IS NOT NULL
    AND (p_course_id IS NULL OR c.course_id = p_course_id)
    AND (1.0 - (c.embedding OPERATOR(public.<=>) p_query_embedding))
        >= LEAST(GREATEST(p_match_threshold, 0.0), 1.0)
  ORDER BY c.embedding OPERATOR(public.<=>) p_query_embedding ASC
  LIMIT LEAST(GREATEST(p_match_count, 1), 20);
$$;

CREATE OR REPLACE FUNCTION aura.match_learning_resources(
  p_query_embedding public.vector(1536),
  p_concept_id text DEFAULT NULL,
  p_tool_category text DEFAULT NULL,
  p_match_threshold double precision DEFAULT 0.5,
  p_match_count integer DEFAULT 8
)
RETURNS TABLE (
  id text,
  concept_id text,
  tool_category text,
  mode text,
  title text,
  description text,
  content_payload jsonb,
  similarity double precision
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = aura, public, pg_catalog
AS $$
  SELECT
    r.id,
    r.concept_id,
    r.tool_category,
    r.mode,
    r.title,
    r.description,
    r.content_payload,
    1.0 - (r.embedding OPERATOR(public.<=>) p_query_embedding) AS similarity
  FROM aura.learning_resources r
  WHERE r.embedding IS NOT NULL
    AND r.review_status = 'approved'
    AND (p_concept_id IS NULL OR r.concept_id = p_concept_id)
    AND (p_tool_category IS NULL OR r.tool_category = p_tool_category)
    AND (1.0 - (r.embedding OPERATOR(public.<=>) p_query_embedding))
        >= LEAST(GREATEST(p_match_threshold, 0.0), 1.0)
  ORDER BY r.embedding OPERATOR(public.<=>) p_query_embedding ASC
  LIMIT LEAST(GREATEST(p_match_count, 1), 20);
$$;

CREATE OR REPLACE FUNCTION aura.match_questions(
  p_query_embedding public.vector(1536),
  p_concept_id text DEFAULT NULL,
  p_match_threshold double precision DEFAULT 0.5,
  p_match_count integer DEFAULT 8
)
RETURNS TABLE (
  id text,
  category text,
  item_format text,
  difficulty text,
  prompt text,
  options jsonb,
  similarity double precision
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = aura, public, pg_catalog
AS $$
  SELECT
    q.id,
    q.category,
    q.item_format,
    q.difficulty,
    q.prompt,
    q.options,
    1.0 - (q.embedding OPERATOR(public.<=>) p_query_embedding) AS similarity
  FROM aura.question_bank q
  WHERE q.embedding IS NOT NULL
    AND q.review_status = 'approved'
    AND (
      p_concept_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM aura.question_concept_map qcm
        WHERE qcm.question_id = q.id
          AND qcm.concept_id = p_concept_id
      )
    )
    AND (1.0 - (q.embedding OPERATOR(public.<=>) p_query_embedding))
        >= LEAST(GREATEST(p_match_threshold, 0.0), 1.0)
  ORDER BY q.embedding OPERATOR(public.<=>) p_query_embedding ASC
  LIMIT LEAST(GREATEST(p_match_count, 1), 20);
$$;

-- ---------------------------------------------------------------------
-- 3. Restrict Execution Strictly to service_role (Next.js BFF only)
-- ---------------------------------------------------------------------
REVOKE ALL ON FUNCTION aura.match_concepts(public.vector, text, double precision, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION aura.match_learning_resources(public.vector, text, text, double precision, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION aura.match_questions(public.vector, text, double precision, integer)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION aura.match_concepts(public.vector, text, double precision, integer)
  TO service_role;
GRANT EXECUTE ON FUNCTION aura.match_learning_resources(public.vector, text, text, double precision, integer)
  TO service_role;
GRANT EXECUTE ON FUNCTION aura.match_questions(public.vector, text, double precision, integer)
  TO service_role;
