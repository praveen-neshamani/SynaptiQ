import { getAuraAdmin } from '@/lib/supabase/aura-admin'
import { buildPkgSnapshot, normalizeVideoEmbedUrl } from '@/lib/pkg/graph'
import { getNeo4jConfig } from '@/lib/pkg/neo4j'
import type {
  CurriculumChapter,
  CurriculumConcept,
  CurriculumCourse,
  LearningObjective,
  LearningResource,
  PkgSnapshot,
  PrerequisiteEdge,
} from '@/lib/pkg/types'

export async function listCoursesForUser(options: {
  isAdmin: boolean
  courseIds: string[]
}): Promise<CurriculumCourse[]> {
  const db = getAuraAdmin()

  const { data: courses, error } = await db
    .from('courses')
    .select('id, code, title, description, is_published')
    .order('id', { ascending: true })

  if (error) throw error

  const allowed = (courses ?? []).filter(
    (c: any) => options.isAdmin || c.is_published || options.courseIds.includes(c.id)
  )

  const [chaptersRes, conceptsRes] = await Promise.all([
    db.from('chapters').select('course_id'),
    db.from('concepts').select('course_id'),
  ])

  const chapterCounts = new Map<string, number>()
  const conceptCounts = new Map<string, number>()
  for (const row of chaptersRes.data ?? []) {
    chapterCounts.set(row.course_id, (chapterCounts.get(row.course_id) ?? 0) + 1)
  }
  for (const row of conceptsRes.data ?? []) {
    conceptCounts.set(row.course_id, (conceptCounts.get(row.course_id) ?? 0) + 1)
  }

  return allowed.map((c: any) => ({
    id: c.id,
    code: c.code,
    title: c.title,
    description: c.description ?? null,
    isPublished: Boolean(c.is_published),
    chapterCount: chapterCounts.get(c.id) ?? 0,
    conceptCount: conceptCounts.get(c.id) ?? 0,
  }))
}

