// ─────────────────────────────────────────────────────────────
// lib/coursesRegistry.ts
// Central registry for all learning paths
// ─────────────────────────────────────────────────────────────

import { CourseVideo } from './types'
import {
  treeGraphMainVideos,
  treeGraphFundamentals,
} from './tree-graph-traversals'
import {
  sortingSearchingMainVideos,
  sortingSearchingFundamentals,
} from './sorting-searching'

export interface Course {
  id: string
  title: string
  description: string
  thumbnail: string
  mainVideos: CourseVideo[]
  fundamentals: Record<string, CourseVideo>
}

// ALL COURSES REGISTRY
// NOTE: Quiz answer keys are intentionally NOT part of this client-facing registry.
// Questions and grading are served from server-only API routes.
export const courses: Record<string, Course> = {
  'tree-graph-traversals': {
    id: 'tree-graph-traversals',
    title: 'Tree and Graph Traversals',
    description: 'Master BFS, DFS, and Binary Search Trees with hands-on examples and real-world applications.',
    thumbnail: 'tree-graph',
    mainVideos: treeGraphMainVideos,
    fundamentals: treeGraphFundamentals,
  },
  'sorting-searching': {
    id: 'sorting-searching',
    title: 'Sorting and Searching Algorithms',
    description: 'Learn Binary Search, Insertion Sort, and Heap Sort with step-by-step visualizations.',
    thumbnail: 'sorting-searching',
    mainVideos: sortingSearchingMainVideos,
    fundamentals: sortingSearchingFundamentals,
  },
}

// Helper function to get course by ID
export function getCourse(courseId: string): Course | null {
  return courses[courseId] || null
}

// Helper function to get all courses as array
export function getAllCourses(): Course[] {
  return Object.values(courses)
}
