import { getAuraAdmin } from '@/lib/supabase/aura-admin'
import { AuraEngineError } from '@/lib/mastery/estimator'
import type { DiagnosticEvaluateResponse } from '@/lib/diagnostics/types'

/**
 * Evaluates a learner's difficulty strictly via the FastAPI Diagnostic Engine
 * (`services/aura-engine`). No fallback: fails loudly with HTTP 503 if unavailable.
 */
export async function runDiagnosticEvaluation(params: {
  userId: string
  targetConceptId: string
  playlistId?: string | null
}): Promise<DiagnosticEvaluateResponse> {
  const baseUrl = process.env.AURA_ENGINE_URL?.trim().replace(/\/+$/, '')
  if (!baseUrl) {
    throw new AuraEngineError(
      'FastAPI engine is not configured (missing AURA_ENGINE_URL).',
      503
    )
  }

  const db = getAuraAdmin()

  // Load candidate direct prerequisites from authoritative PG graph
  const { data: prereqEdges, error: eErr } = await db
    .from('concept_prerequisites')
    .select('prerequisite_concept_id, weight')
    .eq('concept_id', params.targetConceptId)
  if (eErr) throw eErr

  const prereqIds = (prereqEdges ?? []).map((e: any) => e.prerequisite_concept_id as string)
  const allConceptIds = Array.from(new Set([params.targetConceptId, ...prereqIds]))

  const [conceptsRes, masteryRes, qcmRes] = await Promise.all([
    db.from('concepts').select('id, title').in('id', allConceptIds),
    db
      .from('learner_concept_mastery')
      .select('concept_id, mastery_prob, evidence_count, last_evidence_at')
      .eq('user_id', params.userId)
      .in('concept_id', allConceptIds),
    db
      .from('question_concept_map')
      .select('question_id, concept_id, is_prereq_probe')
      .in('concept_id', allConceptIds),
  ])

  if (conceptsRes.error) throw conceptsRes.error
  if (masteryRes.error) throw masteryRes.error
  if (qcmRes.error) throw qcmRes.error

  const conceptTitleMap = new Map<string, string>(
    (conceptsRes.data ?? []).map((c: any) => [c.id, c.title])
  )
  const masteryMap = new Map<string, any>(
    (masteryRes.data ?? []).map((m: any) => [m.concept_id, m])
  )

  const questionIds = Array.from(
    new Set((qcmRes.data ?? []).map((q: any) => q.question_id as string))
  )

  let responses: any[] = []
  let difficultyTypeMap = new Map<string, string>()

  if (questionIds.length > 0) {
    const [respRes, qbRes] = await Promise.all([
      db
        .from('question_responses')
        .select('question_id, concept_id, status, is_correct, created_at')
        .eq('user_id', params.userId)
        .in('question_id', questionIds)
        .order('created_at', { ascending: false }),
      db
        .from('question_bank')
        .select('id, difficulty_type')
        .in('id', questionIds),
    ])
    if (respRes.error) throw respRes.error
    if (qbRes.error) throw qbRes.error
    responses = respRes.data ?? []
    difficultyTypeMap = new Map<string, string>(
      (qbRes.data ?? []).map((q: any) => [q.id, q.difficulty_type])
    )
  }

  const probesByConcept = new Map<string, Array<Record<string, unknown>>>()
  const qcmByQuestion = new Map<string, Array<{ conceptId: string; isPrereqProbe: boolean }>>()
  for (const row of qcmRes.data ?? []) {
    const list = qcmByQuestion.get(row.question_id) ?? []
    list.push({
      conceptId: row.concept_id,
      isPrereqProbe: Boolean(row.is_prereq_probe),
    })
    qcmByQuestion.set(row.question_id, list)
  }

  for (const r of responses) {
    const mappings = qcmByQuestion.get(r.question_id) ?? []
    const diffType = difficultyTypeMap.get(r.question_id) ?? 'unknown'
    for (const m of mappings) {
      if (m.conceptId === params.targetConceptId && m.isPrereqProbe) {
        // Prerequisite probe belongs to the prerequisite concept, not target itself
        continue
      }
      const list = probesByConcept.get(m.conceptId) ?? []
      list.push({
        question_id: r.question_id,
        concept_id: m.conceptId,
        status: r.status,
        is_correct: r.is_correct,
        // Safeguard 1: group near-identical probes sharing concept + difficulty_type
        independence_group: `${m.conceptId}:${diffType}`,
        answered_at: r.created_at,
      })
      probesByConcept.set(m.conceptId, list)
    }
  }

  const targetMastery = masteryMap.get(params.targetConceptId)
  const payload = {
    user_id: params.userId,
    target_concept_id: params.targetConceptId,
    target_mastery_prob: targetMastery ? Number(targetMastery.mastery_prob) : null,
    target_evidence_count: targetMastery ? Number(targetMastery.evidence_count) : 0,
    target_last_evidence_at: targetMastery?.last_evidence_at ?? null,
    target_probes: probesByConcept.get(params.targetConceptId) ?? [],
    prerequisites: (prereqEdges ?? []).map((e: any) => {
      const pid = e.prerequisite_concept_id as string
      const pm = masteryMap.get(pid)
      return {
        concept_id: pid,
        title: conceptTitleMap.get(pid) ?? pid,
        mastery_prob: pm ? Number(pm.mastery_prob) : null,
        evidence_count: pm ? Number(pm.evidence_count) : 0,
        last_evidence_at: pm?.last_evidence_at ?? null,
        weight: Number(e.weight ?? 1),
        probes: probesByConcept.get(pid) ?? [],
      }
    }),
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const secret = process.env.AURA_ENGINE_SECRET?.trim()
  if (secret) headers.Authorization = `Bearer ${secret}`

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)

  let result: DiagnosticEvaluateResponse
  try {
    const res = await fetch(`${baseUrl}/internal/v1/diagnostics/evaluate`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    })

    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new AuraEngineError(
        `FastAPI diagnostic error (${res.status}): ${detail.slice(0, 200) || 'unavailable'}`,
        res.status === 401 || res.status === 403 ? 502 : 503
      )
    }

    result = (await res.json()) as DiagnosticEvaluateResponse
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

  // Persist diagnostic transition only when linked to an owned playlist instance
  if (params.playlistId) {
    const { data: playlist } = await db
      .from('playlist_instances')
      .select('id, user_id')
      .eq('id', params.playlistId)
      .maybeSingle()

    if (playlist && playlist.user_id === params.userId) {
      await db.from('playlist_transitions').insert({
        playlist_id: playlist.id,
        diagnosis_result: result.outcome,
        reason: result.reason,
        mastery_snapshot: result.target_mastery_prob,
      })
    }
  }

  return result
}
