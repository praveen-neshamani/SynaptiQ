import { randomUUID } from 'node:crypto'
import { getAuraAdmin } from '@/lib/supabase/aura-admin'
import { loadActiveAiteConfig } from '@/lib/aite/config'
import { AuraEngineError } from '@/lib/mastery/estimator'
import {
  TOOL_ACTIVITY_EVENTS,
  TOOL_CATEGORIES,
  type CodeDebugMode,
  type FeynmanEvaluationResponse,
  type GeneratedAssessmentResponse,
  type GroundingChunk,
  type RuntimeSignals,
  type ToolActivityEvent,
  type ToolCatalogResponse,
  type ToolCategory,
  type ToolEligibilityResponse,
  type ToolContract,
} from '@/lib/tools/types'

interface EngineConnection {
  baseUrl: string
  headers: Record<string, string>
}

function getEngineConnection(): EngineConnection {
  const baseUrl = process.env.AURA_ENGINE_URL?.trim().replace(/\/+$/, '')
  if (!baseUrl) {
    throw new AuraEngineError(
      'FastAPI engine is not configured (missing AURA_ENGINE_URL).',
      503
    )
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const secret = process.env.AURA_ENGINE_SECRET?.trim()
  if (secret) headers.Authorization = `Bearer ${secret}`
  return { baseUrl, headers }
}

async function engineJson<T>(
  path: string,
  init: RequestInit,
  timeoutMs = 12000
): Promise<T> {
  const { baseUrl, headers } = getEngineConnection()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers ?? {}) },
      signal: controller.signal,
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new AuraEngineError(
        `FastAPI tool service error (${res.status}): ${detail.slice(0, 200) || 'unavailable'}`,
        res.status === 401 || res.status === 403
          ? 502
          : res.status === 503 || res.status === 422 || res.status === 429
            ? res.status
            : 502
      )
    }
    return (await res.json()) as T
  } catch (err) {
    if (err instanceof AuraEngineError) throw err
    throw new AuraEngineError(
      err instanceof Error
        ? `FastAPI engine unreachable: ${err.message}`
        : 'FastAPI engine unreachable.',
      503
    )
  } finally {
    clearTimeout(timer)
  }
}

export async function getToolCatalog(): Promise<ToolCatalogResponse> {
  return engineJson<ToolCatalogResponse>('/internal/v1/tools/catalog', { method: 'GET' }, 8000)
}

export interface ApprovedResourceRow {
  id: string
  concept_id: string
  tool_category: string
  mode: string | null
  title: string
  description: string | null
  external_ref: string | null
  content_payload: Record<string, unknown> | null
}

export async function loadApprovedResources(conceptId: string): Promise<ApprovedResourceRow[]> {
  const db = getAuraAdmin()
  const { data, error } = await db
    .from('learning_resources')
    .select('id, concept_id, tool_category, mode, title, description, external_ref, content_payload')
    .eq('concept_id', conceptId)
    .eq('review_status', 'approved')
    .order('id', { ascending: true })
  if (error) throw error
  return (data ?? []) as ApprovedResourceRow[]
}

function payloadOf(resource: ApprovedResourceRow): Record<string, unknown> {
  const payload = resource.content_payload
  return payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
}

