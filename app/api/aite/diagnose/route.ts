import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient, isAdminConfigError } from '@/lib/supabase/admin'
import { enforceRateLimit, verifyMutationRequest } from '@/lib/api/security'
import {
  AITE_DIAGNOSIS_POLICY_VERSION,
  AITE_SELECTION_POLICY_VERSION,
  normalizeDiagnosis,
  type AiteDifficultyDiagnosis,
} from '@/lib/aite/diagnosis'
import { loadDiagnosisContext } from '@/lib/aite/diagnosis-server'

function isMissingSchemaError(message: string): boolean {
  return /does not exist|schema cache|42883|PGRST202|could not find the function/i.test(message)
}

function rpcStatus(error: { message: string; code?: string }): number {
  if (isMissingSchemaError(error.message)) return 503
  if (error.code === '42501') return 403
  if (error.code === '22023') return 400
  return 500
}

function emptyPayload(courseId: string, conceptId: string | null, persistenceWarning?: string) {
  return {
    conceptId,
    courseId,
    diagnosis: null as AiteDifficultyDiagnosis | null,
    diagnoses: [] as AiteDifficultyDiagnosis[],
    interventionHistory: [],
    previousIntervention: null,
    ruleSelection: null,
    policyVersion: AITE_DIAGNOSIS_POLICY_VERSION,
    selectionPolicyVersion: AITE_SELECTION_POLICY_VERSION,
    ...(persistenceWarning ? { persistenceWarning } : {}),
  }
}

export async function GET(req: Request) {
  try {
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const limited = enforceRateLimit({
      req,
      scope: 'aite:diagnose',
      userId: user?.id,
      limit: 120,
      windowMs: 60_000,
    })
    if (limited) return limited

    const { searchParams } = new URL(req.url)
    const conceptId = (searchParams.get('conceptId') || '').trim() || null
    const courseId = (searchParams.get('courseId') || 'tree-graph-traversals').trim()

    if ((conceptId && conceptId.length > 120) || courseId.length > 80) {
      return NextResponse.json({ error: 'Invalid conceptId or courseId.' }, { status: 400 })
    }

    if (!user) {
      return NextResponse.json(
        emptyPayload(courseId, conceptId, 'Dev mode: no authenticated user, so diagnosis was not loaded.')
      )
    }

    let admin
    try {
      admin = getAdminClient()
    } catch (err) {
      if (isAdminConfigError(err)) {
        if (process.env.NODE_ENV === 'production') {
          return NextResponse.json({ error: err.message }, { status: 503 })
        }
        return NextResponse.json(emptyPayload(courseId, conceptId, `Dev mode: ${err.message}`))
      }
      throw err
    }

    const context = await loadDiagnosisContext(admin, {
      userId: user.id,
      courseId,
      conceptId,
    })

    return NextResponse.json({
      conceptId,
      courseId,
      diagnosis: context.diagnosis,
      diagnoses: context.diagnoses,
      interventionHistory: context.interventionHistory,
      previousIntervention: context.previousIntervention,
      ruleSelection: context.ruleSelection,
      policyVersion: AITE_DIAGNOSIS_POLICY_VERSION,
      selectionPolicyVersion: AITE_SELECTION_POLICY_VERSION,
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load difficulty diagnosis'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

export async function POST(req: Request) {
  try {
    const guard = verifyMutationRequest(req)
    if (guard) return guard

    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const limited = enforceRateLimit({
      req,
      scope: 'aite:diagnose',
      userId: user?.id,
      limit: 60,
      windowMs: 60_000,
    })
    if (limited) return limited

    const body = (await req.json()) as {
      courseId?: string
      conceptId?: string
    }
    const courseId = (body.courseId || 'tree-graph-traversals').trim()
    const conceptId = (body.conceptId || '').trim()

    if (!conceptId) {
      return NextResponse.json({ error: 'conceptId is required' }, { status: 400 })
    }
    if (conceptId.length > 120 || courseId.length > 80) {
      return NextResponse.json({ error: 'Invalid courseId or conceptId' }, { status: 400 })
    }

    if (!user) {
      return NextResponse.json(
        emptyPayload(courseId, conceptId, 'Dev mode: no authenticated user, so diagnosis was not persisted.')
      )
    }

    let admin
    try {
      admin = getAdminClient()
    } catch (err) {
      if (isAdminConfigError(err)) {
        if (process.env.NODE_ENV === 'production') {
          return NextResponse.json({ error: err.message }, { status: 503 })
        }
        return NextResponse.json(emptyPayload(courseId, conceptId, `Dev mode: ${err.message}`))
      }
      throw err
    }

    // The RPC recomputes the deterministic diagnosis from server-recorded
    // quiz_item_responses + server-owned item metadata. The client supplies
    // only concept identifiers; p_user_id comes from the verified session.
    const { data, error } = await admin.rpc('aite_diagnose_difficulty', {
      p_user_id: user.id,
      p_course_id: courseId,
      p_concept_id: conceptId,
    })

    if (error) {
      const status = rpcStatus(error)
      return NextResponse.json(
        {
          error:
            status === 503
              ? 'Diagnosis was NOT saved. Apply lib/db/schema.sql in Supabase SQL Editor and retry.'
              : error.message || 'Could not recompute difficulty diagnosis.',
          detail: error.message,
        },
        { status }
      )
    }

    const diagnosis = normalizeDiagnosis(data)
    const context = await loadDiagnosisContext(admin, {
      userId: user.id,
      courseId,
      conceptId,
    })

    return NextResponse.json({
      conceptId,
      courseId,
      diagnosis: diagnosis ?? context.diagnosis,
      diagnoses: context.diagnoses,
      interventionHistory: context.interventionHistory,
      previousIntervention: context.previousIntervention,
      ruleSelection: context.ruleSelection,
      policyVersion: AITE_DIAGNOSIS_POLICY_VERSION,
      selectionPolicyVersion: AITE_SELECTION_POLICY_VERSION,
    })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to recompute difficulty diagnosis'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
