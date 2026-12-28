import type { CodeLanguage, PublicTestCaseResult } from '@/lib/assessment/types'

const JUDGE0_LANGUAGE_IDS: Record<CodeLanguage, number> = {
  c: 50,
  cpp: 54,
  java: 62,
  python: 71,
}

export interface TestCaseRow {
  stdin: string
  expected_out: string
  is_private: boolean
  time_limit_ms: number
  memory_kb: number
}

export interface CodeEvaluationResult {
  executionStatus:
    | 'passed'
    | 'failed'
    | 'compile_error'
    | 'runtime_error'
    | 'time_limit_exceeded'
    | 'error'
  serviceUnavailable: boolean
  publicResults: PublicTestCaseResult[]
  privatePassCount: number
  privateTotal: number
  runtimeMs: number | null
  memoryKb: number | null
  stderrSummary: string | null
}

function getJudge0Config() {
  const baseUrl = process.env.JUDGE0_API_URL?.trim().replace(/\/+$/, '')
  if (!baseUrl) return null
  const apiKey = process.env.JUDGE0_API_KEY?.trim()
  const apiHost = process.env.JUDGE0_API_HOST?.trim()
  return { baseUrl, apiKey, apiHost }
}

function normalizeOut(s: string | null | undefined): string {
  return (s ?? '').replace(/\r\n/g, '\n').trim()
}

export async function executeAgainstJudge0(params: {
  language: CodeLanguage
  sourceCode: string
  testCases: TestCaseRow[]
  timeoutMs?: number
}): Promise<CodeEvaluationResult> {
  const cfg = getJudge0Config()
  const privateTotal = params.testCases.filter((tc) => tc.is_private).length

  if (!cfg) {
    return {
      executionStatus: 'error',
      serviceUnavailable: true,
      publicResults: [],
      privatePassCount: 0,
      privateTotal,
      runtimeMs: null,
      memoryKb: null,
      stderrSummary:
        'Code execution service is not configured (missing JUDGE0_API_URL). Submission saved safely.',
    }
  }

  const languageId = JUDGE0_LANGUAGE_IDS[params.language]
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  if (cfg.apiKey) headers['X-RapidAPI-Key'] = cfg.apiKey
  if (cfg.apiHost) headers['X-RapidAPI-Host'] = cfg.apiHost

  const publicResults: PublicTestCaseResult[] = []
  let privatePassCount = 0
  let maxRuntimeMs: number | null = null
  let maxMemoryKb: number | null = null
  let failureStatus: CodeEvaluationResult['executionStatus'] | null = null
  let stderrSummary: string | null = null
  let publicIdx = 0

  for (const tc of params.testCases) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 12000)

    try {
      const res = await fetch(`${cfg.baseUrl}/submissions?base64_encoded=false&wait=true`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          source_code: params.sourceCode,
          language_id: languageId,
          stdin: tc.stdin,
          cpu_time_limit: Math.min(Math.max(tc.time_limit_ms / 1000, 0.5), 10),
          memory_limit: Math.min(Math.max(tc.memory_kb, 32768), 524288),
        }),
        signal: controller.signal,
      })

      if (!res.ok) {
        return {
          executionStatus: 'error',
          serviceUnavailable: res.status >= 500 || res.status === 429,
          publicResults,
          privatePassCount,
          privateTotal,
          runtimeMs: maxRuntimeMs,
          memoryKb: maxMemoryKb,
          stderrSummary: `Judge0 HTTP ${res.status}. Submission saved safely.`,
        }
      }

      const data = (await res.json()) as {
        status?: { id?: number; description?: string }
        stdout?: string | null
        stderr?: string | null
        compile_output?: string | null
        time?: string | null
        memory?: number | null
      }

      const statusId = data.status?.id ?? 0
      const actualOut = normalizeOut(data.stdout)
      const expectedOut = normalizeOut(tc.expected_out)
      const passed = statusId === 3 && actualOut === expectedOut

      const rt = data.time ? Math.round(Number(data.time) * 1000) : null
      if (rt !== null && Number.isFinite(rt)) {
        maxRuntimeMs = maxRuntimeMs === null ? rt : Math.max(maxRuntimeMs, rt)
      }
      if (typeof data.memory === 'number') {
        maxMemoryKb = maxMemoryKb === null ? data.memory : Math.max(maxMemoryKb, data.memory)
      }

      if (statusId === 6) {
        failureStatus = 'compile_error'
        stderrSummary = (data.compile_output ?? 'Compilation error').slice(0, 600)
      } else if (statusId === 5) {
        failureStatus = failureStatus ?? 'time_limit_exceeded'
      } else if (statusId >= 7 && statusId <= 12) {
        failureStatus = failureStatus ?? 'runtime_error'
        stderrSummary = stderrSummary ?? (data.stderr ?? 'Runtime error').slice(0, 600)
      } else if (!passed && !failureStatus) {
        failureStatus = 'failed'
      }

      if (tc.is_private) {
        if (passed) privatePassCount += 1
      } else {
        publicResults.push({
          index: publicIdx++,
          passed,
          status: data.status?.description ?? (passed ? 'Accepted' : 'Wrong Answer'),
          actualOut,
          expectedOut,
          runtimeMs: rt,
        })
      }
    } catch (err) {
      return {
        executionStatus: 'error',
        serviceUnavailable: true,
        publicResults,
        privatePassCount,
        privateTotal,
        runtimeMs: maxRuntimeMs,
        memoryKb: maxMemoryKb,
        stderrSummary:
          err instanceof Error
            ? `Execution runner unavailable: ${err.message}. Submission saved.`
            : 'Execution runner unavailable. Submission saved.',
      }
    } finally {
      clearTimeout(timer)
    }
  }

  const allPublicPass = publicResults.every((r) => r.passed)
  const allPrivatePass = privatePassCount === privateTotal
  const executionStatus =
    allPublicPass && allPrivatePass ? 'passed' : (failureStatus ?? 'failed')

  return {
    executionStatus,
    serviceUnavailable: false,
    publicResults,
    privatePassCount,
    privateTotal,
    runtimeMs: maxRuntimeMs,
    memoryKb: maxMemoryKb,
    stderrSummary,
  }
}
