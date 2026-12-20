import { InterventionModality, TaggedLearningResource } from '@/lib/courses/types'
import { getInteractiveToolUrl, getSupabaseStorageUrl } from '@/lib/supabase/storage'

/**
 * Tagged Content Store for AITE.
 * Every entry MUST carry an explicit conceptId, modality, and difficulty.
 * Any unlabeled item is strictly invisible to AITE selection.
 */
export const AITE_CONTENT_CATALOG: TaggedLearningResource[] = [
  // ── BFS ─────────────────────────────────────────────────────
  {
    id: 'bfs-video-main',
    conceptId: 'bfs',
    modality: 'video',
    title: 'Breadth-First Search Video Review',
    description: 'Revisit the level-order BFS walkthrough with queue visualization.',
    difficulty: 'easy',
    url: getSupabaseStorageUrl('videos', 'tree-graph-traversals/bfs.mp4'),
  },
  {
    id: 'bfs-sim-1',
    conceptId: 'bfs',
    modality: 'simulation',
    title: 'Interactive BFS Graph Simulator',
    description: 'Step through BFS node discovery and queue states interactively.',
    difficulty: 'medium',
    url: getInteractiveToolUrl('simulators', 'tree-graph-traversals/bfs-simulator.html'),
  },
  {
    id: 'bfs-tracer-1',
    conceptId: 'bfs',
    modality: 'visual_tracer',
    title: 'Guided BFS Line-by-Line Visual Tracer',
    description: 'Watch BFS Python code execute line by line alongside a live graph & queue.',
    difficulty: 'easy',
  },
  {
    id: 'bfs-flash-1',
    conceptId: 'bfs',
    modality: 'flashcards',
    title: 'BFS Recall Flashcards',
    description: 'Drill BFS queue rules, visited checks, and O(V + E) complexity.',
    difficulty: 'easy',
    url: getInteractiveToolUrl('flashcards', 'tree-graph-traversals/bfs-flashcards.html'),
  },
  {
    id: 'bfs-compiler-1',
    conceptId: 'bfs',
    modality: 'compiler',
    title: 'BFS Hands-On Code Playground',
    description: 'Modify and run BFS traversal code directly in Python/Java/C++.',
    difficulty: 'hard',
  },
  {
    id: 'bfs-tutor-1',
    conceptId: 'bfs',
    modality: 'ai_tutor',
    title: 'AxonBuddy Socratic BFS Hints',
    description: 'Step-by-step guiding hints targeting your exact BFS misconception.',
    difficulty: 'medium',
  },

  // ── DFS ─────────────────────────────────────────────────────
  {
    id: 'dfs-video-main',
    conceptId: 'dfs',
    modality: 'video',
    title: 'Depth-First Search Video Review',
    description: 'Revisit recursive & stack-based depth-first exploration.',
    difficulty: 'easy',
    url: getSupabaseStorageUrl('videos', 'tree-graph-traversals/dfs.mp4'),
  },
  {
    id: 'dfs-sim-1',
    conceptId: 'dfs',
    modality: 'simulation',
    title: 'Interactive DFS Graph Simulator',
    description: 'Explore depth-first diving and backtracking step by step.',
    difficulty: 'medium',
    url: getInteractiveToolUrl('simulators', 'tree-graph-traversals/dfs-simulator.html'),
  },
  {
    id: 'dfs-tracer-1',
    conceptId: 'dfs',
    modality: 'visual_tracer',
    title: 'Guided DFS Call-Stack Visual Tracer',
    description: 'Observe recursion frames and backtracking live line by line.',
    difficulty: 'easy',
  },
  {
    id: 'dfs-flash-1',
    conceptId: 'dfs',
    modality: 'flashcards',
    title: 'DFS Concept Flashcards',
    description: 'Reinforce LIFO stack behavior, cycles, and space complexity.',
    difficulty: 'easy',
    url: getInteractiveToolUrl('flashcards', 'tree-graph-traversals/dfs-flashcards.html'),
  },
  {
    id: 'dfs-compiler-1',
    conceptId: 'dfs',
    modality: 'compiler',
    title: 'DFS Hands-On Code Playground',
    description: 'Implement recursive or iterative DFS in the code sandbox.',
    difficulty: 'hard',
  },
  {
    id: 'dfs-tutor-1',
    conceptId: 'dfs',
    modality: 'ai_tutor',
    title: 'AxonBuddy Socratic DFS Hints',
    description: 'Guided hint conversation on recursion & backtracking.',
    difficulty: 'medium',
  },

  // ── BST ─────────────────────────────────────────────────────
  {
    id: 'bst-video-main',
    conceptId: 'bst',
    modality: 'video',
    title: 'Binary Search Tree Video Review',
    description: 'Review BST ordering invariants and search/insertion paths.',
    difficulty: 'easy',
    url: getSupabaseStorageUrl('videos', 'tree-graph-traversals/bst.mp4'),
  },
  {
    id: 'bst-sim-1',
    conceptId: 'bst',
    modality: 'simulation',
    title: 'Interactive BST Tree Simulator',
    description: 'Insert and search keys visually on a live Binary Search Tree.',
    difficulty: 'medium',
    url: getInteractiveToolUrl('simulators', 'tree-graph-traversals/bst-simulator.html'),
  },
  {
    id: 'bst-tracer-1',
    conceptId: 'bst',
    modality: 'visual_tracer',
    title: 'Guided BST Insertion Visual Tracer',
    description: 'Trace every comparison (val < root.val) while nodes attach.',
    difficulty: 'easy',
  },
  {
    id: 'bst-flash-1',
    conceptId: 'bst',
    modality: 'flashcards',
    title: 'BST Properties Flashcards',
    description: 'Practice BST invariants, inorder sorting, and balanced vs skewed bounds.',
    difficulty: 'easy',
    url: getInteractiveToolUrl('flashcards', 'tree-graph-traversals/bst-flashcards.html'),
  },
  {
    id: 'bst-compiler-1',
    conceptId: 'bst',
    modality: 'compiler',
    title: 'BST Hands-On Code Playground',
    description: 'Code BST insertion and search operations in the playground.',
    difficulty: 'hard',
  },
  {
    id: 'bst-tutor-1',
    conceptId: 'bst',
    modality: 'ai_tutor',
    title: 'AxonBuddy Socratic BST Hints',
    description: 'Targeted hints on left/right decisions and worst-case skew.',
    difficulty: 'medium',
  },

  // ── Insertion Sort ──────────────────────────────────────────
  {
    id: 'ins-video-main',
    conceptId: 'insertion_sort',
    modality: 'video',
    title: 'Insertion Sort Video Review',
    description: 'Revisit incremental sorting and shifting larger elements right.',
    difficulty: 'easy',
    url: getSupabaseStorageUrl('videos', 'sorting-searching/insertion_sort.mp4'),
  },
  {
    id: 'ins-sim-1',
    conceptId: 'insertion_sort',
    modality: 'simulation',
    title: 'Interactive Insertion Sort Simulator',
    description: 'Watch swaps, comparisons, and sorted prefix growth.',
    difficulty: 'medium',
    url: getInteractiveToolUrl('simulators', 'sorting-searching/insertion-sort-simulator.html'),
  },
  {
    id: 'ins-tracer-1',
    conceptId: 'insertion_sort',
    modality: 'visual_tracer',
    title: 'Guided Insertion Sort Visual Tracer',
    description: 'Step through i, j, and key pointers with your own custom numbers.',
    difficulty: 'easy',
  },
  {
    id: 'ins-flash-1',
    conceptId: 'insertion_sort',
    modality: 'flashcards',
    title: 'Insertion Sort Flashcards',
    description: 'Review best/worst-case bounds, stability, and nearly-sorted behavior.',
    difficulty: 'easy',
    url: getInteractiveToolUrl('flashcards', 'sorting-searching/insertion-sort-flashcards.html'),
  },
  {
    id: 'ins-compiler-1',
    conceptId: 'insertion_sort',
    modality: 'compiler',
    title: 'Insertion Sort Code Playground',
    description: 'Write and test insertion sort on custom edge-case inputs.',
    difficulty: 'hard',
  },
  {
    id: 'ins-tutor-1',
    conceptId: 'insertion_sort',
    modality: 'ai_tutor',
    title: 'AxonBuddy Socratic Sorting Hints',
    description: 'Guided hint walk-through for shifting vs swapping.',
    difficulty: 'medium',
  },

  // ── Max / Min Heap ──────────────────────────────────────────
  {
    id: 'heap-video-main',
    conceptId: 'max_min_heap',
    modality: 'video',
    title: 'Min & Max Heap Video Review',
    description: 'Review complete binary tree array indexing and heapify.',
    difficulty: 'easy',
    url: getSupabaseStorageUrl('videos', 'sorting-searching/max_min_heap.mp4'),
  },
  {
    id: 'heap-sim-1',
    conceptId: 'max_min_heap',
    modality: 'simulation',
    title: 'Interactive Heap Simulator',
    description: 'Test heap insertion, extract-max/min, and heapify visuals.',
    difficulty: 'medium',
    url: getInteractiveToolUrl('simulators', 'sorting-searching/heap-simulator.html'),
  },
  {
    id: 'heap-tracer-1',
    conceptId: 'max_min_heap',
    modality: 'visual_tracer',
    title: 'Guided Heapify Visual Tracer',
    description: 'Trace parent, left, right, and largest index swaps live.',
    difficulty: 'easy',
  },
  {
    id: 'heap-flash-1',
    conceptId: 'max_min_heap',
    modality: 'flashcards',
    title: 'Heap Concepts Flashcards',
    description: 'Drill 0-indexed child formulas and O(log n) operations.',
    difficulty: 'easy',
    url: getInteractiveToolUrl('flashcards', 'sorting-searching/heap-flashcards.html'),
  },
  {
    id: 'heap-compiler-1',
    conceptId: 'max_min_heap',
    modality: 'compiler',
    title: 'Heap Code Playground',
    description: 'Experiment with heapq and custom heapify in Python/C++.',
    difficulty: 'hard',
  },
  {
    id: 'heap-tutor-1',
    conceptId: 'max_min_heap',
    modality: 'ai_tutor',
    title: 'AxonBuddy Socratic Heap Hints',
    description: 'Step-by-step hints on heapify direction and parent-child order.',
    difficulty: 'medium',
  },
]

