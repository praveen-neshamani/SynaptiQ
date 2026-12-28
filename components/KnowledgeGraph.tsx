'use client'

import { useMemo } from 'react'
import { CourseVideo } from '@/lib/courseData'
import PkgSolarGraph from '@/components/pkg/PkgSolarGraph'

interface Props {
  playlist: CourseVideo[]
  currentIndex: number
  newlyInsertedId: string | null
  courseId?: string
}

// Map legacy static course video IDs onto stable `aura.concepts` IDs.
const LEGACY_TO_CONCEPT_ID: Record<string, string> = {
  bfs: 'bfs-traversal',
  dfs: 'dfs-traversal',
  fund_queue: 'queue-operations',
  fund_stack: 'stack-operations',
  insertion_sort: 'basic-sorting',
  fund_array: 'arr-memory-indexing',
}

export default function KnowledgeGraph({
  playlist,
  currentIndex,
  newlyInsertedId,
  courseId = 'dsa-101',
}: Props) {
  const currentVideo = playlist[currentIndex]

  const { focusConceptId, confirmedGapIds } = useMemo(() => {
    const focus = currentVideo ? LEGACY_TO_CONCEPT_ID[currentVideo.id] ?? null : null
    const gaps: string[] = []

    if (currentVideo) {
      for (const item of playlist) {
        if (item.isFundamental && item.insertedAfter === currentVideo.id) {
          const mapped = LEGACY_TO_CONCEPT_ID[item.id]
          if (mapped && !gaps.includes(mapped)) gaps.push(mapped)
        }
      }
    }

    if (newlyInsertedId) {
      const mapped = LEGACY_TO_CONCEPT_ID[newlyInsertedId]
      if (mapped && !gaps.includes(mapped)) gaps.push(mapped)
    }

    return { focusConceptId: focus, confirmedGapIds: gaps }
  }, [playlist, currentVideo, newlyInsertedId])

  return (
    <div className="w-full h-full bg-[#F5F5F0] p-4 box-border overflow-hidden">
      <PkgSolarGraph
        courseId={courseId}
        focusConceptId={focusConceptId}
        confirmedGapIds={confirmedGapIds}
      />
    </div>
  )
}
