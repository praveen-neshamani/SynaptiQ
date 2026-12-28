-- =====================================================================
-- AURA Migration 0007: Phase 6 Assessment Engine Seed
-- EXACTLY 5 assessment categories (§11):
--   objective, programming, application, diagnostic, adaptive
-- Includes concept-mapped items, prerequisite probes, selective hints
-- (nudge vs reveal), public + private programming test cases, and
-- rubric metadata. Server-only correct_answer never exposed to browsers.
-- =====================================================================

-- 1. Assessments covering all 5 exact categories
INSERT INTO aura.assessments (
  id, course_id, chapter_id, category, title, phase, config, review_status
) VALUES
  (
    'assess-arrays-objective',
    'dsa-101', 'ch01-arrays', 'objective',
    'Arrays Fundamentals Check', 'pre',
    '{"confidence_every_n": 3, "allow_skip": true}'::JSONB,
    'approved'
  ),
  (
    'assess-bfs-diagnostic',
    'dsa-101', 'ch06-graph-traversals', 'diagnostic',
    'BFS Prerequisite & Concept Diagnostic', 'diagnostic',
    '{"target_concept_id": "bfs-traversal", "probe_prereqs": ["queue-operations", "graph-representations"], "confidence_all": true, "allow_skip": true}'::JSONB,
    'approved'
  ),
  (
    'assess-dfs-diagnostic',
    'dsa-101', 'ch06-graph-traversals', 'diagnostic',
    'DFS Prerequisite & Concept Diagnostic', 'diagnostic',
    '{"target_concept_id": "dfs-traversal", "probe_prereqs": ["stack-operations", "graph-representations"], "confidence_all": true, "allow_skip": true}'::JSONB,
    'approved'
  ),
  (
    'assess-bfs-post-objective',
    'dsa-101', 'ch06-graph-traversals', 'objective',
    'BFS Unseen Post-Check', 'post',
    '{"confidence_every_n": 3, "allow_skip": true}'::JSONB,
    'approved'
  ),
  (
    'assess-two-sum-programming',
    'dsa-101', 'ch09-two-pointers', 'programming',
    'Sorted Two-Sum Pointer Challenge', 'practice',
    '{"languages": ["python", "java", "c", "cpp"], "allow_skip": true}'::JSONB,
    'approved'
  ),
  (
    'assess-dsa-application',
    'dsa-101', 'ch06-graph-traversals', 'application',
    'DSA Design & Scenario Confirmation', 'confirmation',
    '{"confidence_all": true, "requires_rubric_eval": true, "allow_skip": true}'::JSONB,
    'approved'
  ),
  (
    'assess-dsa-adaptive',
    'dsa-101', 'ch07-searching-algorithms', 'adaptive',
    'Adaptive DSA Mixed Practice', 'practice',
    '{"adaptive_pool": true, "confidence_every_n": 4, "allow_skip": true}'::JSONB,
    'approved'
  )
ON CONFLICT (id) DO UPDATE
  SET course_id = EXCLUDED.course_id,
      chapter_id = EXCLUDED.chapter_id,
      category = EXCLUDED.category,
      title = EXCLUDED.title,
      phase = EXCLUDED.phase,
      config = EXCLUDED.config,
      review_status = EXCLUDED.review_status;

