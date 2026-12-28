-- =====================================================================
-- AURA Migration 0006: Initial 10-Chapter DSA Concepts, Cross-Chapter
-- Prerequisite DAG, Learning Objectives, 40 Draft Video Slots & Outbox
-- Depends on: 0001..0005 (`dsa-101` + `ch01-arrays`..`ch10-sliding-window`)
--
-- Notes:
--   - Video rows are seeded with provider='external', external_ref=NULL,
--     review_status='draft' so Google Drive preview URLs (or YouTube IDs)
--     can be attached later without schema or PKG changes.
--   - Draft resources are hidden from students by RLS.
--   - Outbox rows buffer Curriculum/PKG events for Neo4j AuraDB Free sync.
-- =====================================================================

-- 1. 30 Stable Concepts (3 per chapter across all 10 §5.2 chapters)
INSERT INTO aura.concepts (
  id, course_id, chapter_id, title, description,
  concept_is_code, concept_is_abstract, decay_lambda, mastery_target, metadata
) VALUES
  -- ch01 Arrays
  ('arr-memory-indexing',     'dsa-101', 'ch01-arrays',              'Array Memory & Indexing',          'Contiguous memory layout, zero-based indexing, and address calculation.', false, false, 0.025, 0.850, '{"chapter_seq": 1}'::JSONB),
  ('arr-operations',          'dsa-101', 'ch01-arrays',              'Array Traversal & Updates',        'Traversal, insertion, deletion, and shifting mechanics in arrays.', true,  false, 0.025, 0.850, '{"chapter_seq": 1}'::JSONB),
  ('arr-complexity-patterns', 'dsa-101', 'ch01-arrays',              'Array Complexity & Patterns',      'Time/space trade-offs for static vs dynamic arrays and core patterns.', false, true,  0.030, 0.850, '{"chapter_seq": 1}'::JSONB),

  -- ch02 Stack
  ('stack-lifo-basics',       'dsa-101', 'ch02-stack',               'Stack LIFO Model',                 'Last-In-First-Out discipline, top pointer, and stack invariants.', false, true,  0.025, 0.850, '{"chapter_seq": 2}'::JSONB),
  ('stack-operations',        'dsa-101', 'ch02-stack',               'Stack Operations',                 'Push, pop, peek, overflow/underflow checks, and array implementation.', true,  false, 0.025, 0.850, '{"chapter_seq": 2}'::JSONB),
  ('stack-applications',      'dsa-101', 'ch02-stack',               'Stack Applications',               'Balanced parentheses, call stack recursion, and expression evaluation.', true,  true,  0.030, 0.850, '{"chapter_seq": 2}'::JSONB),

  -- ch03 Queue
  ('queue-fifo-basics',       'dsa-101', 'ch03-queue',               'Queue FIFO Model',                 'First-In-First-Out discipline, front/rear pointers, and queue invariants.', false, true,  0.025, 0.850, '{"chapter_seq": 3}'::JSONB),
  ('queue-operations',        'dsa-101', 'ch03-queue',               'Queue Operations',                 'Enqueue, dequeue, front/rear inspection, and overflow/underflow handling.', true,  false, 0.025, 0.850, '{"chapter_seq": 3}'::JSONB),
  ('queue-circular-apps',     'dsa-101', 'ch03-queue',               'Circular Queues & Applications',   'Modulo wrap-around buffers, scheduling, and level-order processing.', true,  false, 0.030, 0.850, '{"chapter_seq": 3}'::JSONB),

  -- ch04 Linked List
  ('ll-nodes-pointers',       'dsa-101', 'ch04-linked-list',         'Linked List Nodes & Pointers',     'Node structure, head/tail references, and non-contiguous heap allocation.', false, true,  0.030, 0.850, '{"chapter_seq": 4}'::JSONB),
  ('ll-operations',           'dsa-101', 'ch04-linked-list',         'Linked List Operations',           'Insert, delete, search, and pointer rewiring without losing references.', true,  false, 0.030, 0.850, '{"chapter_seq": 4}'::JSONB),
  ('ll-variants-apps',        'dsa-101', 'ch04-linked-list',         'Doubly & Circular Linked Lists',   'Bidirectional and cyclic variants plus dynamic memory use cases.', true,  false, 0.035, 0.850, '{"chapter_seq": 4}'::JSONB),

  -- ch05 Graph
  ('graph-terminology',       'dsa-101', 'ch05-graph',               'Graph Terminology & Types',        'Vertices, edges, degree, directed/undirected, weighted, and cyclic graphs.', false, true,  0.030, 0.850, '{"chapter_seq": 5}'::JSONB),
  ('graph-representations',   'dsa-101', 'ch05-graph',               'Graph Representations',            'Adjacency matrix vs adjacency list structures and memory trade-offs.', true,  true,  0.030, 0.850, '{"chapter_seq": 5}'::JSONB),
  ('graph-properties',        'dsa-101', 'ch05-graph',               'Connectivity & Graph Properties',  'Paths, cycles, connected components, and sparse vs dense graph analysis.', false, true,  0.035, 0.850, '{"chapter_seq": 5}'::JSONB),

  -- ch06 Graph Traversals
  ('bfs-traversal',           'dsa-101', 'ch06-graph-traversals',    'Breadth-First Search (BFS)',       'Queue-driven level-by-level graph exploration and visited-set tracking.', true,  true,  0.035, 0.850, '{"chapter_seq": 6}'::JSONB),
  ('dfs-traversal',           'dsa-101', 'ch06-graph-traversals',    'Depth-First Search (DFS)',         'Stack/recursion-driven deep exploration and backtracking mechanics.', true,  true,  0.035, 0.850, '{"chapter_seq": 6}'::JSONB),
  ('traversal-applications',  'dsa-101', 'ch06-graph-traversals',    'Traversal Applications',           'Unweighted shortest path, cycle detection, and component counting.', true,  true,  0.040, 0.850, '{"chapter_seq": 6}'::JSONB),

  -- ch07 Searching Algorithms
  ('linear-search',           'dsa-101', 'ch07-searching-algorithms','Linear Search',                    'Sequential scan across unsorted arrays and early-exit optimization.', true,  false, 0.020, 0.850, '{"chapter_seq": 7}'::JSONB),
  ('binary-search',           'dsa-101', 'ch07-searching-algorithms','Binary Search',                    'Divide-and-conquer search on sorted data with loop/mid invariants.', true,  true,  0.030, 0.850, '{"chapter_seq": 7}'::JSONB),
  ('search-complexity',       'dsa-101', 'ch07-searching-algorithms','Search Complexity & Bounds',       'Best/average/worst bounds, preconditions, and overflow-safe midpoint.', false, true,  0.030, 0.850, '{"chapter_seq": 7}'::JSONB),

  -- ch08 Sorting Algorithms
  ('basic-sorting',           'dsa-101', 'ch08-sorting-algorithms',  'Basic Comparison Sorts',           'Bubble, selection, and insertion sort mechanics and loop invariants.', true,  false, 0.030, 0.850, '{"chapter_seq": 8}'::JSONB),
  ('advanced-sorting',        'dsa-101', 'ch08-sorting-algorithms',  'Merge & Quick Sort',               'Recursive divide-and-conquer merging and pivot partitioning.', true,  true,  0.040, 0.850, '{"chapter_seq": 8}'::JSONB),
  ('sorting-tradeoffs',       'dsa-101', 'ch08-sorting-algorithms',  'Sorting Stability & Trade-offs',   'Time/space bounds, stability, adaptivity, and algorithm selection.', false, true,  0.035, 0.850, '{"chapter_seq": 8}'::JSONB),

  -- ch09 Two Pointers
  ('tp-opposite-ends',        'dsa-101', 'ch09-two-pointers',        'Opposite-End Two Pointers',        'Converging left/right indices for sorted pair sums and reversals.', true,  true,  0.030, 0.850, '{"chapter_seq": 9}'::JSONB),
  ('tp-fast-slow',            'dsa-101', 'ch09-two-pointers',        'Fast & Slow Pointers',             'Runner technique for in-place filtering, midpoints, and cycle detection.', true,  true,  0.035, 0.850, '{"chapter_seq": 9}'::JSONB),
  ('tp-applications',         'dsa-101', 'ch09-two-pointers',        'Two-Pointer Problem Solving',      'Eliminating nested loops across array and linked-list interview patterns.', true,  true,  0.035, 0.850, '{"chapter_seq": 9}'::JSONB),

  -- ch10 Sliding Window
  ('sw-fixed-window',         'dsa-101', 'ch10-sliding-window',      'Fixed-Size Sliding Window',        'Maintaining rolling aggregates over contiguous windows of fixed length k.', true,  true,  0.030, 0.850, '{"chapter_seq": 10}'::JSONB),
  ('sw-variable-window',      'dsa-101', 'ch10-sliding-window',      'Variable-Size Sliding Window',     'Expand/shrink window invariants using condition checks and counts.', true,  true,  0.035, 0.850, '{"chapter_seq": 10}'::JSONB),
  ('sw-applications',         'dsa-101', 'ch10-sliding-window',      'Sliding Window Applications',      'Longest substring, minimum subarray, and streaming window optimizations.', true,  true,  0.040, 0.850, '{"chapter_seq": 10}'::JSONB)
