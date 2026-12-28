import { NextResponse } from 'next/server'
import { isSameOriginRequest, requireAuth } from '@/lib/auth/guards'
import { persistAndExecuteCode } from '@/lib/assessment/server'
import type { CodeLanguage } from '@/lib/assessment/types'
import { AuraConfigError } from '@/lib/supabase/aura-admin'

const VALID_LANGUAGES: CodeLanguage[] = ['python', 'java', 'c', 'cpp']

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 })
  }

  const { user, error } = await requireAuth()
  if (error) return error

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload.' }, { status: 400 })
  }

  const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : ''
  const attemptId =
    typeof body.attemptId === 'string' && body.attemptId.trim() ? body.attemptId.trim() : null
  const language = body.language as CodeLanguage
  const sourceCode = typeof body.sourceCode === 'string' ? body.sourceCode : ''
  const idempotencyKey =
    typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 128)
      : null

  if (!questionId || !VALID_LANGUAGES.includes(language) || !sourceCode.trim()) {
    return NextResponse.json(
      { error: 'questionId, valid language (python|java|c|cpp), and non-empty sourceCode are required.' },
      { status: 400 }
    )
  }

  if (sourceCode.length > 50_000) {
    return NextResponse.json({ error: 'sourceCode exceeds 50KB limit.' }, { status: 413 })
  }

  try {
    const result = await persistAndExecuteCode({
      userId: user.id,
      attemptId,
      questionId,
      language,
      sourceCode,
      idempotencyKey,
    })

    if ('errorStatus' in result && result.errorStatus) {
      return NextResponse.json({ error: result.error }, { status: result.errorStatus })
    }

    // Preserve submission ID even when Judge0 is unavailable (HTTP 503).
    const status = result.serviceUnavailable ? 503 : result.duplicate ? 200 : 201
    return NextResponse.json(result, { status })
  } catch (err) {
    if (err instanceof AuraConfigError) {
      return NextResponse.json({ error: err.message }, { status: 503 })
    }
    console.error('[api/v1/submissions/code] Failed:', err)
    return NextResponse.json({ error: 'Failed to persist code submission.' }, { status: 500 })
  }
}
