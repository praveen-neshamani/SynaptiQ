/**
 * Phase 14 Automated Security, RBAC, Grading, Privacy & Outage Test Suite.
 * Zero extra npm dependencies; uses native Node + TypeScript transpiler (matching Phase 10).
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import Module from 'node:module'
import { createRequire } from 'node:module'
import ts from 'typescript'

const ROOT = process.cwd()
const OUT_DIR = path.join(ROOT, '.tmp-phase14-tests')

function compileTsToCjs(relPath) {
  const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8')
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  })
  const dest = path.join(OUT_DIR, relPath.replace(/\.ts$/, '.js'))
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, outputText, 'utf8')
  return dest
}

function writeStub(relJsPath, code) {
  const dest = path.join(OUT_DIR, relJsPath)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, code, 'utf8')
  return dest
}

// Compile real source modules under test
compileTsToCjs('lib/assessment/types.ts')
const gradingJs = compileTsToCjs('lib/assessment/grading.ts')
const judge0Js = compileTsToCjs('lib/assessment/judge0.ts')
const passwordJs = compileTsToCjs('lib/auth/password.ts')
compileTsToCjs('lib/mastery/types.ts')
const estimatorJs = compileTsToCjs('lib/mastery/estimator.ts')
const guardsJs = compileTsToCjs('lib/auth/guards.ts')
const analyticsRouteJs = compileTsToCjs('app/api/v1/faculty/analytics/route.ts')

// Controlled stubs for NextAuth session & Supabase admin (in-memory only; zero DB writes)
writeStub('lib/auth/options.js', 'exports.authOptions = {};\n')
writeStub(
  'lib/supabase/aura-admin.js',
  `
exports.AuraConfigError = class AuraConfigError extends Error {};
exports.getAuraAdmin = () => globalThis.__PHASE14_DB__;
`
)
writeStub(
  'next-auth.js',
  `exports.getServerSession = async () => globalThis.__PHASE14_SESSION__;\n`
)
writeStub(
  'next/server.js',
  `
exports.NextResponse = {
  json: (body, init = {}) => ({
    status: init.status ?? 200,
    headers: new Headers(init.headers),
    json: async () => body,
    _body: body,
  }),
};
`
)

const origResolve = Module._resolveFilename
Module._resolveFilename = function (request, parent, isMain, opts) {
  if (request.startsWith('@/lib/')) {
    return path.join(OUT_DIR, request.slice(2) + '.js')
  }
  if (request === 'next-auth') {
    return path.join(OUT_DIR, 'next-auth.js')
  }
  if (request === 'next/server') {
    return path.join(OUT_DIR, 'next/server.js')
  }
  return origResolve.call(this, request, parent, isMain, opts)
}

const require = createRequire(import.meta.url)
const { gradeObjectiveResponse, summarizeAttemptScore, stripAnswerKey, shouldPromptConfidence } =
  require(gradingJs)
const { executeAgainstJudge0 } = require(judge0Js)
const { hashPassword, verifyPassword } = require(passwordJs)
const { estimateMastery, AuraEngineError } = require(estimatorJs)
const { isSameOriginRequest, requireAuth, requireRole } = require(guardsJs)
const { GET: getFacultyAnalytics } = require(analyticsRouteJs)

function makeMockDb() {
  const tables = {
    courses: [
      { id: 'dsa-101', code: 'DSA-101', title: 'Data Structures' },
      { id: 'other-202', code: 'CS-202', title: 'Other Course' },
    ],
    chapters: [{ id: 'ch01', course_id: 'dsa-101', seq_order: 1, title: 'Arrays' }],
    concepts: [{ id: 'arr-1', course_id: 'dsa-101', chapter_id: 'ch01', title: 'Indexing' }],
    course_memberships: [{ course_id: 'dsa-101', user_id: 'student-1' }],
    users: [{ id: 'student-1', display_name: 'Alice', email: 'alice@example.edu', password_hash: 'SECRET_HASH' }],
    assessments: [{ id: 'a-1', course_id: 'dsa-101', title: 'Quiz 1', category: 'objective', phase: 'pre' }],
    learner_concept_mastery: [{ user_id: 'student-1', concept_id: 'arr-1', mastery_prob: 0.72, status: 'in_progress', evidence_count: 3 }],
    mastery_history: [{ user_id: 'student-1', concept_id: 'arr-1', mastery_prob: 0.72, created_at: '2026-12-28T10:00:00Z' }],
    playlist_instances: [],
    playlist_transitions: [],
    assessment_attempts: [{ id: 'att-1', user_id: 'student-1', assessment_id: 'a-1', status: 'submitted', score: 0.8, skipped_count: 1, answered_count: 4 }],
    aite_decisions: [],
    aite_outcomes: [],
    revision_schedules: [],
  }

  return {
    from(table) {
      let rows = [...(tables[table] ?? [])]
      let selectedCols = null
      const q = {
        select(cols) {
          selectedCols = cols.split(',').map((s) => s.trim())
          return q
        },
        eq(col, val) {
          rows = rows.filter((r) => r[col] === val)
          return q
        },
        in(col, vals) {
          rows = rows.filter((r) => vals.includes(r[col]))
          return q
        },
        not(col, op, val) {
          if (op === 'is' && val === null) rows = rows.filter((r) => r[col] !== null && r[col] !== undefined)
          return q
        },
        order() {
          return q
        },
        limit(n) {
          rows = rows.slice(0, n)
          return q
        },
        then(resolve) {
          const projected = selectedCols
            ? rows.map((r) => {
                const obj = {}
                for (const c of selectedCols) obj[c] = r[c]
                return obj
              })
            : rows
          resolve({ data: projected, error: null })
        },
      }
      return q
    },
  }
}

let passed = 0
async function test(name, fn) {
  await fn()
  passed += 1
  console.log(`PASS ${name}`)
}

async function main() {
  // 1. Assessment grading & answer-key stripping
  await test('grading: skipped items never count as incorrect', () => {
    const s = summarizeAttemptScore(
      [
        { status: 'answered', is_correct: true },
        { status: 'skipped', is_correct: null },
        { status: 'answered', is_correct: false },
      ],
      3
    )
    assert.equal(s.answeredCount, 2)
    assert.equal(s.correctCount, 1)
    assert.equal(s.incorrectCount, 1)
    assert.equal(s.skippedCount, 1)
    assert.equal(s.score, 0.5)
  })

  await test('grading: mcq, multi_select, true_false, scenario, code', () => {
    assert.equal(gradeObjectiveResponse('mcq', { index: 2 }, { index: 2 }), true)
    assert.equal(gradeObjectiveResponse('mcq', { index: 1 }, { index: 2 }), false)
    assert.equal(gradeObjectiveResponse('multi_select', { indices: [2, 0] }, { indices: [0, 2] }), true)
    assert.equal(gradeObjectiveResponse('multi_select', { indices: [0] }, { indices: [0, 2] }), false)
    assert.equal(gradeObjectiveResponse('true_false', { index: 0 }, { value: true }), true)
    assert.equal(gradeObjectiveResponse('true_false', { value: false }, { value: true }), false)
    assert.equal(gradeObjectiveResponse('code', 'print(1)', { index: 0 }), null)
  })

  await test('grading: stripAnswerKey removes correct_answer and hint texts', () => {
    const sanitized = stripAnswerKey({
      row: {
        id: 'q1',
        category: 'objective',
        item_format: 'mcq',
        difficulty: 'easy',
        difficulty_type: 'conceptual',
        phase_pool: 'practice',
        prompt: 'What is FIFO?',
        options: ['Queue', 'Stack'],
        correct_answer: { index: 0 },
        hints: [{ level: 1, kind: 'nudge', text: 'SECRET_HINT_TEXT' }],
        expected_time_sec: 45,
      },
      seqOrder: 1,
      concepts: [{ conceptId: 'queue-operations', isPrimary: true, isPrereqProbe: false }],
      promptConfidence: true,
    })
    const serialized = JSON.stringify(sanitized)
    assert.equal(serialized.includes('correct_answer'), false)
    assert.equal(serialized.includes('SECRET_HINT_TEXT'), false)
    assert.equal(sanitized.hintLevels[0].kind, 'nudge')
    assert.equal(shouldPromptConfidence({ category: 'diagnostic', phase: null, questionIndex: 0 }), true)
  })

  // 2. Password hashing
  await test('auth: scrypt hashes uniquely and rejects wrong password', async () => {
    const h1 = await hashPassword('CorrectHorseBattery9!')
    const h2 = await hashPassword('CorrectHorseBattery9!')
    assert.notEqual(h1, h2)
    assert.equal(await verifyPassword('CorrectHorseBattery9!', h1), true)
    assert.equal(await verifyPassword('WrongPassword!', h1), false)
    assert.equal(await verifyPassword('CorrectHorseBattery9!', 'malformed'), false)
  })

  // 3. Same-origin & RBAC guards
  await test('guards: isSameOriginRequest blocks cross-origin and handles comma-separated proxy host', () => {
    assert.equal(
      isSameOriginRequest(new Request('http://localhost:3000/x', { headers: { 'sec-fetch-site': 'cross-site' } })),
      false
    )
    assert.equal(
      isSameOriginRequest(
        new Request('http://localhost:3000/x', {
          headers: { origin: 'https://evil.example', host: 'app.example.edu' },
        })
      ),
      false
    )
    assert.equal(
      isSameOriginRequest(
        new Request('http://localhost:3000/x', {
          headers: {
            origin: 'https://app.example.edu',
            'x-forwarded-host': 'app.example.edu, proxy.internal',
          },
        })
      ),
      true
    )
    assert.equal(
      isSameOriginRequest(new Request('http://localhost:3000/x', { headers: { origin: 'not-a-url', host: 'a' } })),
      false
    )
  })

  await test('guards: requireAuth returns 401 and requireRole returns 403 for student', async () => {
    globalThis.__PHASE14_SESSION__ = null
    const unauth = await requireAuth()
    assert.equal(unauth.error.status, 401)

    globalThis.__PHASE14_SESSION__ = {
      user: { id: 'u1', email: 's@edu', roles: ['student'], primaryRole: 'student', courseIds: ['dsa-101'] },
    }
    const denied = await requireRole(['faculty', 'admin'], { courseId: 'dsa-101' })
    assert.equal(denied.error.status, 403)
  })

  // 4. Faculty analytics RBAC & secret exclusion
  await test('rbac: /api/v1/faculty/analytics enforces 401, 403 wrong course, 403 unenrolled learner, 200 scoped', async () => {
    globalThis.__PHASE14_DB__ = makeMockDb()

    globalThis.__PHASE14_SESSION__ = null
    const r401 = await getFacultyAnalytics(new Request('http://localhost/api/v1/faculty/analytics'))
    assert.equal(r401.status, 401)

    globalThis.__PHASE14_SESSION__ = {
      user: { id: 's1', email: 's@edu', roles: ['student'], primaryRole: 'student', courseIds: ['dsa-101'] },
    }
    const rStudent = await getFacultyAnalytics(new Request('http://localhost/api/v1/faculty/analytics'))
    assert.equal(rStudent.status, 403)

    globalThis.__PHASE14_SESSION__ = {
      user: { id: 'f1', email: 'f@edu', roles: ['faculty'], primaryRole: 'faculty', courseIds: ['dsa-101'] },
    }
    const rWrongCourse = await getFacultyAnalytics(
      new Request('http://localhost/api/v1/faculty/analytics?courseId=other-202')
    )
    assert.equal(rWrongCourse.status, 403)

    const rWrongLearner = await getFacultyAnalytics(
      new Request('http://localhost/api/v1/faculty/analytics?courseId=dsa-101&learnerId=outsider-99')
    )
    assert.equal(rWrongLearner.status, 403)

    const rOk = await getFacultyAnalytics(
      new Request('http://localhost/api/v1/faculty/analytics?courseId=dsa-101')
    )
    assert.equal(rOk.status, 200)
    const body = await rOk.json()
    const raw = JSON.stringify(body)
    assert.equal(body.kpis.enrolledStudents, 1)
    assert.equal(body.kpis.averageMasteryPct, 72)
    assert.equal(raw.includes('SECRET_HASH'), false)
    assert.equal(raw.includes('password_hash'), false)
    assert.equal(raw.includes('correct_answer'), false)
  })

  // 5. Judge0 outage & private test case protection
  await test('judge0: unconfigured returns serviceUnavailable and never leaks private expected output', async () => {
    delete process.env.JUDGE0_API_URL
    const res = await executeAgainstJudge0({
      language: 'python',
      sourceCode: 'print(1)',
      testCases: [
        { stdin: '', expected_out: 'PUBLIC_OUT', is_private: false, time_limit_ms: 1000, memory_kb: 65536 },
        { stdin: '', expected_out: 'SUPER_PRIVATE_EXPECTED', is_private: true, time_limit_ms: 1000, memory_kb: 65536 },
      ],
    })
    assert.equal(res.serviceUnavailable, true)
    assert.equal(res.privateTotal, 1)
    assert.equal(JSON.stringify(res).includes('SUPER_PRIVATE_EXPECTED'), false)
  })

  await test('judge0: HTTP server strips private expected output from publicResults', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ status: { id: 3, description: 'Accepted' }, stdout: 'WRONG\n', time: '0.01', memory: 1024 }))
    })
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    const addr = server.address()
    process.env.JUDGE0_API_URL = `http://127.0.0.1:${addr.port}`
    try {
      const res = await executeAgainstJudge0({
        language: 'python',
        sourceCode: 'print("WRONG")',
        testCases: [
          { stdin: '', expected_out: 'PUB_EXP', is_private: false, time_limit_ms: 1000, memory_kb: 65536 },
          { stdin: '', expected_out: 'PRIV_EXP_SECRET', is_private: true, time_limit_ms: 1000, memory_kb: 65536 },
        ],
      })
      assert.equal(res.publicResults.length, 1)
      assert.equal(res.privatePassCount, 0)
      assert.equal(JSON.stringify(res).includes('PRIV_EXP_SECRET'), false)
    } finally {
      delete process.env.JUDGE0_API_URL
      server.close()
    }
  })

  // 6. FastAPI outage: zero Next.js adaptive fallback
  await test('mastery estimator: missing/unreachable engine fails with AuraEngineError 503 (no fallback)', async () => {
    delete process.env.AURA_ENGINE_URL
    await assert.rejects(
      () =>
        estimateMastery({
          userId: 'u1',
          conceptId: 'arr-1',
          priorProb: 0.2,
          priorEvidenceCount: 0,
          currentStatus: 'unseen',
          lastEvidenceAt: null,
          responseStatus: 'answered',
          isCorrect: true,
          difficulty: 'medium',
          hintsNudgeCount: 0,
          hintsRevealCount: 0,
          responseTimeMs: 5000,
          expectedTimeSec: 60,
          confidencePre: null,
          decayLambda: 0.03,
        }),
      (err) => err instanceof AuraEngineError && err.statusCode === 503
    )
  })

  // 7. Static privacy checks
  await test('privacy: AttentionTracker has no CDN or auto-start; LoginForm leaks no secret names', () => {
    const trackerSrc = fs.readFileSync(path.join(ROOT, 'components/AttentionTracker.tsx'), 'utf8')
    assert.equal(trackerSrc.includes('cdn.jsdelivr.net'), false)
    assert.equal(trackerSrc.includes("MODEL_URL = '/models'"), true)
    assert.equal(trackerSrc.includes('if (!consented) return'), true)

    const loginSrc = fs.readFileSync(path.join(ROOT, 'components/auth/LoginForm.tsx'), 'utf8')
    assert.equal(loginSrc.includes('SUPABASE_SERVICE_ROLE_KEY'), false)
    assert.equal(loginSrc.includes('NEXTAUTH_SECRET'), false)
  })

  console.log(`\nALL ${passed} PHASE 14 CHECKS PASSED`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(() => {
    fs.rmSync(OUT_DIR, { recursive: true, force: true })
  })