export async function loadCourseCurriculum(
  courseId: string,
  options: { includeDrafts: boolean }
): Promise<{
  course: CurriculumCourse | null
  chapters: CurriculumChapter[]
  concepts: CurriculumConcept[]
  prerequisites: PrerequisiteEdge[]
  approvedResourceCounts: Record<string, number>
  draftResourceCounts?: Record<string, number>
}> {
  const db = getAuraAdmin()

  const { data: courseRow, error: cErr } = await db
    .from('courses')
    .select('id, code, title, description, is_published')
    .eq('id', courseId)
    .maybeSingle()

  if (cErr) throw cErr
  if (!courseRow) {
    return {
      course: null,
      chapters: [],
      concepts: [],
      prerequisites: [],
      approvedResourceCounts: {},
    }
  }

  const [chaptersRes, conceptsRes] = await Promise.all([
    db
      .from('chapters')
      .select('id, course_id, seq_order, title, description')
      .eq('course_id', courseId)
      .order('seq_order', { ascending: true }),
    db
      .from('concepts')
      .select(
        'id, course_id, chapter_id, title, description, concept_is_code, concept_is_abstract, decay_lambda, mastery_target'
      )
      .eq('course_id', courseId)
      .order('id', { ascending: true }),
  ])

  if (chaptersRes.error) throw chaptersRes.error
  if (conceptsRes.error) throw conceptsRes.error

  const conceptIds = (conceptsRes.data ?? []).map((c: any) => c.id as string)
  let prerequisites: PrerequisiteEdge[] = []
  const approvedCounts: Record<string, number> = {}
  const draftCounts: Record<string, number> = {}

  if (conceptIds.length > 0) {
    const [prereqRes, resourcesRes] = await Promise.all([
      db
        .from('concept_prerequisites')
        .select('concept_id, prerequisite_concept_id, weight, rationale, edge_version')
        .in('concept_id', conceptIds),
      db
        .from('learning_resources')
        .select('concept_id, review_status')
        .in('concept_id', conceptIds),
    ])

    if (prereqRes.error) throw prereqRes.error
    if (resourcesRes.error) throw resourcesRes.error

    prerequisites = (prereqRes.data ?? []).map((p: any) => ({
      conceptId: p.concept_id,
      prerequisiteConceptId: p.prerequisite_concept_id,
      weight: Number(p.weight),
      rationale: p.rationale ?? null,
      edgeVersion: Number(p.edge_version),
    }))

    for (const r of resourcesRes.data ?? []) {
      if (r.review_status === 'approved') {
        approvedCounts[r.concept_id] = (approvedCounts[r.concept_id] ?? 0) + 1
      } else if (options.includeDrafts && r.review_status === 'draft') {
        draftCounts[r.concept_id] = (draftCounts[r.concept_id] ?? 0) + 1
      }
    }
  }

  const chapters: CurriculumChapter[] = (chaptersRes.data ?? []).map((ch: any) => ({
    id: ch.id,
    courseId: ch.course_id,
    seqOrder: Number(ch.seq_order),
    title: ch.title,
    description: ch.description ?? null,
  }))

  const concepts: CurriculumConcept[] = (conceptsRes.data ?? []).map((co: any) => ({
    id: co.id,
    courseId: co.course_id,
    chapterId: co.chapter_id ?? null,
    title: co.title,
    description: co.description ?? null,
    conceptIsCode: Boolean(co.concept_is_code),
    conceptIsAbstract: Boolean(co.concept_is_abstract),
    decayLambda: Number(co.decay_lambda),
    masteryTarget: Number(co.mastery_target),
  }))

  return {
    course: {
      id: courseRow.id,
      code: courseRow.code,
      title: courseRow.title,
      description: courseRow.description ?? null,
      isPublished: Boolean(courseRow.is_published),
      chapterCount: chapters.length,
      conceptCount: concepts.length,
    },
    chapters,
    concepts,
    prerequisites,
    approvedResourceCounts: approvedCounts,
    ...(options.includeDrafts ? { draftResourceCounts: draftCounts } : {}),
  }
}