ON CONFLICT (id) DO UPDATE
  SET course_id = EXCLUDED.course_id,
      chapter_id = EXCLUDED.chapter_id,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      concept_is_code = EXCLUDED.concept_is_code,
      concept_is_abstract = EXCLUDED.concept_is_abstract,
      decay_lambda = EXCLUDED.decay_lambda,
      mastery_target = EXCLUDED.mastery_target,
      metadata = EXCLUDED.metadata;

-- 2. Authoritative Branching & Cross-Chapter Prerequisite DAG (38 edges, strictly acyclic L0->L6)
INSERT INTO aura.concept_prerequisites (
  concept_id, prerequisite_concept_id, weight, rationale, edge_version
) VALUES
  -- Intra-chapter fundamentals
  ('arr-operations',          'arr-memory-indexing',   0.950, 'Index updates require understanding contiguous index layout.', 1),
  ('arr-complexity-patterns', 'arr-operations',        0.850, 'Complexity trade-offs build on traversal and shifting costs.', 1),
  ('stack-operations',        'stack-lifo-basics',     0.950, 'Push/pop implement the LIFO invariant.', 1),
  ('stack-operations',        'arr-memory-indexing',   0.650, 'Cross-chapter: array-backed stack uses indexed top slot.', 1),
  ('stack-applications',      'stack-operations',      0.900, 'Expression and bracket tasks apply push/pop/peek.', 1),
  ('queue-operations',        'queue-fifo-basics',     0.950, 'Enqueue/dequeue implement the FIFO invariant.', 1),
  ('queue-operations',        'arr-memory-indexing',   0.650, 'Cross-chapter: array-backed queue tracks front/rear indices.', 1),
  ('queue-circular-apps',     'queue-operations',      0.900, 'Circular queue extends basic enqueue/dequeue with wrap-around.', 1),
  ('ll-operations',           'll-nodes-pointers',     0.950, 'Insert/delete require accurate node/next pointer mental model.', 1),
  ('ll-variants-apps',        'll-operations',         0.850, 'Doubly/circular lists extend single-pointer rewiring.', 1),

  -- Cross-chapter: Graph representations depend on terminology + arrays + linked lists
  ('graph-representations',   'graph-terminology',     0.950, 'Adjacency structures encode vertices and edges.', 1),
  ('graph-representations',   'arr-memory-indexing',   0.700, 'Cross-chapter: adjacency matrix relies on 2D array indexing.', 1),
  ('graph-representations',   'll-nodes-pointers',     0.750, 'Cross-chapter: adjacency lists store linked neighbor chains.', 1),
  ('graph-properties',        'graph-representations', 0.850, 'Analyzing components/density requires matrix/list models.', 1),

  -- Cross-chapter: Classic BFS->Queue and DFS->Stack dependencies
  ('bfs-traversal',           'graph-representations', 0.900, 'BFS expands neighbors from an adjacency representation.', 1),
  ('bfs-traversal',           'queue-operations',      0.950, 'Cross-chapter: BFS level order requires FIFO queue operations.', 1),
  ('dfs-traversal',           'graph-representations', 0.900, 'DFS explores neighbors from an adjacency representation.', 1),
  ('dfs-traversal',           'stack-operations',      0.950, 'Cross-chapter: DFS backtracking uses explicit or call stack LIFO.', 1),
  ('traversal-applications',  'bfs-traversal',         0.850, 'Shortest-path/layer apps apply BFS.', 1),
  ('traversal-applications',  'dfs-traversal',         0.850, 'Cycle/topological apps apply DFS.', 1),

  -- Searching & Sorting
  ('linear-search',           'arr-operations',        0.800, 'Cross-chapter: linear scan applies basic array traversal.', 1),
  ('binary-search',           'arr-memory-indexing',   0.850, 'Cross-chapter: random mid-index access requires array indexing.', 1),
  ('binary-search',           'linear-search',         0.600, 'Contrasts logarithmic narrowing against sequential scan.', 1),
  ('search-complexity',       'binary-search',         0.850, 'Logarithmic proof requires binary search halving invariant.', 1),
  ('basic-sorting',           'arr-operations',        0.900, 'Cross-chapter: comparison sorts rely on swaps and shifts.', 1),
  ('advanced-sorting',        'basic-sorting',         0.800, 'Builds on comparison/swap foundations before divide-and-conquer.', 1),
  ('advanced-sorting',        'arr-complexity-patterns', 0.700, 'Cross-chapter: merge/quick trade time vs auxiliary space.', 1),
  ('sorting-tradeoffs',       'advanced-sorting',      0.850, 'Selection compares O(n^2) vs O(n log n) stability and space.', 1),

  -- Cross-chapter: Two Pointers & Sliding Window
  ('tp-opposite-ends',        'arr-memory-indexing',   0.850, 'Cross-chapter: converging pointers index both ends of an array.', 1),
  ('tp-opposite-ends',        'basic-sorting',         0.650, 'Cross-chapter: pair-sum patterns assume sorted order.', 1),
  ('tp-fast-slow',            'll-nodes-pointers',     0.850, 'Cross-chapter: runner pointers detect linked-list cycles/midpoints.', 1),
  ('tp-fast-slow',            'arr-memory-indexing',   0.650, 'Cross-chapter: in-place deduplication uses read/write indices.', 1),
  ('tp-applications',         'tp-opposite-ends',      0.850, 'Applies opposite-end narrowing.', 1),
  ('tp-applications',         'tp-fast-slow',          0.850, 'Applies fast/slow runner technique.', 1),
  ('sw-fixed-window',         'arr-operations',        0.850, 'Cross-chapter: rolling sum updates add entering and drop exiting element.', 1),
  ('sw-fixed-window',         'tp-opposite-ends',      0.600, 'Cross-chapter: window bounds generalize two-index tracking.', 1),
  ('sw-variable-window',      'sw-fixed-window',       0.950, 'Variable window extends fixed bounds with expand/shrink rules.', 1),
  ('sw-applications',         'sw-variable-window',    0.900, 'Optimizes substring/subarray queries using dynamic window invariants.', 1)
