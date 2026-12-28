-- =====================================================================
-- AURA Migration 0005: Idempotent Seed Data
-- Roles, Initial Course `dsa-101`, EXACTLY 10 DSA Chapters (§5.2),
-- EXACTLY 10 Interactive Tool Categories (§12), Baseline Model Versions.
-- =====================================================================

-- 1. Roles
INSERT INTO aura.roles (code, description) VALUES
  ('student', 'Learner enrolled in AURA courses; accesses own evidence, mastery, and adaptive playlist.'),
  ('faculty', 'Instructor assigned to courses; manages curriculum/review and views scoped analytics.'),
  ('admin',   'System administrator; manages roles, courses, faculty assignments, and audits.')
ON CONFLICT (code) DO UPDATE
  SET description = EXCLUDED.description;

-- 2. Initial DSA Course
INSERT INTO aura.courses (id, code, title, description, is_published) VALUES
  (
    'dsa-101',
    'CS101',
    'Data Structures and Algorithms',
    'Initial Project AURA adaptive DSA course covering 10 foundational chapters (pilot target: 30-50 learners).',
    true
  )
ON CONFLICT (id) DO UPDATE
  SET code = EXCLUDED.code,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      is_published = EXCLUDED.is_published;

-- 3. EXACTLY 10 Initial DSA Chapters (§5.2)
-- Note: seq_order is display order ONLY; prerequisite edges live in aura.concept_prerequisites / Neo4j.
INSERT INTO aura.chapters (id, course_id, seq_order, title, description) VALUES
  ('ch01-arrays',              'dsa-101',  1, 'Arrays',               'Contiguous memory storage, indexing, traversal, updates, and array patterns.'),
  ('ch02-stack',               'dsa-101',  2, 'Stack',                'LIFO abstract data type, push/pop/peek operations, and call/expression applications.'),
  ('ch03-queue',               'dsa-101',  3, 'Queue',                'FIFO abstract data type, enqueue/dequeue operations, circular queues, and scheduling.'),
  ('ch04-linked-list',         'dsa-101',  4, 'Linked List',          'Singly, doubly, and circular linked nodes, pointer manipulation, and insertions/deletions.'),
  ('ch05-graph',               'dsa-101',  5, 'Graph',                'Vertices, edges, directed/undirected and weighted representations (adjacency matrix & list).'),
  ('ch06-graph-traversals',    'dsa-101',  6, 'Graph Traversals',     'Breadth-First Search (BFS), Depth-First Search (DFS), visited sets, and cycle checks.'),
  ('ch07-searching-algorithms','dsa-101',  7, 'Searching Algorithms', 'Linear search, binary search, search invariants, and complexity trade-offs.'),
  ('ch08-sorting-algorithms',  'dsa-101',  8, 'Sorting Algorithms',   'Comparison and non-comparison sorting, stability, time/space trade-offs, and partitions.'),
  ('ch09-two-pointers',        'dsa-101',  9, 'Two Pointers',         'Opposite-end and fast/slow pointer patterns on linear structures.'),
  ('ch10-sliding-window',      'dsa-101', 10, 'Sliding Window',       'Fixed and variable-size contiguous subarray/substring window optimization.')
ON CONFLICT (id) DO UPDATE
  SET course_id = EXCLUDED.course_id,
      seq_order = EXCLUDED.seq_order,
      title = EXCLUDED.title,
      description = EXCLUDED.description;

-- 4. EXACTLY 10 Interactive Tool Categories (§12 & §9.4)
-- Note: Spot Errors & Fill Missing Code are two modes inside `code_debug_complete`.
INSERT INTO aura.aite_interventions (
  arm_id, display_name, description, is_passive,
  min_mastery, max_mastery, requires_code, requires_audio, requires_mic,
  eligibility_spec, is_active
) VALUES
  (
    'simulator', 'Simulator',
    'Interactive state/visual model manipulation for step-by-step algorithm intuition.',
    false, 0.000, NULL, false, false, false,
    '{"requires_visual_model": true, "preferred_band": "40-69"}'::JSONB, true
  ),
  (
    'flashcards', 'Flashcards',
    'Atomic recall practice for properties, invariants, and complexity facts.',
    false, 0.000, NULL, false, false, false,
    '{"suitable_for": "atomic_facts_and_revision", "not_first_time_synthesis": true}'::JSONB, true
  ),
  (
    'ai_tutor', 'AI Tutor',
    'Socratic, grounded, hint-first guidance using approved course context.',
    false, 0.000, NULL, false, false, false,
    '{"requires_llm_quota": true, "hint_first": true, "preferred_band": "40-69"}'::JSONB, true
  ),
  (
    'game', 'Game-Based Learning',
    'Quest-style active reinforcement challenges for engagement and mastery practice.',
    false, 0.000, NULL, false, false, false,
    '{"requires_quest_content": true, "veto_high_frustration": true, "veto_strict_exam": true}'::JSONB, true
  ),
  (
    'tracer', 'Program Execution Tracer',
    'Line-by-line code execution state inspection with beginner-friendly visualization.',
    false, 0.000, NULL, true, false, false,
    '{"requires_code_artifact": true, "preferred_band": "70-84"}'::JSONB, true
  ),
  (
    'solved_example', 'Solved Examples',
    'Annotated worked traces demonstrating step-by-step problem solving.',
    true, 0.000, 0.650, false, false, false,
    '{"requires_worked_trace": true, "prioritize_below_mastery": 0.65}'::JSONB, true
  ),
  (
    'code_debug_complete', 'Code Debugging and Completion',
    'Combined coding intervention with two modes: Spot Errors and Fill Missing Code.',
    false, 0.350, NULL, true, false, false,
    '{"modes": ["spot_errors", "fill_missing_code"], "veto_unseen_novice": true, "preferred_band": "70-84"}'::JSONB, true
  ),
  (
    'podcast', 'Podcast',
    'Prepared audio explanation for conceptual walkthroughs and low-screen study.',
    true, 0.000, NULL, false, true, false,
    '{"requires_audio_asset": true, "requires_bandwidth": true, "veto_active_coding": true}'::JSONB, true
  ),
  (
    'text_learning', 'Text-Based Learning',
    'Structured reading passage paired with 4-5 comprehension check questions.',
    true, 0.000, NULL, false, false, false,
    '{"requires_check_questions": 4, "veto_reading_fatigue": true}'::JSONB, true
  ),
  (
    'feynman', 'Feynman Technique',
    'Learner explains concept in plain words; rubric-grounded NLP checks clarity.',
    false, 0.550, NULL, false, false, true,
    '{"requires_previously_seen": true, "veto_low_confidence_dip": true}'::JSONB, true
  )