export async function loadConceptDetail(
  conceptId: string,
  options: { includeDrafts: boolean }
): Promise<{
  concept: CurriculumConcept | null
  objectives: LearningObjective[]
  resources: LearningResource[]
  directPrerequisites: Array<PrerequisiteEdge & { title: string; chapterId: string | null }>
  dependents: Array<{ conceptId: string; title: string; chapterId: string | null; weight: number }>
}> {
  const db = getAuraAdmin()

  const { data: row, error } = await db
    .from('concepts')
    .select(
      'id, course_id, chapter_id, title, description, concept_is_code, concept_is_abstract, decay_lambda, mastery_target'
    )
    .eq('id', conceptId)
    .maybeSingle()

  if (error) throw error
  if (!row) {
    return {
      concept: null,
      objectives: [],
      resources: [],
      directPrerequisites: [],
      dependents: [],
    }
  }

  let resourceQuery = db
    .from('learning_resources')
    .select(
      'id, concept_id, objective_id, tool_category, mode, title, description, difficulty, provider, external_ref, duration_seconds, is_passive, review_status, content_payload'
    )
    .eq('concept_id', conceptId)
    .order('tool_category', { ascending: true })
    .order('id', { ascending: true })

  if (!options.includeDrafts) {
    resourceQuery = resourceQuery.eq('review_status', 'approved')
  }

  const [objRes, resRes, prereqRes, depRes, courseConceptsRes] = await Promise.all([
    db
      .from('learning_objectives')
      .select('id, concept_id, statement, bloom_level')
      .eq('concept_id', conceptId),
    resourceQuery,
    db
      .from('concept_prerequisites')
      .select('concept_id, prerequisite_concept_id, weight, rationale, edge_version')
      .eq('concept_id', conceptId),
    db
      .from('concept_prerequisites')
      .select('concept_id, weight')
      .eq('prerequisite_concept_id', conceptId),
    db
      .from('concepts')
      .select('id, title, chapter_id')
      .eq('course_id', row.course_id),
  ])

  if (objRes.error) throw objRes.error
  if (resRes.error) throw resRes.error
  if (prereqRes.error) throw prereqRes.error
  if (depRes.error) throw depRes.error
  if (courseConceptsRes.error) throw courseConceptsRes.error

  const meta = new Map<string, { title: string; chapterId: string | null }>(
    (courseConceptsRes.data ?? []).map((c: any) => [
      c.id,
      { title: c.title, chapterId: c.chapter_id ?? null },
    ])
  )

  return {
    concept: {
      id: row.id,
      courseId: row.course_id,
      chapterId: row.chapter_id ?? null,
      title: row.title,
      description: row.description ?? null,
      conceptIsCode: Boolean(row.concept_is_code),
      conceptIsAbstract: Boolean(row.concept_is_abstract),
      decayLambda: Number(row.decay_lambda),
      masteryTarget: Number(row.mastery_target),
    },
    objectives: (objRes.data ?? []).map((o: any) => ({
      id: o.id,
      conceptId: o.concept_id,
      statement: o.statement,
      bloomLevel: o.bloom_level ?? null,
    })),
    resources: (resRes.data ?? []).map((r: any) => {
      const payload = (r.content_payload ?? {}) as Record<string, unknown>
      return {
        id: r.id,
        conceptId: r.concept_id,
        objectiveId: r.objective_id ?? null,
        toolCategory: r.tool_category,
        mode: r.mode ?? null,
        title: r.title,
        description: r.description ?? null,
        difficulty: r.difficulty,
        provider: r.provider,
        externalRef: r.external_ref ?? null,
        embedUrl:
          r.tool_category === 'video'
            ? normalizeVideoEmbedUrl(r.provider, r.external_ref, payload)
            : null,
        durationSeconds: r.duration_seconds ?? null,
        isPassive: Boolean(r.is_passive),
        reviewStatus: r.review_status,
        contentPayload: payload,
      }
    }),
    directPrerequisites: (prereqRes.data ?? []).map((p: any) => ({
      conceptId: p.concept_id,
      prerequisiteConceptId: p.prerequisite_concept_id,
      weight: Number(p.weight),
      rationale: p.rationale ?? null,
      edgeVersion: Number(p.edge_version),
      title: meta.get(p.prerequisite_concept_id)?.title ?? p.prerequisite_concept_id,
      chapterId: meta.get(p.prerequisite_concept_id)?.chapterId ?? null,
    })),
    dependents: (depRes.data ?? []).map((d: any) => ({
      conceptId: d.concept_id,
      title: meta.get(d.concept_id)?.title ?? d.concept_id,
      chapterId: meta.get(d.concept_id)?.chapterId ?? null,
      weight: Number(d.weight),
    })),
  }
}

export async function loadPkgSnapshot(params: {
  courseId: string
  focusConceptId?: string | null
  confirmedGapIds?: string[]
  includeOpsInfo: boolean
}): Promise<PkgSnapshot | null> {
  const curriculum = await loadCourseCurriculum(params.courseId, {
    includeDrafts: false,
  })
  if (!curriculum.course) return null

  let outboxPendingCount: number | undefined
  if (params.includeOpsInfo) {
    const db = getAuraAdmin()
    const { count } = await db
      .from('graph_outbox')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
    outboxPendingCount = count ?? 0
  }

  return buildPkgSnapshot({
    source: 'postgres',
    courseId: params.courseId,
    focusConceptId: params.focusConceptId,
    confirmedGapIds: params.confirmedGapIds,
    chapters: curriculum.chapters,
    concepts: curriculum.concepts,
    edges: curriculum.prerequisites,
    approvedResourceCounts: new Map(Object.entries(curriculum.approvedResourceCounts)),
    outboxPendingCount,
    neo4jConfigured: params.includeOpsInfo ? Boolean(getNeo4jConfig()) : undefined,
  })
}
