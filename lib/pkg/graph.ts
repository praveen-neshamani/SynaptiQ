import type {
  CandidatePrerequisite,
  CurriculumChapter,
  CurriculumConcept,
  PkgEdge,
  PkgNode,
  PkgSnapshot,
  PrerequisiteEdge,
} from '@/lib/pkg/types'

/**
 * Normalizes a Google Drive URL/file ID or YouTube ID into a safe iframe embed URL.
 * Returns null if no externalRef is attached yet.
 */
export function normalizeVideoEmbedUrl(
  provider: string,
  externalRef: string | null | undefined,
  contentPayload?: Record<string, unknown> | null
): string | null {
  const ref = externalRef?.trim()
  if (!ref) return null

  if (provider === 'youtube') {
    const idMatch =
      ref.match(/^[A-Za-z0-9_-]{11}$/)?.[0] ||
      ref.match(/[?&]v=([A-Za-z0-9_-]{11})/)?.[1] ||
      ref.match(/youtu\.be\/([A-Za-z0-9_-]{11})/)?.[1] ||
      ref.match(/youtube\.com\/embed\/([A-Za-z0-9_-]{11})/)?.[1]
    if (!idMatch) return null

    const params = new URLSearchParams({ rel: '0' })
    const startSec = Number(contentPayload?.start_sec)
    const endSec = Number(contentPayload?.end_sec)
    if (Number.isFinite(startSec) && startSec >= 0) params.set('start', String(Math.floor(startSec)))
    if (Number.isFinite(endSec) && endSec > 0 && (!Number.isFinite(startSec) || endSec > startSec)) {
      params.set('end', String(Math.floor(endSec)))
    }
    return `https://www.youtube.com/embed/${idMatch}?${params.toString()}`
  }

  if (provider === 'external') {
    // Google Drive file share/view URL or bare file ID
    const driveId =
      ref.match(/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/)?.[1] ||
      ref.match(/drive\.google\.com\/open\?id=([A-Za-z0-9_-]+)/)?.[1] ||
      (/^[A-Za-z0-9_-]{20,}$/.test(ref) ? ref : null)

    if (driveId) {
      return `https://drive.google.com/file/d/${driveId}/preview`
    }

    try {
      const parsed = new URL(ref)
      if (parsed.protocol === 'https:') return parsed.toString()
    } catch {
      return null
    }
  }

  return null
}

/**
 * Kahn's topological sort cycle detector for the concept prerequisite DAG.
 * Edge direction: prerequisiteConceptId -> conceptId.
 */
export function detectPrerequisiteCycle(
  conceptIds: string[],
  edges: Array<{ conceptId: string; prerequisiteConceptId: string }>
): { hasCycle: boolean; cycleNodes: string[]; topologicalOrder: string[] } {
  const nodeSet = new Set(conceptIds)
  const inDegree = new Map<string, number>()
  const adj = new Map<string, string[]>()

  for (const id of nodeSet) {
    inDegree.set(id, 0)
    adj.set(id, [])
  }

  for (const edge of edges) {
    if (!nodeSet.has(edge.conceptId) || !nodeSet.has(edge.prerequisiteConceptId)) continue
    adj.get(edge.prerequisiteConceptId)!.push(edge.conceptId)
    inDegree.set(edge.conceptId, (inDegree.get(edge.conceptId) ?? 0) + 1)
  }

  const queue: string[] = []
  for (const [id, deg] of inDegree) {
    if (deg === 0) queue.push(id)
  }

  const topologicalOrder: string[] = []
  while (queue.length > 0) {
    const curr = queue.shift()!
    topologicalOrder.push(curr)
    for (const next of adj.get(curr) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 0) - 1
      inDegree.set(next, nextDeg)
      if (nextDeg === 0) queue.push(next)
    }
  }

  const cycleNodes =
    topologicalOrder.length === nodeSet.size
      ? []
      : Array.from(nodeSet).filter((id) => !topologicalOrder.includes(id))

  return {
    hasCycle: cycleNodes.length > 0,
    cycleNodes,
    topologicalOrder,
  }
}

/**
 * Upstream BFS over PREREQUISITE_OF edges.
 * A returned edge is a *candidate* for diagnosis, NOT proof of a learner gap.
 */