ON CONFLICT (concept_id, prerequisite_concept_id) DO UPDATE
  SET weight = EXCLUDED.weight,
      rationale = EXCLUDED.rationale,
      edge_version = EXCLUDED.edge_version;

-- 3. 30 Learning Objectives (1 per concept)
INSERT INTO aura.learning_objectives (id, concept_id, statement, bloom_level) VALUES
  ('obj-arr-memory-indexing',     'arr-memory-indexing',     'Compute element positions and explain O(1) random access in contiguous memory.', 'understand'),
  ('obj-arr-operations',          'arr-operations',          'Implement array traversal, insertion, and deletion with correct element shifting.', 'apply'),
  ('obj-arr-complexity-patterns', 'arr-complexity-patterns', 'Compare static and dynamic array time/space trade-offs across common operations.', 'analyze'),
  ('obj-stack-lifo-basics',       'stack-lifo-basics',       'Explain LIFO ordering and identify valid push/pop sequences.', 'understand'),
  ('obj-stack-operations',        'stack-operations',        'Implement stack push, pop, peek, and overflow/underflow guards.', 'apply'),
  ('obj-stack-applications',      'stack-applications',      'Use a stack to solve balanced delimiters or expression evaluation problems.', 'apply'),
  ('obj-queue-fifo-basics',       'queue-fifo-basics',       'Explain FIFO ordering and contrast queue behavior with stack behavior.', 'understand'),
  ('obj-queue-operations',        'queue-operations',        'Implement enqueue, dequeue, and front/rear boundary handling.', 'apply'),
  ('obj-queue-circular-apps',     'queue-circular-apps',     'Trace circular queue wrap-around indexing and identify scheduling use cases.', 'analyze'),
  ('obj-ll-nodes-pointers',       'll-nodes-pointers',       'Diagram node structures and next-pointer links compared with contiguous arrays.', 'understand'),
  ('obj-ll-operations',           'll-operations',           'Implement linked-list insertion, deletion, and traversal without dangling references.', 'apply'),
  ('obj-ll-variants-apps',        'll-variants-apps',        'Compare singly, doubly, and circular linked lists for target operations.', 'evaluate'),
  ('obj-graph-terminology',       'graph-terminology',       'Classify graphs by direction, weights, degree, and cycles.', 'understand'),
  ('obj-graph-representations',   'graph-representations',   'Build adjacency matrix and adjacency list representations and compare memory cost.', 'analyze'),
  ('obj-graph-properties',        'graph-properties',        'Determine connectivity, path existence, and sparse vs dense representation fit.', 'analyze'),
  ('obj-bfs-traversal',           'bfs-traversal',           'Trace and implement queue-based BFS traversal with a visited set.', 'apply'),
  ('obj-dfs-traversal',           'dfs-traversal',           'Trace and implement recursive or stack-based DFS traversal with backtracking.', 'apply'),
  ('obj-traversal-applications',  'traversal-applications',  'Select BFS vs DFS for shortest unweighted paths, components, and cycle checks.', 'evaluate'),
  ('obj-linear-search',           'linear-search',           'Implement linear search and analyze best/worst scan counts.', 'apply'),
  ('obj-binary-search',           'binary-search',           'Implement binary search on sorted arrays while preserving loop invariants.', 'apply'),
  ('obj-search-complexity',       'search-complexity',       'Prove why binary search requires sorted order and runs in O(log n) time.', 'analyze'),
  ('obj-basic-sorting',           'basic-sorting',           'Trace and implement bubble, selection, and insertion sort passes.', 'apply'),
  ('obj-advanced-sorting',        'advanced-sorting',        'Trace divide-and-conquer merge steps and quick-sort partitioning.', 'apply'),
  ('obj-sorting-tradeoffs',       'sorting-tradeoffs',       'Choose an appropriate sort using stability, adaptivity, time, and space constraints.', 'evaluate'),
  ('obj-tp-opposite-ends',        'tp-opposite-ends',        'Apply converging left/right pointers to sorted pair or palindrome checks.', 'apply'),
  ('obj-tp-fast-slow',            'tp-fast-slow',            'Apply fast/slow pointers for in-place filtering or cycle detection.', 'apply'),
  ('obj-tp-applications',         'tp-applications',         'Refactor nested-loop linear scans into O(n) two-pointer solutions.', 'create'),
  ('obj-sw-fixed-window',         'sw-fixed-window',         'Maintain rolling sums or counts over fixed-size contiguous windows.', 'apply'),
  ('obj-sw-variable-window',      'sw-variable-window',      'Implement expand/shrink window invariants to satisfy subarray constraints.', 'apply'),
  ('obj-sw-applications',         'sw-applications',         'Design sliding-window solutions for optimal contiguous subarray/substring problems.', 'create')
