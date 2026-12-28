export type ResourceProvider = 'youtube' | 'supabase_storage' | 'internal' | 'external'
export type ReviewStatus = 'draft' | 'approved' | 'archived'

export interface CurriculumCourse {
  id: string
  code: string
  title: string
  description: string | null
  isPublished: boolean
  chapterCount?: number
  conceptCount?: number
}

export interface CurriculumChapter {
  id: string
  courseId: string
  seqOrder: number
  title: string
  description: string | null
}

export interface CurriculumConcept {
  id: string
  courseId: string
  chapterId: string | null
  title: string
  description: string | null
  conceptIsCode: boolean
  conceptIsAbstract: boolean
  decayLambda: number
  masteryTarget: number
}

export interface PrerequisiteEdge {
  conceptId: string
  prerequisiteConceptId: string
  weight: number
  rationale: string | null
  edgeVersion: number
}

export interface LearningObjective {
  id: string
  conceptId: string
  statement: string
  bloomLevel: string | null
}

export interface LearningResource {
  id: string
  conceptId: string
  objectiveId: string | null
  toolCategory: string
  mode: string | null
  title: string
  description: string | null
  difficulty: 'easy' | 'medium' | 'hard'
  provider: ResourceProvider
  externalRef: string | null
  embedUrl: string | null
  durationSeconds: number | null
  isPassive: boolean
  reviewStatus: ReviewStatus
  contentPayload: Record<string, unknown>
}

export interface CandidatePrerequisite {
  conceptId: string
  title: string
  chapterId: string | null
  distance: number
  weight: number
  rationale: string | null
  isCrossChapter: boolean
}

export interface PkgNode {
  id: string
  label: string
  chapterId: string | null
  chapterTitle: string | null
  chapterSeq: number | null
  isCode: boolean
  isAbstract: boolean
  approvedResourceCount: number
  isFocus: boolean
  isConfirmedGap: boolean
  isCandidatePrereq: boolean
  distanceFromFocus: number | null
}

export interface PkgEdge {
  source: string // prerequisiteConceptId
  target: string // conceptId
  type: 'PREREQUISITE_OF'
  weight: number
  rationale: string | null
  isCrossChapter: boolean
}

export interface PkgSnapshot {
  source: 'postgres' | 'neo4j'
  courseId: string
  focusConceptId: string | null
  nodes: PkgNode[]
  edges: PkgEdge[]
  candidatePrerequisites: CandidatePrerequisite[]
  outboxPendingCount?: number
  neo4jConfigured?: boolean
}