ON CONFLICT (arm_id) DO UPDATE
  SET display_name = EXCLUDED.display_name,
      description = EXCLUDED.description,
      is_passive = EXCLUDED.is_passive,
      min_mastery = EXCLUDED.min_mastery,
      max_mastery = EXCLUDED.max_mastery,
      requires_code = EXCLUDED.requires_code,
      requires_audio = EXCLUDED.requires_audio,
      requires_mic = EXCLUDED.requires_mic,
      eligibility_spec = EXCLUDED.eligibility_spec,
      is_active = EXCLUDED.is_active;

-- 5. Initial Mastery Estimator Model Version (§7)
-- Proposed starting weights only — requires empirical calibration before production claims.
INSERT INTO aura.mastery_model_versions (version, description, parameters, mastery_eligible, is_active) VALUES
  (
    'bayes-v1-proposed',
    'Initial interpretable Bayesian mastery model with configurable difficulty weights, hint decay, and forgetting curve (uncalibrated starting values).',
    '{
      "prior_default": 0.20,
      "difficulty_weights": {
        "easy":   { "correct": 0.5, "incorrect": 1.0 },
        "medium": { "correct": 1.0, "incorrect": 0.7 },
        "hard":   { "correct": 1.5, "incorrect": 0.4 }
      },
      "hint_decay_lambda_h": 0.35,
      "hint_reveal_penalty": 0.60,
      "forgetting_p_inf": 0.20,
      "forgetting_default_lambda": 0.03,
      "skipped_updates_mastery": false,
      "confirmation_requires_assessment_and_retention": true,
      "revision_interval_days": [1, 3, 5, 7, 14]
    }'::JSONB,
    0.850,
    true
  )
ON CONFLICT (version) DO UPDATE
  SET description = EXCLUDED.description,
      parameters = EXCLUDED.parameters,
      mastery_eligible = EXCLUDED.mastery_eligible,
      is_active = EXCLUDED.is_active;

-- 6. Initial AITE Model Version (§9)
INSERT INTO aura.aite_model_versions (
  version, algorithm, alpha, warmup_obs, discount_gamma,
  cooldown_turns, max_consecutive_passive, tie_epsilon, parameters, is_active
) VALUES
  (
    'aite-linucb-v1',
    'linucb',
    0.500,
    20,
    0.9900,
    2,
    2,
    0.00500,
    '{
      "tier0_max_obs_exclusive": 3,
      "tier1_max_obs_exclusive": 20,
      "tier2_min_obs_inclusive": 20,
      "eps_greedy_tier1": 0.20,
      "passive_arms": ["podcast", "text_learning", "solved_example"],
      "fallback_arms": ["ai_tutor", "text_learning"],
      "mastery_bands": {
        "below_40": "fundamentals_text_podcast",
        "band_40_69": "simulator_ai_tutor_game",
        "band_70_84": "practice_tracer_debug_complete",
        "band_85_plus": "eligible_confirmation_flashcards_revision"
      },
      "context_features": [
        "mastery_prob",
        "prereq_gap_flag",
        "confidence_gap",
        "concept_is_code",
        "concept_is_abstract",
        "session_turns",
        "audio_capable",
        "recent_arm_indicators"
      ]
    }'::JSONB,
    true
  )
ON CONFLICT (version) DO UPDATE
  SET algorithm = EXCLUDED.algorithm,
      alpha = EXCLUDED.alpha,
      warmup_obs = EXCLUDED.warmup_obs,
      discount_gamma = EXCLUDED.discount_gamma,
      cooldown_turns = EXCLUDED.cooldown_turns,
      max_consecutive_passive = EXCLUDED.max_consecutive_passive,
      tie_epsilon = EXCLUDED.tie_epsilon,
      parameters = EXCLUDED.parameters,
      is_active = EXCLUDED.is_active;