export function getCandidatePrerequisites(
  targetConceptId: string,
  concepts: CurriculumConcept[],
  edges: PrerequisiteEdge[],
  maxDepth = 4
): CandidatePrerequisite[] {
  const conceptMap = new Map(concepts.map((c) => [c.id, c]))
  const target = conceptMap.get(targetConceptId)
  if (!target) return []

  const incomingByConcept = new Map<string, PrerequisiteEdge[]>()
  for (const edge of edges) {
    const list = incomingByConcept.get(edge.conceptId) ?? []
    list.push(edge)
    incomingByConcept.set(edge.conceptId, list)
  }

  const visited = new Set<string>([targetConceptId])
  const results: CandidatePrerequisite[] = []
  const queue: Array<{ conceptId: string; distance: number }> = [
    { conceptId: targetConceptId, distance: 0 },
  ]

  while (queue.length > 0) {
    const { conceptId, distance } = queue.shift()!
    if (distance >= maxDepth) continue

    for (const edge of incomingByConcept.get(conceptId) ?? []) {
      const prereqId = edge.prerequisiteConceptId
      if (visited.has(prereqId)) continue
      visited.add(prereqId)

      const prereq = conceptMap.get(prereqId)
      if (!prereq) continue

      results.push({
        conceptId: prereq.id,
        title: prereq.title,
        chapterId: prereq.chapterId,
        distance: distance + 1,
        weight: edge.weight,
        rationale: edge.rationale,
        isCrossChapter:
          Boolean(target.chapterId && prereq.chapterId) &&
          prereq.chapterId !== target.chapterId,
      })

      queue.push({ conceptId: prereqId, distance: distance + 1 })
    }
  }

  return results.sort((a, b) => a.distance - b.distance || b.weight - a.weight)
}

export function buildPkgSnapshot(params: {
  source: 'postgres' | 'neo4j'
  courseId: string
  focusConceptId?: string | null
  confirmedGapIds?: string[]
  chapters: CurriculumChapter[]
  concepts: CurriculumConcept[]
  edges: PrerequisiteEdge[]
  approvedResourceCounts: Map<string, number>
  outboxPendingCount?: number
  neo4jConfigured?: boolean
}): PkgSnapshot {
  const chapterMap = new Map(params.chapters.map((ch) => [ch.id, ch]))
  const conceptMap = new Map(params.concepts.map((c) => [c.id, c]))
  const confirmedSet = new Set(params.confirmedGapIds ?? [])
  const focusId =
    params.focusConceptId && conceptMap.has(params.focusConceptId)
      ? params.focusConceptId
      : null

  const candidatePrerequisites = focusId
    ? getCandidatePrerequisites(focusId, params.concepts, params.edges)
    : []
  const candidateDistance = new Map(
    candidatePrerequisites.map((p) => [p.conceptId, p.distance])
  )

  const nodes: PkgNode[] = params.concepts.map((c) => {
    const ch = c.chapterId ? chapterMap.get(c.chapterId) : undefined
    return {
      id: c.id,
      label: c.title,
      chapterId: c.chapterId,
      chapterTitle: ch?.title ?? null,
      chapterSeq: ch?.seqOrder ?? null,
      isCode: c.conceptIsCode,
      isAbstract: c.conceptIsAbstract,
      approvedResourceCount: params.approvedResourceCounts.get(c.id) ?? 0,
      isFocus: c.id === focusId,
      isConfirmedGap: confirmedSet.has(c.id),
      isCandidatePrereq: candidateDistance.has(c.id),
      distanceFromFocus: c.id === focusId ? 0 : (candidateDistance.get(c.id) ?? null),
    }
  })

  const edges: PkgEdge[] = params.edges
    .filter((e) => conceptMap.has(e.conceptId) && conceptMap.has(e.prerequisiteConceptId))
    .map((e) => {
      const from = conceptMap.get(e.prerequisiteConceptId)!
      const to = conceptMap.get(e.conceptId)!
      return {
        source: e.prerequisiteConceptId,
        target: e.conceptId,
        type: 'PREREQUISITE_OF',
        weight: e.weight,
        rationale: e.rationale,
        isCrossChapter:
          Boolean(from.chapterId && to.chapterId) && from.chapterId !== to.chapterId,
      }
    })

  return {
    source: params.source,
    courseId: params.courseId,
    focusConceptId: focusId,
    nodes,
    edges,
    candidatePrerequisites,
    outboxPendingCount: params.outboxPendingCount,
    neo4jConfigured: params.neo4jConfigured,
  }
}