function nonEmptyString(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

function hasVisualModel(resource: ApprovedResourceRow): boolean {
  const p = payloadOf(resource)
  const model = p.model ?? p.visual_model
  if (model && typeof model === 'object' && !Array.isArray(model)) {
    return nonEmptyString((model as Record<string, unknown>).type)
  }
  return false
}

function hasFlashcards(resource: ApprovedResourceRow): boolean {
  const cards = payloadOf(resource).cards
  return Array.isArray(cards) && cards.length > 0
}

function hasQuestContent(resource: ApprovedResourceRow): boolean {
  const p = payloadOf(resource)
  const quest = p.quest ?? p.quests
  if (Array.isArray(quest)) return quest.length > 0
  if (quest && typeof quest === 'object') {
    const q = quest as Record<string, unknown>
    return (
      (Array.isArray(q.steps) && q.steps.length > 0) ||
      (Array.isArray(q.quests) && q.quests.length > 0) ||
      nonEmptyString(q.title)
    )
  }
  return false
}

function hasWorkedTrace(resource: ApprovedResourceRow): boolean {
  const p = payloadOf(resource)
  const steps = p.steps ?? p.trace
  return Array.isArray(steps) && steps.length > 0
}

function hasCodeArtifact(resource: ApprovedResourceRow): boolean {
  const p = payloadOf(resource)
  return ['source_code', 'sourceCode', 'code', 'artifact', 'solution_code', 'starter_code'].some(
    (key) => nonEmptyString(p[key])
  )
}

function hasDebugArtifact(resource: ApprovedResourceRow): boolean {
  const p = payloadOf(resource)
  if (
    [
      'source_code',
      'sourceCode',
      'code',
      'buggy_code',
      'buggyCode',
      'template',
      'snippet',
      'starter_code',
      'incomplete_code',
    ].some((key) => nonEmptyString(p[key]))
  ) {
    return true
  }
  return (
    (typeof p.spot_errors === 'object' && p.spot_errors !== null) ||
    (typeof p.fill_missing_code === 'object' && p.fill_missing_code !== null)
  )
}

function hasAudioAsset(resource: ApprovedResourceRow): boolean {
  const p = payloadOf(resource)
  return (
    nonEmptyString(resource.external_ref) ||
    ['audio_url', 'audioUrl', 'audio_ref', 'audioRef'].some((key) => nonEmptyString(p[key]))
  )
}

function hasReadingContent(resource: ApprovedResourceRow): boolean {
  const p = payloadOf(resource)
  return ['reading', 'content', 'text', 'passage'].some((key) => nonEmptyString(p[key]))
}

function hasCheckQuestions(resource: ApprovedResourceRow): boolean {
  const questions = payloadOf(resource).questions
  return Array.isArray(questions) && questions.length >= 4 && questions.length <= 5
}

export function deriveToolResourceFlags(resources: ApprovedResourceRow[]) {
  const textReady = resources.some(
    (r) =>
      r.tool_category === 'text_learning' &&
      hasReadingContent(r) &&
      hasCheckQuestions(r)
  )
  return {
    has_visual_model: resources.some(
      (r) => r.tool_category === 'simulator' && hasVisualModel(r)
    ),
    has_flashcards: resources.some(
      (r) => r.tool_category === 'flashcards' && hasFlashcards(r)
    ),
    has_quest_content: resources.some(
      (r) => r.tool_category === 'game' && hasQuestContent(r)
    ),
    has_worked_trace: resources.some(
      (r) => r.tool_category === 'solved_example' && hasWorkedTrace(r)
    ),
    has_code_artifact: resources.some(
      (r) => r.tool_category === 'tracer' && hasCodeArtifact(r)
    ),
    has_debug_code_artifact: resources.some(
      (r) => r.tool_category === 'code_debug_complete' && hasDebugArtifact(r)
    ),
    has_audio_asset: resources.some(
      (r) => r.tool_category === 'podcast' && hasAudioAsset(r)
    ),
    has_text_asset: textReady,
    has_text_questions: textReady,
  }
}

export function isResourceUsableForTool(
  resource: ApprovedResourceRow,
  category: string
): boolean {
  switch (category) {
    case 'simulator':
      return hasVisualModel(resource)
    case 'flashcards':
      return hasFlashcards(resource)
    case 'game':
      return hasQuestContent(resource)
    case 'tracer':
      return hasCodeArtifact(resource)
    case 'solved_example':
      return hasWorkedTrace(resource)
    case 'code_debug_complete':
      return hasDebugArtifact(resource)
    case 'podcast':
      return hasAudioAsset(resource)
    case 'text_learning':
      return hasReadingContent(resource) && hasCheckQuestions(resource)
    case 'ai_tutor':
    case 'feynman':
      return true
    default:
      return false
  }
}

export function selectApprovedResourceForTool(
  resources: ApprovedResourceRow[],
  category: string,
  mode?: string | null
): string | null {
  const candidates = resources
    .filter(
      (r) =>
        r.tool_category === category && isResourceUsableForTool(r, category)
    )
    .sort((a, b) => a.id.localeCompare(b.id))
  if (candidates.length === 0) return null
  if (mode) {
    const exact = candidates.find((r) => r.mode === mode)
    if (exact) return exact.id
  }
  return candidates[0]?.id ?? null
}

const TOOL_BAND_PRIORITY: Record<string, ToolCategory[]> = {
  below_40: ['text_learning', 'podcast', 'solved_example', 'ai_tutor', 'simulator', 'flashcards', 'game', 'tracer', 'code_debug_complete', 'feynman'],
  band_40_69: ['simulator', 'ai_tutor', 'game', 'solved_example', 'tracer', 'text_learning', 'code_debug_complete', 'flashcards', 'feynman', 'podcast'],
  band_70_84: ['tracer', 'code_debug_complete', 'simulator', 'ai_tutor', 'feynman', 'game', 'flashcards', 'text_learning', 'solved_example', 'podcast'],
  band_85_plus: ['flashcards', 'ai_tutor', 'feynman', 'code_debug_complete', 'tracer', 'simulator', 'text_learning', 'game', 'solved_example', 'podcast'],
}

function masteryBandKey(mastery: number): keyof typeof TOOL_BAND_PRIORITY {
  if (mastery < 0.4) return 'below_40'
  if (mastery < 0.7) return 'band_40_69'
  if (mastery < 0.85) return 'band_70_84'
  return 'band_85_plus'
}

export async function findApprovedResourceOrAssessment(
  conceptId: string,
  activityType: string | null,
  masteryProb = 0.2
): Promise<{ resourceId: string | null; assessmentId: string | null }> {
  if (!activityType) return { resourceId: null, assessmentId: null }
  const db = getAuraAdmin()

  if (
    activityType === 'assessment' ||
    activityType === 'confirmation' ||
    activityType === 'revision'
  ) {
    const preferredPhase =
      activityType === 'confirmation'
        ? 'confirmation'
        : activityType === 'revision'
          ? 'revision'
          : 'diagnostic'
    const phaseOrder =
      preferredPhase === 'confirmation'
        ? ['confirmation', 'practice', 'post', 'diagnostic', 'pre']
        : preferredPhase === 'revision'
          ? ['revision', 'practice', 'post', 'diagnostic', 'pre']
          : ['diagnostic', 'practice', 'post', 'pre']

    const { data: qcm, error: qcmErr } = await db
      .from('question_concept_map')
      .select('question_id')
      .eq('concept_id', conceptId)
      .order('question_id', { ascending: true })
    if (qcmErr) throw qcmErr
    const qIds = (qcm ?? []).map((q: any) => q.question_id as string)
    if (qIds.length > 0) {
      const { data: qRows, error: qErr } = await db
        .from('question_bank')
        .select('id')
        .in('id', qIds)
        .eq('review_status', 'approved')
        .order('id', { ascending: true })
      if (qErr) throw qErr
      const approvedQIds = (qRows ?? []).map((q: any) => q.id as string)
      if (approvedQIds.length > 0) {
        const { data: aq, error: aqErr } = await db
          .from('assessment_questions')
          .select('assessment_id')
          .in('question_id', approvedQIds)
          .order('assessment_id', { ascending: true })
        if (aqErr) throw aqErr
        const aIds = Array.from(new Set((aq ?? []).map((a: any) => a.assessment_id as string)))
        if (aIds.length > 0) {
          const { data: ass, error: assErr } = await db
            .from('assessments')
            .select('id, phase')
            .in('id', aIds)
            .eq('review_status', 'approved')
            .order('id', { ascending: true })
          if (assErr) throw assErr
          const sorted = [...(ass ?? [])].sort((a: any, b: any) => {
            const ai = phaseOrder.indexOf(a.phase ?? '')
            const bi = phaseOrder.indexOf(b.phase ?? '')
            const ar = ai === -1 ? phaseOrder.length : ai
            const br = bi === -1 ? phaseOrder.length : bi
            return ar - br || String(a.id).localeCompare(String(b.id))
          })
          const exact = sorted.find((a: any) => a.phase === preferredPhase)
          const fallback = sorted.find((a: any) => phaseOrder.includes(a.phase ?? ''))
          const picked = exact ?? fallback ?? sorted[0] ?? null
          return { resourceId: null, assessmentId: picked?.id ?? null }
        }
      }
    }
    return { resourceId: null, assessmentId: null }
  }

  const resources = await loadApprovedResources(conceptId)
  if (activityType === 'video') {
    const match = resources
      .filter((r) => r.tool_category === 'video')
      .sort((a, b) => a.id.localeCompare(b.id))[0]
    return { resourceId: match?.id ?? null, assessmentId: null }
  }

  if (activityType === 'intervention') {
    const priority = TOOL_BAND_PRIORITY[masteryBandKey(masteryProb)]
    for (const category of priority) {
      const id = selectApprovedResourceForTool(resources, category)
      if (id) return { resourceId: id, assessmentId: null }
    }
    return { resourceId: null, assessmentId: null }
  }

  if (activityType === 'prerequisite_remediation') {
    const video = resources
      .filter((r) => r.tool_category === 'video')
      .sort((a, b) => a.id.localeCompare(b.id))[0]
    if (video) return { resourceId: video.id, assessmentId: null }
    const priority: ToolCategory[] = [
      'text_learning',
      'solved_example',
      'simulator',
      'podcast',
      'ai_tutor',
      'flashcards',
      'game',
      'tracer',
      'code_debug_complete',
      'feynman',
    ]
    for (const category of priority) {
      const id = selectApprovedResourceForTool(resources, category)
      if (id) return { resourceId: id, assessmentId: null }
    }
    return { resourceId: null, assessmentId: null }
  }

  return { resourceId: null, assessmentId: null }
}

export function parseRuntimeSignals(raw: unknown): RuntimeSignals {
  const r =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined)
  const num = (v: unknown, min: number, max: number): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : undefined
  const mandatoryRetryArm =
    typeof r.mandatoryRetryArm === 'string' &&
    (TOOL_CATEGORIES as readonly string[]).includes(r.mandatoryRetryArm)
      ? (r.mandatoryRetryArm as ToolCategory)
      : null
  return {
    audioCapability: bool(r.audioCapability),
    micCapability: bool(r.micCapability),
    activeCoding: bool(r.activeCoding),
    highFrustration: bool(r.highFrustration),
    strictExamMode: bool(r.strictExamMode),
    readingFatigue: bool(r.readingFatigue),
    repeatedBounce: bool(r.repeatedBounce),
    lowConfidenceDip: bool(r.lowConfidenceDip),
    bandwidthOk: bool(r.bandwidthOk),
    calibrationGap: num(r.calibrationGap, -1, 1),
    errorStreak:
      typeof r.errorStreak === 'number' && Number.isFinite(r.errorStreak) && r.errorStreak >= 0
        ? Math.floor(r.errorStreak)
        : undefined,
    hintRatio: num(r.hintRatio, 0, 1),
    normResponseTime: num(r.normResponseTime, 0, 1),
    mandatoryRetryArm,
  }
}