const UNIVERSAL_FALLBACK_MODALITIES: Array<{
  modality: InterventionModality
  title: string
  description: string
}> = [
  {
    modality: 'visual_tracer',
    title: 'Guided Visual Code Tracer',
    description: 'Inspect code execution line by line alongside data-structure changes.',
  },
  {
    modality: 'compiler',
    title: 'Hands-On Code Playground',
    description: 'Test and debug this concept with live code execution.',
  },
  {
    modality: 'ai_tutor',
    title: 'AxonBuddy Socratic Hints',
    description: 'Work through step-by-step guiding hints without answer dumping.',
  },
]

/**
 * Returns ONLY tagged resources belonging to the given conceptId,
 * excluding any modality already tried and failed in this episode.
 * Unlabeled resources (missing conceptId or modality) are strictly excluded.
 */
export function getEligibleTaggedResources(
  conceptId: string,
  excludedArms: InterventionModality[] = []
): TaggedLearningResource[] {
  const labeled = AITE_CONTENT_CATALOG.filter(
    (item) =>
      Boolean(item.conceptId) &&
      Boolean(item.modality) &&
      item.conceptId === conceptId &&
      !excludedArms.includes(item.modality)
  )

  if (labeled.length > 0) return labeled

  // Tagged universal fallback for fundamental modules
  return UNIVERSAL_FALLBACK_MODALITIES.filter((m) => !excludedArms.includes(m.modality)).map(
    (m) => ({
      id: `${conceptId}-${m.modality}-fallback`,
      conceptId,
      modality: m.modality,
      title: m.title,
      description: m.description,
      difficulty: 'easy',
    })
  )
}