-- 2. Concept-Mapped Question Bank (16 questions across all 5 categories & formats)
INSERT INTO aura.question_bank (
  id, category, item_format, difficulty, difficulty_type, phase_pool,
  prompt, options, correct_answer, rubric, hints, expected_time_sec,
  explanation, ai_generated, review_status
) VALUES
  -- Arrays Objective (MCQ, multi_select, true_false)
  (
    'q-arr-obj-1', 'objective', 'mcq', 'easy', 'conceptual', 'pre',
    'Why does accessing arr[i] in a contiguous array take O(1) time?',
    '["Elements are sorted in memory", "The address is computed directly as base + i * element_size", "Arrays use linked pointers to jump", "The CPU caches every array index"]'::JSONB,
    '{"index": 1}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"Think about how contiguous memory lets you locate element i without visiting elements 0..i-1."},{"level":2,"kind":"reveal","text":"Address = base_address + i * sizeof(element), which takes constant arithmetic."}]'::JSONB,
    45,
    'Contiguous allocation allows direct offset calculation in constant O(1) time.',
    false, 'approved'
  ),
  (
    'q-arr-obj-2', 'objective', 'multi_select', 'medium', 'recall', 'pre',
    'Select ALL operations that take O(n) worst-case time on an unsorted fixed-size array.',
    '["Access by index arr[k]", "Insert at index 0", "Delete at index 0", "Overwrite arr[k]"]'::JSONB,
    '{"indices": [1, 2]}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"Which operations require shifting existing elements to stay contiguous?"},{"level":2,"kind":"reveal","text":"Inserting or deleting at index 0 shifts up to n elements, taking O(n) time."}]'::JSONB,
    60,
    'Index access and overwrite are O(1); shifting elements at index 0 costs O(n).',
    false, 'approved'
  ),
  (
    'q-arr-obj-3', 'objective', 'true_false', 'easy', 'conceptual', 'pre',
    'True or False: Binary search guarantees O(log n) lookup on any unsorted array.',
    '["True", "False"]'::JSONB,
    '{"value": false}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"Can you discard half the array safely if values are in arbitrary order?"},{"level":2,"kind":"reveal","text":"False — binary search requires monotonic/sorted order."}]'::JSONB,
    30,
    'Without sorted order, discarding half the array could drop the target value.',
    false, 'approved'
  ),

  -- BFS Diagnostic (prerequisite probes + target BFS probes)
  (
    'q-bfs-diag-q1', 'diagnostic', 'mcq', 'easy', 'conceptual', 'diagnostic',
    'Prerequisite check (Queue): After enqueue(10), enqueue(20), dequeue(), enqueue(30), which element is at the front of the queue?',
    '["10", "20", "30", "Queue is empty"]'::JSONB,
    '{"index": 1}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"Queues follow First-In, First-Out (FIFO). Which element leaves on dequeue()?"},{"level":2,"kind":"reveal","text":"10 is dequeued first, leaving 20 at the front."}]'::JSONB,
    45,
    'FIFO removes the earliest inserted item (10), so 20 becomes the front.',
    false, 'approved'
  ),
  (
    'q-bfs-diag-g1', 'diagnostic', 'mcq', 'medium', 'visualization', 'diagnostic',
    'Prerequisite check (Graph Representation): Which structure stores a sparse graph with V vertices and E edges using O(V + E) space?',
    '["Adjacency matrix", "Adjacency list", "Full 2D distance matrix", "Sorted edge array of size V^2"]'::JSONB,
    '{"index": 1}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"An adjacency matrix allocates V x V cells even when most pairs have no edge."},{"level":2,"kind":"reveal","text":"An adjacency list stores only existing edges, using O(V + E) space."}]'::JSONB,
    60,
    'Adjacency lists avoid storing absent edges and scale linearly with V + E.',
    false, 'approved'
  ),
  (
    'q-bfs-diag-t1', 'diagnostic', 'mcq', 'medium', 'procedural', 'diagnostic',
    'Target check (BFS): Why must a node be marked visited when it is ENQUEUED rather than only when popped?',
    '["To make the graph directed", "To avoid enqueueing the same node multiple times", "To turn BFS into DFS", "To reduce vertex count"]'::JSONB,
    '{"index": 1}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"What happens if two neighbors in the current level both share an unvisited child?"},{"level":2,"kind":"reveal","text":"Both would enqueue the same child unless it is marked visited on enqueue."}]'::JSONB,
    60,
    'Marking visited on enqueue prevents duplicate queue entries and redundant work.',
    false, 'approved'
  ),

  -- DFS Diagnostic (prerequisite probes + target DFS probes)
  (
    'q-dfs-diag-s1', 'diagnostic', 'mcq', 'easy', 'conceptual', 'diagnostic',
    'Prerequisite check (Stack): After push(A), push(B), pop(), push(C), which item is returned by peek()?',
    '["A", "B", "C", "Empty"]'::JSONB,
    '{"index": 2}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"Stacks follow Last-In, First-Out (LIFO)."},{"level":2,"kind":"reveal","text":"pop() removes B, then push(C) places C on top."}]'::JSONB,
    40,
    'LIFO means the most recently pushed remaining element (C) is on top.',
    false, 'approved'
  ),
  (
    'q-dfs-diag-g1', 'diagnostic', 'mcq', 'medium', 'conceptual', 'diagnostic',
    'Prerequisite check (Graph Representation): Checking whether an edge (u, v) exists in O(1) time is best supported by which representation?',
    '["Adjacency list", "Adjacency matrix", "Edge list", "Queue of vertices"]'::JSONB,
    '{"index": 1}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"Which representation maps (u, v) straight to a 2D array cell?"},{"level":2,"kind":"reveal","text":"An adjacency matrix checks matrix[u][v] in O(1) time."}]'::JSONB,
    45,
    'Direct 2D indexing gives O(1) edge lookup at O(V^2) space cost.',
    false, 'approved'
  ),
  (
    'q-dfs-diag-t1', 'diagnostic', 'mcq', 'medium', 'procedural', 'diagnostic',
    'Target check (DFS): What is the worst-case auxiliary call-stack space complexity of recursive DFS on a connected graph with V vertices and E edges?',
    '["O(1)", "O(V)", "O(V * E)", "O(log E)"]'::JSONB,
    '{"index": 1}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"Imagine a graph that is a single straight chain of V vertices."},{"level":2,"kind":"reveal","text":"Recursion depth can reach V frames, requiring O(V) auxiliary space."}]'::JSONB,
    60,
    'Recursive DFS tracks up to V active frames on a path-shaped graph.',
    false, 'approved'
  ),

  -- BFS Post Objective (unseen equivalent pool)
  (
    'q-bfs-post-1', 'objective', 'mcq', 'medium', 'application', 'post',
    'On an unweighted graph, why does BFS find the shortest path (fewest edges) from source s to target t?',
    '["It visits higher-degree nodes first", "It explores vertices in non-decreasing order of edge distance from s", "It sorts edges by weight first", "It backtracks whenever a cycle appears"]'::JSONB,
    '{"index": 1}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"Compare distances of nodes dequeued before versus after the current level."},{"level":2,"kind":"reveal","text":"FIFO guarantees all distance-d nodes are processed before distance-(d+1) nodes."}]'::JSONB,
    60,
    'Queue ordering guarantees the first time t is reached is via minimum edges.',
    false, 'approved'
  ),
  (
    'q-bfs-post-2', 'objective', 'mcq', 'medium', 'recall', 'post',
    'What is the time complexity of BFS using an adjacency list on a graph with V vertices and E edges?',
    '["O(V)", "O(E)", "O(V + E)", "O(V^2)"]'::JSONB,
    '{"index": 2}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"Count vertex visits and adjacency-list edge scans separately."},{"level":2,"kind":"reveal","text":"Each vertex is enqueued once and each edge scanned at most twice -> O(V + E)."}]'::JSONB,
    45,
    'BFS touches every reachable vertex once and traverses its adjacency list once.',
    false, 'approved'
  ),
  (
    'q-bfs-post-3', 'objective', 'true_false', 'easy', 'conceptual', 'post',
    'True or False: BFS uses a LIFO stack internally to expand nodes level by level.',
    '["True", "False"]'::JSONB,
    '{"value": false}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"Which discipline finishes the current level before diving deeper?"},{"level":2,"kind":"reveal","text":"False — BFS uses a FIFO queue, not a LIFO stack."}]'::JSONB,
    30,
    'BFS requires FIFO queue ordering; LIFO produces depth-first exploration.',
    false, 'approved'
  ),

  -- Programming (Two Pointers with public + private test cases)
  (
    'q-tp-prog-1', 'programming', 'code', 'medium', 'programming', 'practice',
    'Given a sorted array of integers on line 1 (n followed by n sorted values) and a target on line 2, print "YES" if any two distinct elements sum to the target, otherwise print "NO". Use O(n) two pointers.',
    NULL,
    '{"strategy": "test_cases", "expected_complexity": "O(n)"}'::JSONB,
    '{"criteria": ["Uses converging left/right indices", "Handles no-solution case", "Runs in O(n) time and O(1) extra space"]}'::JSONB,
    '[{"level":1,"kind":"nudge","text":"Start left at 0 and right at n-1. Which pointer should move if the sum is too small?"},{"level":2,"kind":"reveal","text":"If arr[l] + arr[r] < target, increment l; if greater, decrement r; else print YES."}]'::JSONB,
    300,
    'Converging two pointers exploit sorted order to eliminate the nested loop.',
    false, 'approved'
  ),

  -- Application (Scenario-based, rubric-grounded)
  (
    'q-dsa-app-1', 'application', 'scenario', 'hard', 'application', 'confirmation',
    'A campus navigation app models 500 buildings with ~900 walkways (unweighted). A user asks for the route with the fewest building hops. Which graph representation and traversal should you pick, and why?',
    '["Adjacency matrix + DFS", "Adjacency list + BFS", "Adjacency matrix + Binary Search", "Linked list + Bubble Sort"]'::JSONB,
    '{"index": 1}'::JSONB,
    '{"criteria": ["Recognizes graph is sparse (900 << 500^2)", "Chooses adjacency list for O(V+E) memory", "Chooses BFS for minimum unweighted hops"]}'::JSONB,
    '[{"level":1,"kind":"nudge","text":"Compare 900 edges against 500 * 500 = 250,000 possible pairs, and consider unweighted shortest path."},{"level":2,"kind":"reveal","text":"Sparse graph -> adjacency list; fewest unweighted hops -> BFS."}]'::JSONB,
    90,
    'Adjacency list saves memory on sparse graphs and BFS guarantees minimum hop count.',
    false, 'approved'
  ),

  -- Adaptive Mixed Practice items
  (
    'q-bs-adap-1', 'adaptive', 'mcq', 'medium', 'procedural', 'practice',
    'Which midpoint computation avoids signed 32-bit integer overflow in binary search?',
    '["(low + high) / 2", "low + (high - low) / 2", "(low * high) / 2", "high - low / 2"]'::JSONB,
    '{"index": 1}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"What happens if low and high are both near INT_MAX?"},{"level":2,"kind":"reveal","text":"low + (high - low) / 2 avoids summing two large integers."}]'::JSONB,
    45,
    'Subtracting before adding keeps intermediate values within bounds.',
    false, 'approved'
  ),
  (
    'q-sw-adap-1', 'adaptive', 'mcq', 'medium', 'application', 'practice',
    'In a fixed-size sliding window of length k over an array of length n, how do you compute the next window sum from the previous sum in O(1)?',
    '["Re-sum all k elements", "prev_sum - arr[i - k] + arr[i]", "prev_sum + arr[i - k] - arr[i]", "Sort the window first"]'::JSONB,
    '{"index": 1}'::JSONB,
    NULL,
    '[{"level":1,"kind":"nudge","text":"Identify which single element leaves the window and which single element enters."},{"level":2,"kind":"reveal","text":"Subtract the exiting element arr[i - k] and add the entering element arr[i]."}]'::JSONB,
    50,
    'Incremental add/subtract reduces repeated window sums from O(nk) to O(n).',
    false, 'approved'
  )