export interface ToolRuntimeContext {
  concept: {
    id: string
    courseId: string
    title: string
    description: string
    conceptIsCode: boolean
    conceptIsAbstract: boolean
  }
  masteryProb: number
  evidenceCount: number
  recentArms: ToolCategory[]
  resources: ApprovedResourceRow[]
  context: Record<string, unknown>
}

export async function loadToolRuntimeContext(params: {
  userId: string
  conceptId: string
  runtimeSignals?: RuntimeSignals
}): Promise<ToolRuntimeContext> {
  const db = getAuraAdmin()
  const [conceptRes, masteryRes, recentRes, resources] = await Promise.all([
    db
      .from('concepts')
      .select('id, course_id, title, description, concept_is_code, concept_is_abstract')
      .eq('id', params.conceptId)
      .maybeSingle(),
    db
      .from('learner_concept_mastery')
      .select('mastery_prob, evidence_count, status')
      .eq('user_id', params.userId)
      .eq('concept_id', params.conceptId)
      .maybeSingle(),
    db
      .from('aite_decisions')
      .select('chosen_arm')
      .eq('user_id', params.userId)
      .eq('concept_id', params.conceptId)
      .order('created_at', { ascending: false })
      .limit(8),
    loadApprovedResources(params.conceptId),
  ])
  if (conceptRes.error) throw conceptRes.error
  if (masteryRes.error) throw masteryRes.error
  if (recentRes.error) throw recentRes.error
  if (!conceptRes.data) {
    throw new AuraEngineError(`Concept not found: ${params.conceptId}`, 404)
  }

  const concept = conceptRes.data
  const masteryProb = masteryRes.data ? Number(masteryRes.data.mastery_prob) : 0.2
  const evidenceCount = masteryRes.data ? Number(masteryRes.data.evidence_count) : 0
  const masteryStatus = masteryRes.data?.status ?? 'unseen'
  const recentArms = (recentRes.data ?? []).map((r: any) => r.chosen_arm as ToolCategory)
  const flags = deriveToolResourceFlags(resources)
  const sig = params.runtimeSignals ?? {}
  const aiConfigured = Boolean(process.env.OPENROUTER_API_KEY?.trim())
  const judge0Configured = Boolean(process.env.JUDGE0_API_URL?.trim())
  const hasSeenConcept =
    evidenceCount > 0 || recentArms.length > 0 || masteryStatus !== 'unseen'

  const context = {
    mastery: masteryProb,
    calibration_gap: sig.calibrationGap ?? 0,
    error_streak: sig.errorStreak ?? 0,
    hint_ratio: sig.hintRatio ?? 0,
    norm_response_time: sig.normResponseTime ?? 0.5,
    concept_is_code: Boolean(concept.concept_is_code),
    concept_is_abstract: Boolean(concept.concept_is_abstract),
    session_turns: recentArms.length + 1,
    audio_capability: sig.audioCapability ?? true,
    mic_capability: sig.micCapability ?? false,
    has_seen_concept: hasSeenConcept,
    has_visual_model: flags.has_visual_model,
    has_flashcards: flags.has_flashcards,
    has_quest_content: flags.has_quest_content,
    has_worked_trace: flags.has_worked_trace,
    has_code_artifact: flags.has_code_artifact,
    has_debug_code_artifact: flags.has_debug_code_artifact,
    has_safe_execution: judge0Configured,
    has_audio_asset: flags.has_audio_asset,
    has_text_asset: flags.has_text_asset,
    has_text_questions: flags.has_text_questions,
    ai_tutor_available: aiConfigured,
    nlp_ready: aiConfigured,
    bandwidth_ok: sig.bandwidthOk ?? true,
    active_coding: Boolean(sig.activeCoding),
    high_frustration: Boolean(sig.highFrustration),
    strict_exam_mode: Boolean(sig.strictExamMode),
    reading_fatigue: Boolean(sig.readingFatigue),
    repeated_bounce: Boolean(sig.repeatedBounce),
    low_confidence_dip: Boolean(sig.lowConfidenceDip),
    mandatory_retry_arm: sig.mandatoryRetryArm ?? null,
    recent_arms: recentArms,
  }

  return {
    concept: {
      id: concept.id,
      courseId: concept.course_id,
      title: concept.title,
      description: concept.description ?? '',
      conceptIsCode: Boolean(concept.concept_is_code),
      conceptIsAbstract: Boolean(concept.concept_is_abstract),
    },
    masteryProb,
    evidenceCount,
    recentArms,
    resources,
    context,
  }
}