ON CONFLICT (id) DO UPDATE
  SET concept_id = EXCLUDED.concept_id,
      statement = EXCLUDED.statement,
      bloom_level = EXCLUDED.bloom_level;

-- 4. 40 Draft Video Segment Slots (4 per chapter: fundamentals, operations, complexity, applications)
-- external_ref = NULL, provider = 'external' (ready for Google Drive preview URLs or YouTube IDs).
-- review_status = 'draft' so students never see unpopulated video embeds.
WITH segments(chapter_id, concept_id, chapter_title, mode, mode_label, difficulty) AS (
  VALUES
    ('ch01-arrays',              'arr-memory-indexing',     'Arrays',               'fundamentals', 'Fundamentals',                   'easy'),
    ('ch01-arrays',              'arr-operations',          'Arrays',               'operations',   'Operations and Working',         'easy'),
    ('ch01-arrays',              'arr-complexity-patterns', 'Arrays',               'complexity',   'Time and Space Complexity',      'medium'),
    ('ch01-arrays',              'arr-complexity-patterns', 'Arrays',               'applications', 'Applications and Problem Solving','medium'),

    ('ch02-stack',               'stack-lifo-basics',       'Stack',                'fundamentals', 'Fundamentals',                   'easy'),
    ('ch02-stack',               'stack-operations',        'Stack',                'operations',   'Operations and Working',         'easy'),
    ('ch02-stack',               'stack-operations',        'Stack',                'complexity',   'Time and Space Complexity',      'medium'),
    ('ch02-stack',               'stack-applications',      'Stack',                'applications', 'Applications and Problem Solving','medium'),

    ('ch03-queue',               'queue-fifo-basics',       'Queue',                'fundamentals', 'Fundamentals',                   'easy'),
    ('ch03-queue',               'queue-operations',        'Queue',                'operations',   'Operations and Working',         'easy'),
    ('ch03-queue',               'queue-operations',        'Queue',                'complexity',   'Time and Space Complexity',      'medium'),
    ('ch03-queue',               'queue-circular-apps',     'Queue',                'applications', 'Applications and Problem Solving','medium'),

    ('ch04-linked-list',         'll-nodes-pointers',       'Linked List',          'fundamentals', 'Fundamentals',                   'easy'),
    ('ch04-linked-list',         'll-operations',           'Linked List',          'operations',   'Operations and Working',         'medium'),
    ('ch04-linked-list',         'll-operations',           'Linked List',          'complexity',   'Time and Space Complexity',      'medium'),
    ('ch04-linked-list',         'll-variants-apps',        'Linked List',          'applications', 'Applications and Problem Solving','medium'),

    ('ch05-graph',               'graph-terminology',       'Graph',                'fundamentals', 'Fundamentals',                   'easy'),
    ('ch05-graph',               'graph-representations',   'Graph',                'operations',   'Operations and Working',         'medium'),
    ('ch05-graph',               'graph-representations',   'Graph',                'complexity',   'Time and Space Complexity',      'medium'),
    ('ch05-graph',               'graph-properties',        'Graph',                'applications', 'Applications and Problem Solving','medium'),

    ('ch06-graph-traversals',    'bfs-traversal',           'Graph Traversals',     'fundamentals', 'Fundamentals',                   'medium'),
    ('ch06-graph-traversals',    'dfs-traversal',           'Graph Traversals',     'operations',   'Operations and Working',         'medium'),
    ('ch06-graph-traversals',    'bfs-traversal',           'Graph Traversals',     'complexity',   'Time and Space Complexity',      'medium'),
    ('ch06-graph-traversals',    'traversal-applications',  'Graph Traversals',     'applications', 'Applications and Problem Solving','hard'),

    ('ch07-searching-algorithms','linear-search',           'Searching Algorithms', 'fundamentals', 'Fundamentals',                   'easy'),
    ('ch07-searching-algorithms','binary-search',           'Searching Algorithms', 'operations',   'Operations and Working',         'medium'),
    ('ch07-searching-algorithms','search-complexity',       'Searching Algorithms', 'complexity',   'Time and Space Complexity',      'medium'),
    ('ch07-searching-algorithms','binary-search',           'Searching Algorithms', 'applications', 'Applications and Problem Solving','medium'),

    ('ch08-sorting-algorithms',  'basic-sorting',           'Sorting Algorithms',   'fundamentals', 'Fundamentals',                   'easy'),
    ('ch08-sorting-algorithms',  'advanced-sorting',        'Sorting Algorithms',   'operations',   'Operations and Working',         'medium'),
    ('ch08-sorting-algorithms',  'sorting-tradeoffs',       'Sorting Algorithms',   'complexity',   'Time and Space Complexity',      'medium'),
    ('ch08-sorting-algorithms',  'sorting-tradeoffs',       'Sorting Algorithms',   'applications', 'Applications and Problem Solving','hard'),

    ('ch09-two-pointers',        'tp-opposite-ends',        'Two Pointers',         'fundamentals', 'Fundamentals',                   'easy'),
    ('ch09-two-pointers',        'tp-fast-slow',            'Two Pointers',         'operations',   'Operations and Working',         'medium'),
    ('ch09-two-pointers',        'tp-opposite-ends',        'Two Pointers',         'complexity',   'Time and Space Complexity',      'medium'),
    ('ch09-two-pointers',        'tp-applications',         'Two Pointers',         'applications', 'Applications and Problem Solving','hard'),

    ('ch10-sliding-window',      'sw-fixed-window',         'Sliding Window',       'fundamentals', 'Fundamentals',                   'medium'),
    ('ch10-sliding-window',      'sw-variable-window',      'Sliding Window',       'operations',   'Operations and Working',         'medium'),
    ('ch10-sliding-window',      'sw-fixed-window',         'Sliding Window',       'complexity',   'Time and Space Complexity',      'medium'),
    ('ch10-sliding-window',      'sw-applications',         'Sliding Window',       'applications', 'Applications and Problem Solving','hard')
)
INSERT INTO aura.learning_resources (
  id, concept_id, tool_category, mode, title, description,
  difficulty, provider, external_ref, is_passive, content_payload, review_status
)
SELECT
  'vid-' || s.chapter_id || '-' || s.mode,
  s.concept_id,
  'video',
  s.mode,
  s.chapter_title || ': ' || s.mode_label,
  'Placeholder video segment awaiting Google Drive preview URL (or YouTube unlisted ID).',
  s.difficulty,
  'external',
  NULL,
  true,
  jsonb_build_object('chapter_id', s.chapter_id, 'placeholder', true, 'accepts', ARRAY['google_drive', 'youtube']),
  'draft'