ON CONFLICT (id) DO UPDATE
  SET category = EXCLUDED.category,
      item_format = EXCLUDED.item_format,
      difficulty = EXCLUDED.difficulty,
      difficulty_type = EXCLUDED.difficulty_type,
      phase_pool = EXCLUDED.phase_pool,
      prompt = EXCLUDED.prompt,
      options = EXCLUDED.options,
      correct_answer = EXCLUDED.correct_answer,
      rubric = EXCLUDED.rubric,
      hints = EXCLUDED.hints,
      expected_time_sec = EXCLUDED.expected_time_sec,
      explanation = EXCLUDED.explanation,
      review_status = EXCLUDED.review_status;

-- 3. Question -> Concept Mappings (incl. prerequisite probe flags)
INSERT INTO aura.question_concept_map (question_id, concept_id, is_primary, is_prereq_probe) VALUES
  ('q-arr-obj-1',   'arr-memory-indexing',   true, false),
  ('q-arr-obj-2',   'arr-operations',        true, false),
  ('q-arr-obj-3',   'binary-search',         true, false),
  ('q-bfs-diag-q1', 'queue-operations',      true, true),
  ('q-bfs-diag-q1', 'bfs-traversal',         false, true),
  ('q-bfs-diag-g1', 'graph-representations', true, true),
  ('q-bfs-diag-g1', 'bfs-traversal',         false, true),
  ('q-bfs-diag-t1', 'bfs-traversal',         true, false),
  ('q-dfs-diag-s1', 'stack-operations',      true, true),
  ('q-dfs-diag-s1', 'dfs-traversal',         false, true),
  ('q-dfs-diag-g1', 'graph-representations', true, true),
  ('q-dfs-diag-g1', 'dfs-traversal',         false, true),
  ('q-dfs-diag-t1', 'dfs-traversal',         true, false),
  ('q-bfs-post-1',  'bfs-traversal',         true, false),
  ('q-bfs-post-2',  'bfs-traversal',         true, false),
  ('q-bfs-post-3',  'bfs-traversal',         true, false),
  ('q-tp-prog-1',   'tp-opposite-ends',      true, false),
  ('q-dsa-app-1',   'traversal-applications',true, false),
  ('q-dsa-app-1',   'graph-representations', false, false),
  ('q-bs-adap-1',   'search-complexity',     true, false),
  ('q-sw-adap-1',   'sw-fixed-window',       true, false)