export async function callToolEligibility(params: {
  userId: string
  conceptId: string
  runtimeSignals?: RuntimeSignals
  tools?: ToolCategory[]
}): Promise<{ eligibility: ToolEligibilityResponse; runtime: ToolRuntimeContext }> {
  const [config, runtime] = await Promise.all([
    loadActiveAiteConfig(),
    loadToolRuntimeContext({
      userId: params.userId,
      conceptId: params.conceptId,
      runtimeSignals: params.runtimeSignals,
    }),
  ])
  const eligibility = await engineJson<ToolEligibilityResponse>(
    '/internal/v1/tools/eligibility',
    {
      method: 'POST',
      body: JSON.stringify({
        concept_id: params.conceptId,
        config,
        context: runtime.context,
        tools: params.tools ?? [],
      }),
    },
    8000
  )
  return { eligibility, runtime }
}

/**
 * Verifies deterministic hard eligibility before executing a tool.
 * Cooldown/selection state is intentionally not enforced here: the tool was
 * already selected, but safety/resource vetoes must never be bypassed.
 */
export async function assertToolHardEligible(params: {
  userId: string
  conceptId: string
  tool: ToolCategory
  runtimeSignals?: RuntimeSignals
}): Promise<void> {
  const { eligibility } = await callToolEligibility({
    userId: params.userId,
    conceptId: params.conceptId,
    runtimeSignals: params.runtimeSignals,
    tools: [params.tool],
  })
  const entry = eligibility.entries.find((e) => e.category === params.tool)
  if (!entry?.is_eligible) {
    throw new AuraEngineError(
      `Tool ${params.tool} is not eligible: ${entry?.veto_reason ?? 'vetoed'}`,
      409
    )
  }
}