FROM segments s
ON CONFLICT (id) DO NOTHING;

-- 5. Queue Idempotent Transactional Outbox Events for Neo4j AuraDB Free Sync
-- Guarded with NOT EXISTS so re-running migration does not duplicate pending events.
INSERT INTO aura.graph_outbox (aggregate_type, aggregate_id, operation, payload, status)
SELECT 'Course', c.id, 'UPSERT', jsonb_build_object('id', c.id, 'code', c.code, 'title', c.title), 'pending'
FROM aura.courses c
WHERE c.id = 'dsa-101'
  AND NOT EXISTS (
    SELECT 1 FROM aura.graph_outbox o
    WHERE o.aggregate_type = 'Course' AND o.aggregate_id = c.id
  );

INSERT INTO aura.graph_outbox (aggregate_type, aggregate_id, operation, payload, status)
SELECT 'Chapter', ch.id, 'UPSERT', jsonb_build_object('id', ch.id, 'course_id', ch.course_id, 'seq_order', ch.seq_order, 'title', ch.title), 'pending'
FROM aura.chapters ch
WHERE ch.course_id = 'dsa-101'
  AND NOT EXISTS (
    SELECT 1 FROM aura.graph_outbox o
    WHERE o.aggregate_type = 'Chapter' AND o.aggregate_id = ch.id
  );