ON CONFLICT (question_id, concept_id) DO UPDATE
  SET is_primary = EXCLUDED.is_primary,
      is_prereq_probe = EXCLUDED.is_prereq_probe;

-- 4. Assessment -> Questions Ordering
INSERT INTO aura.assessment_questions (assessment_id, question_id, seq_order) VALUES
  ('assess-arrays-objective',    'q-arr-obj-1',   1),
  ('assess-arrays-objective',    'q-arr-obj-2',   2),
  ('assess-arrays-objective',    'q-arr-obj-3',   3),
  ('assess-bfs-diagnostic',      'q-bfs-diag-q1', 1),
  ('assess-bfs-diagnostic',      'q-bfs-diag-g1', 2),
  ('assess-bfs-diagnostic',      'q-bfs-diag-t1', 3),
  ('assess-dfs-diagnostic',      'q-dfs-diag-s1', 1),
  ('assess-dfs-diagnostic',      'q-dfs-diag-g1', 2),
  ('assess-dfs-diagnostic',      'q-dfs-diag-t1', 3),
  ('assess-bfs-post-objective',  'q-bfs-post-1',  1),
  ('assess-bfs-post-objective',  'q-bfs-post-2',  2),
  ('assess-bfs-post-objective',  'q-bfs-post-3',  3),
  ('assess-two-sum-programming', 'q-tp-prog-1',   1),
  ('assess-dsa-application',     'q-dsa-app-1',   1),
  ('assess-dsa-adaptive',        'q-bs-adap-1',   1),
  ('assess-dsa-adaptive',        'q-sw-adap-1',   2)
ON CONFLICT (assessment_id, question_id) DO UPDATE
  SET seq_order = EXCLUDED.seq_order;

-- 5. Public + Private Programming Test Cases (idempotent guard)
DELETE FROM aura.programming_test_cases WHERE question_id = 'q-tp-prog-1';
INSERT INTO aura.programming_test_cases (question_id, stdin, expected_out, is_private, time_limit_ms, memory_kb) VALUES
  ('q-tp-prog-1', E'5\n1 2 4 6 10\n8\n',     'YES', false, 2000, 262144),
  ('q-tp-prog-1', E'4\n1 2 3 9\n8\n',        'NO',  false, 2000, 262144),
  ('q-tp-prog-1', E'6\n-5 -2 0 3 7 12\n5\n', 'YES', true,  2000, 262144),
  ('q-tp-prog-1', E'2\n4 4\n8\n',            'YES', true,  2000, 262144),
  ('q-tp-prog-1', E'1\n4\n8\n',              'NO',  true,  2000, 262144);