function clip(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, max - 3)}...`
}

export interface ConceptGrounding {
  concept: {
    id: string
    courseId: string
    title: string
    description: string
    conceptIsCode: boolean
  }
  objectives: string[]
  chunks: GroundingChunk[]
}

function resourceGroundingText(resource: ApprovedResourceRow): string {
  const p = payloadOf(resource)
  const parts: string[] = []
  if (resource.description?.trim()) parts.push(resource.description.trim())
  const reading = p.reading ?? p.content ?? p.text ?? p.passage
  if (typeof reading === 'string' && reading.trim()) parts.push(reading.trim())
  const steps = p.steps
  if (Array.isArray(steps) && steps.length > 0) {
    parts.push(
      steps
        .map((s, i) => `${i + 1}. ${typeof s === 'string' ? s : JSON.stringify(s)}`)
        .join('\n')
    )
  }
  if (parts.length === 0) {
    const cardCount = Array.isArray(p.cards) ? p.cards.length : 0
    if (cardCount > 0) parts.push(`${cardCount} approved flashcards for ${resource.title}.`)
  }
  return parts.join('\n')
}

export async function matchLearningResourcesByEmbedding(params: {
  queryEmbedding: number[]
  conceptId?: string | null
  toolCategory?: string | null
  matchThreshold?: number
  matchCount?: number
}): Promise<ApprovedResourceRow[]> {
  if (params.queryEmbedding.length !== 1536) {
    throw new AuraEngineError('Query embedding must have 1536 dimensions.', 422)
  }
  const db = getAuraAdmin()
  const { data, error } = await db.rpc('match_learning_resources', {
    p_query_embedding: `[${params.queryEmbedding.join(',')}]`,
    p_concept_id: params.conceptId ?? null,
    p_tool_category: params.toolCategory ?? null,
    p_match_threshold: params.matchThreshold ?? 0.5,
    p_match_count: params.matchCount ?? 8,
  })
  if (error) throw error
  return ((data ?? []) as any[]).map((r) => ({
    id: r.id,
    concept_id: r.concept_id,
    tool_category: r.tool_category,
    mode: r.mode ?? null,
    title: r.title,
    description: r.description ?? null,
    external_ref: null,
    content_payload: (r.content_payload ?? {}) as Record<string, unknown>,
  }))
}

export async function loadGroundingContext(conceptId: string): Promise<ConceptGrounding> {
  const db = getAuraAdmin()
  const [conceptRes, objRes, resources] = await Promise.all([
    db
      .from('concepts')
      .select('id, course_id, title, description, concept_is_code')
      .eq('id', conceptId)
      .maybeSingle(),
    db
      .from('learning_objectives')
      .select('statement')
      .eq('concept_id', conceptId)
      .order('id', { ascending: true })
      .limit(10),
    loadApprovedResources(conceptId),
  ])
  if (conceptRes.error) throw conceptRes.error
  if (objRes.error) throw objRes.error
  if (!conceptRes.data) {
    throw new AuraEngineError(`Concept not found: ${conceptId}`, 404)
  }
  const row = conceptRes.data
  const objectives = (objRes.data ?? []).map((o: any) => String(o.statement))
  const chunks: GroundingChunk[] = []
  if (row.description?.trim()) {
    chunks.push({
      source_type: 'concept',
      title: clip(row.title, 200),
      content: clip(row.description.trim(), 6000),
    })
  }
  for (const statement of objectives) {
    if (chunks.length >= 12) break
    chunks.push({
      source_type: 'objective',
      title: clip(`Objective: ${row.title}`, 200),
      content: clip(statement, 6000),
    })
  }
  for (const resource of resources) {
    if (chunks.length >= 12) break
    const text = resourceGroundingText(resource).trim()
    if (!text) continue
    chunks.push({
      source_type: 'resource',
      title: clip(resource.title, 200),
      content: clip(text, 6000),
      resource_id: resource.id,
      tool_category: resource.tool_category,
    })
  }
  return {
    concept: {
      id: row.id,
      courseId: row.course_id,
      title: row.title,
      description: row.description ?? '',
      conceptIsCode: Boolean(row.concept_is_code),
    },
    objectives,
    chunks,
  }
}

export async function logToolActivity(params: {
  userId: string
  conceptId?: string | null
  resourceId?: string | null
  eventType: ToolActivityEvent
  durationMs?: number | null
  payload?: Record<string, unknown>
}): Promise<{ id: number; createdAt: string }> {
  if (!(TOOL_ACTIVITY_EVENTS as readonly string[]).includes(params.eventType)) {
    throw new AuraEngineError('Unsupported tool activity event type.', 422)
  }
  const db = getAuraAdmin()
  let courseId: string | null = null
  if (params.conceptId) {
    const { data: concept, error: cErr } = await db
      .from('concepts')
      .select('id, course_id')
      .eq('id', params.conceptId)
      .maybeSingle()
    if (cErr) throw cErr
    if (!concept) throw new AuraEngineError('Concept not found.', 404)
    courseId = concept.course_id
  }
  if (params.resourceId) {
    const { data: resource, error: rErr } = await db
      .from('learning_resources')
      .select('id, concept_id')
      .eq('id', params.resourceId)
      .eq('review_status', 'approved')
      .maybeSingle()
    if (rErr) throw rErr
    if (!resource || (params.conceptId && resource.concept_id !== params.conceptId)) {
      throw new AuraEngineError('Approved resource does not belong to this concept.', 422)
    }
    if (!courseId) {
      const { data: concept } = await db
        .from('concepts')
        .select('course_id')
        .eq('id', resource.concept_id)
        .maybeSingle()
      courseId = concept?.course_id ?? null
    }
  }
  const payload = params.payload ?? {}
  const serialized = JSON.stringify(payload)
  if (serialized.length > 8000) {
    throw new AuraEngineError('Tool activity payload is too large.', 422)
  }
  const durationMs =
    typeof params.durationMs === 'number' && Number.isFinite(params.durationMs) && params.durationMs >= 0
      ? Math.floor(params.durationMs)
      : null
  const { data, error } = await db
    .from('learning_activity_logs')
    .insert({
      user_id: params.userId, // always session-derived by caller
      course_id: courseId,
      concept_id: params.conceptId ?? null,
      resource_id: params.resourceId ?? null,
      event_type: params.eventType,
      duration_ms: durationMs,
      payload: { ...payload, tool_evidence_never_mastery: true },
    })
    .select('id, created_at')
    .single()
  if (error) throw error
  return { id: data.id, createdAt: data.created_at }
}

export async function requestTutorReply(body: Record<string, unknown>) {
  return engineJson<Record<string, unknown>>(
    '/internal/v1/tutor/chat',
    { method: 'POST', body: JSON.stringify(body) },
    25000
  )
}

export async function openTutorStream(body: Record<string, unknown>): Promise<Response> {
  const { baseUrl, headers } = getEngineConnection()
  let res: Response
  try {
    res = await fetch(`${baseUrl}/internal/v1/tutor/stream`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    })
  } catch (err) {
    throw new AuraEngineError(
      err instanceof Error ? `FastAPI engine unreachable: ${err.message}` : 'FastAPI engine unreachable.',
      503
    )
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new AuraEngineError(
      `FastAPI tutor stream error (${res.status}): ${detail.slice(0, 200) || 'unavailable'}`,
      res.status === 503 ? 503 : 502
    )
  }
  return res
}

export async function requestFeynmanEvaluation(
  body: Record<string, unknown>
): Promise<FeynmanEvaluationResponse> {
  return engineJson<FeynmanEvaluationResponse>(
    '/internal/v1/feynman/evaluate',
    { method: 'POST', body: JSON.stringify(body) },
    25000
  )
}

export async function requestGeneratedAssessment(
  body: Record<string, unknown>
): Promise<GeneratedAssessmentResponse> {
  return engineJson<GeneratedAssessmentResponse>(
    '/internal/v1/assessments/generate',
    { method: 'POST', body: JSON.stringify(body) },
    30000
  )
}

export async function persistGeneratedDraftQuestions(params: {
  conceptId: string
  assessmentId?: string | null
  generation: GeneratedAssessmentResponse
}) {
  const db = getAuraAdmin()
  const { data: concept, error: cErr } = await db
    .from('concepts')
    .select('id, course_id')
    .eq('id', params.conceptId)
    .maybeSingle()
  if (cErr) throw cErr
  if (!concept) throw new AuraEngineError('Concept not found.', 404)

  if (params.assessmentId) {
    const { data: assessment, error: aErr } = await db
      .from('assessments')
      .select('id, course_id')
      .eq('id', params.assessmentId)
      .maybeSingle()
    if (aErr) throw aErr
    if (!assessment || assessment.course_id !== concept.course_id) {
      throw new AuraEngineError('Assessment not found for this course.', 422)
    }
  }

  const drafts = params.generation.questions.map((q) => {
    const id = `aiq-${randomUUID()}`
    return {
      id,
      row: {
        id,
        category: 'objective' as const,
        item_format: 'mcq' as const,
        difficulty: q.difficulty,
        difficulty_type: 'conceptual' as const,
        phase_pool: 'practice' as const,
        prompt: q.prompt,
        options: q.options,
        correct_answer: { index: q.correct_index },
        rubric: {
          source: 'ai_generated_draft',
          model_used: params.generation.model_used,
          fallback_level: params.generation.fallback_level,
          prompt_version: params.generation.prompt_version,
          assessment_id: params.assessmentId ?? null,
        },
        // Server-only answer key; stripped from learner-facing assessment loaders.
        hints: [],
        expected_time_sec: 45,
        explanation: q.explanation,
        ai_generated: true,
        reviewed_by: null,
        review_status: 'draft' as const,
      },
      question: q,
    }
  })

  const { error: insErr } = await db.from('question_bank').insert(drafts.map((d) => d.row))
  if (insErr) throw insErr
  const { error: mapErr } = await db.from('question_concept_map').insert(
    drafts.map((d) => ({
      question_id: d.row.id,
      concept_id: params.conceptId,
      is_primary: true,
      is_prereq_probe: false,
    }))
  )
  if (mapErr) {
    await db.from('question_bank').delete().in('id', drafts.map((d) => d.row.id))
    throw mapErr
  }
  return drafts.map((d) => ({
    id: d.row.id,
    conceptId: params.conceptId,
    prompt: d.row.prompt,
    options: d.row.options,
    explanation: d.row.explanation,
    difficulty: d.row.difficulty,
    reviewStatus: d.row.review_status,
    aiGenerated: true,
    pendingAssessmentId: params.assessmentId ?? null,
  }))
}

export async function listFacultyQuestions(params: {
  isAdmin: boolean
  courseIds: string[]
  status?: string
}) {
  const db = getAuraAdmin()
  const status = ['draft', 'approved', 'archived'].includes(params.status ?? '')
    ? params.status!
    : 'draft'
  const { data: qRows, error: qErr } = await db
    .from('question_bank')
    .select('id, category, item_format, difficulty, prompt, options, correct_answer, explanation, rubric, ai_generated, reviewed_by, review_status, created_at')
    .eq('review_status', status)
    .order('created_at', { ascending: false })
    .limit(100)
  if (qErr) throw qErr
  const ids = (qRows ?? []).map((q: any) => q.id as string)
  if (ids.length === 0) return []
  const { data: maps, error: mErr } = await db
    .from('question_concept_map')
    .select('question_id, concept_id, is_primary')
    .in('question_id', ids)
  if (mErr) throw mErr
  const conceptIds = Array.from(new Set((maps ?? []).map((m: any) => m.concept_id as string)))
  const { data: concepts, error: cErr } = await db
    .from('concepts')
    .select('id, course_id, title')
    .in('id', conceptIds.length > 0 ? conceptIds : ['__none__'])
  if (cErr) throw cErr
  const conceptMap = new Map((concepts ?? []).map((c: any) => [c.id as string, c]))
  const mapByQ = new Map<string, any[]>()
  for (const m of maps ?? []) {
    const list = mapByQ.get(m.question_id) ?? []
    list.push(m)
    mapByQ.set(m.question_id, list)
  }
  const rows = []
  for (const q of qRows ?? []) {
    const qMaps = (mapByQ.get(q.id) ?? []).sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
    const concept = qMaps[0] ? conceptMap.get(qMaps[0].concept_id) : null
    if (!params.isAdmin && (!concept || !params.courseIds.includes(concept.course_id))) {
      continue
    }
    rows.push({
      id: q.id,
      conceptId: concept?.id ?? null,
      conceptTitle: concept?.title ?? null,
      courseId: concept?.course_id ?? null,
      category: q.category,
      itemFormat: q.item_format,
      difficulty: q.difficulty,
      prompt: q.prompt,
      options: q.options,
      correctAnswer: q.correct_answer,
      explanation: q.explanation,
      rubric: q.rubric,
      aiGenerated: Boolean(q.ai_generated),
      reviewedBy: q.reviewed_by,
      reviewStatus: q.review_status,
      createdAt: q.created_at,
    })
    if (rows.length >= 50) break
  }
  return rows
}

export async function reviewFacultyQuestion(params: {
  questionId: string
  decision: 'approve' | 'archive'
  reviewerId: string
  isAdmin: boolean
  courseIds: string[]
  assessmentId?: string | null
}) {
  const db = getAuraAdmin()
  const { data: question, error: qErr } = await db
    .from('question_bank')
    .select('id, review_status, rubric')
    .eq('id', params.questionId)
    .maybeSingle()
  if (qErr) throw qErr
  if (!question) throw new AuraEngineError('Question not found.', 404)

  const { data: maps, error: mErr } = await db
    .from('question_concept_map')
    .select('concept_id, is_primary')
    .eq('question_id', params.questionId)
  if (mErr) throw mErr
  const primary = (maps ?? []).sort((a: any, b: any) => Number(b.is_primary) - Number(a.is_primary))[0]
  if (!primary) {
    if (!params.isAdmin) throw new AuraEngineError('Question has no mapped concept.', 403)
  } else {
    const { data: concept, error: cErr } = await db
      .from('concepts')
      .select('id, course_id')
      .eq('id', primary.concept_id)
      .maybeSingle()
    if (cErr) throw cErr
    if (!concept) throw new AuraEngineError('Mapped concept not found.', 422)
    if (!params.isAdmin && !params.courseIds.includes(concept.course_id)) {
      throw new AuraEngineError('Forbidden: not assigned to this course.', 403)
    }
  }

  if (params.decision === 'approve') {
    const rubric = (question.rubric ?? {}) as Record<string, unknown>
    const rubricAssessmentId =
      typeof rubric.assessment_id === 'string' && rubric.assessment_id.trim()
        ? rubric.assessment_id.trim()
        : null
    const assessmentId = params.assessmentId ?? rubricAssessmentId
    if (assessmentId) {
      if (!primary) throw new AuraEngineError('Cannot attach question without a mapped concept.', 422)
      const [{ data: assessment, error: aErr }, { data: concept }] = await Promise.all([
        db.from('assessments').select('id, course_id, review_status').eq('id', assessmentId).maybeSingle(),
        db.from('concepts').select('course_id').eq('id', primary.concept_id).maybeSingle(),
      ])
      if (aErr) throw aErr
      if (!assessment) throw new AuraEngineError('Assessment not found.', 404)
      if (concept && assessment.course_id !== concept.course_id) {
        throw new AuraEngineError('Assessment belongs to a different course.', 422)
      }
      const { data: existingLink, error: lErr } = await db
        .from('assessment_questions')
        .select('question_id')
        .eq('assessment_id', assessmentId)
        .eq('question_id', params.questionId)
        .maybeSingle()
      if (lErr) throw lErr
      if (!existingLink) {
        const { data: last } = await db
          .from('assessment_questions')
          .select('seq_order')
          .eq('assessment_id', assessmentId)
          .order('seq_order', { ascending: false })
          .limit(1)
          .maybeSingle()
        const nextSeq = (last ? Number(last.seq_order) : 0) + 1
        const { error: linkErr } = await db.from('assessment_questions').insert({
          assessment_id: assessmentId,
          question_id: params.questionId,
          seq_order: nextSeq,
        })
        if (linkErr) throw linkErr
      }
    }
  }

  const { data: updated, error: uErr } = await db
    .from('question_bank')
    .update({
      review_status: params.decision === 'approve' ? 'approved' : 'archived',
      reviewed_by: params.reviewerId,
    })
    .eq('id', params.questionId)
    .select('id, review_status, reviewed_by, updated_at')
    .single()
  if (uErr) throw uErr
  return updated
}

export type { CodeDebugMode, ToolContract }