INSERT INTO aura.graph_outbox (aggregate_type, aggregate_id, operation, payload, status)
SELECT 'Concept', co.id, 'UPSERT', jsonb_build_object(
  'id', co.id, 'course_id', co.course_id, 'chapter_id', co.chapter_id,
  'title', co.title, 'concept_is_code', co.concept_is_code, 'concept_is_abstract', co.concept_is_abstract
), 'pending'
FROM aura.concepts co
WHERE co.course_id = 'dsa-101'
  AND NOT EXISTS (
    SELECT 1 FROM aura.graph_outbox o
    WHERE o.aggregate_type = 'Concept' AND o.aggregate_id = co.id
  );

INSERT INTO aura.graph_outbox (aggregate_type, aggregate_id, operation, payload, status)
SELECT
  'ConceptPrerequisite',
  cp.prerequisite_concept_id || '->' || cp.concept_id,
  'UPSERT',
  jsonb_build_object(
    'concept_id', cp.concept_id,
    'prerequisite_concept_id', cp.prerequisite_concept_id,
    'weight', cp.weight,
    'rationale', cp.rationale,
    'edge_version', cp.edge_version
  ),
  'pending'
FROM aura.concept_prerequisites cp
WHERE NOT EXISTS (
  SELECT 1 FROM aura.graph_outbox o
  WHERE o.aggregate_type = 'ConceptPrerequisite'
    AND o.aggregate_id = cp.prerequisite_concept_id || '->' || cp.concept_id
);

INSERT INTO aura.graph_outbox (aggregate_type, aggregate_id, operation, payload, status)
SELECT 'LearningObjective', lo.id, 'UPSERT', jsonb_build_object(
  'id', lo.id, 'concept_id', lo.concept_id, 'statement', lo.statement, 'bloom_level', lo.bloom_level
), 'pending'
FROM aura.learning_objectives lo
WHERE NOT EXISTS (
  SELECT 1 FROM aura.graph_outbox o
  WHERE o.aggregate_type = 'LearningObjective' AND o.aggregate_id = lo.id
);
