/**
 * Phase 10 Resilience & Live HTTP Verification Runner (zero external deps, zero DB pollution).
 * Tests REAL compiled `lib/playlist/server.ts` against:
 *   - C: Partial-write failure injection (activity saved, transition fails, retry recovers cleanly)
 *   - D: Simultaneous `startOrResumePlaylist()` race detection -> returns earliest canonical playlist
 *   - E: Owner/operation-scoped `system_audit_logs.correlation_id` idempotency replay
 *   - F: Concurrent `completeRevision()` claim race + failed-review single remediation + attempt compensation
 *   - G: Real HTTP integration against live `uvicorn` (auth 401/200, stopped port 503,
 *        malformed JSON 503, invalid schema 503, slow-server AbortController timeout 503, recovery 200)
 */
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import Module from 'node:module'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import ts from 'typescript'

const ROOT = process.cwd()
const OUT_DIR = path.join(ROOT, '.tmp-phase10-tests')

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

compileTsToCjs('lib/mastery/types.ts')
compileTsToCjs('lib/mastery/estimator.ts')
compileTsToCjs('lib/playlist/types.ts')
const playlistJs = compileTsToCjs('lib/playlist/server.ts')

// Stub aura-admin cleanly on disk (no fragile Module._load hacks)
const adminStub = path.join(OUT_DIR, 'lib/supabase/aura-admin.js')
fs.mkdirSync(path.dirname(adminStub), { recursive: true })
fs.writeFileSync(
  adminStub,
  'exports.getAuraAdmin = () => globalThis.__FAKE_AURA_DB__;\n',
  'utf8'
)

const origResolve = Module._resolveFilename
Module._resolveFilename = function (request, parent, isMain, opts) {
  if (request.startsWith('@/lib/')) {
    return path.join(OUT_DIR, request.slice(2) + '.js')
  }
  return origResolve.call(this, request, parent, isMain, opts)
}

const require = createRequire(import.meta.url)
const { startOrResumePlaylist, advancePlaylist, completeRevision } = require(playlistJs)

function createFakeAuraDb(initial = {}) {
  let seq = 1
  const uid = (p) => `${p}-${seq++}`
  const tables = {
    concepts: [{ id: 'bfs-traversal', course_id: 'dsa-101', title: 'BFS' }],
    learner_concept_mastery: [],
    learning_sessions: [],
    playlist_instances: [],
    playlist_activities: [],
    playlist_transitions: [],
    revision_schedules: [],
    revision_attempts: [],
    notifications: [],
    assessment_attempts: [],
    learning_resources: [],
    question_concept_map: [],
    assessment_questions: [],
    assessments: [],
    system_audit_logs: [],
    ...initial,
  }
  const failOnce = new Map()
  const hooks = []
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)))
  const maybeFail = (k) => {
    if (!failOnce.has(k)) return null
    const e = failOnce.get(k)
    failOnce.delete(k)
    return e
  }

  function buildQuery(table) {
    const filters = []
    const orderCols = []
    let limitN = null
    let mode = 'select'
    let payload = null

    const run = async () => {
      for (const h of hooks) await h({ table, mode, payload, tables })
      const err = maybeFail(`${table}:${mode}`)
      if (err) return { data: null, error: err }
      const rows = tables[table]
      const matches = (r) => filters.every((fn) => fn(r))

      if (mode === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload]
        const inserted = items.map((item) => {
          const row = {
            id: item.id || uid(table.slice(0, 4)),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...clone(item),
          }
          rows.push(row)
          return clone(row)
        })
        return { data: Array.isArray(payload) ? inserted : inserted[0], error: null }
      }
      if (mode === 'update') {
        const updated = []
        for (const r of rows) {
          if (matches(r)) {
            Object.assign(r, clone(payload), { updated_at: new Date().toISOString() })
            updated.push(clone(r))
          }
        }
        return { data: updated, error: null }
      }

      let result = rows.filter(matches).map(clone)
      if (orderCols.length) {
        result.sort((a, b) => {
          for (const [col, asc] of orderCols) {
            if (a[col] < b[col]) return asc ? -1 : 1
            if (a[col] > b[col]) return asc ? 1 : -1
          }
          return 0
        })
      }
      if (limitN !== null) result = result.slice(0, limitN)
      return { data: result, error: null }
    }

    const q = {
      select: () => q,
      insert: (v) => { mode = 'insert'; payload = v; return q },
      update: (v) => { mode = 'update'; payload = v; return q },
      eq: (col, val) => { filters.push((r) => r[col] === val); return q },
      neq: (col, val) => { filters.push((r) => r[col] !== val); return q },
      lte: (col, val) => { filters.push((r) => r[col] <= val); return q },
      in: (col, vals) => { filters.push((r) => vals.includes(r[col])); return q },
      order: (col, opts = {}) => { orderCols.push([col, opts.ascending !== false]); return q },
      limit: (n) => { limitN = n; return q },
      single: async () => {
        const res = await run()
        if (res.error) return res
        const row = Array.isArray(res.data) ? res.data[0] : res.data
        return row ? { data: row, error: null } : { data: null, error: new Error('No row') }
      },
      maybeSingle: async () => {
        const res = await run()
        if (res.error) return res
        const row = Array.isArray(res.data) ? res.data[0] ?? null : res.data ?? null
        return { data: row, error: null }
      },
      then: (resolve, reject) => run().then(resolve, reject),
    }
    return q
  }

  return { tables, failOnce, hooks, from: (t) => buildQuery(t) }
}

async function waitForHealth(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`${url}/health`)
      if (r.ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 150))
  }
  throw new Error('uvicorn did not start in time')
}

async function main() {
  const SECRET = 'phase10-live-test-secret'
  const ENGINE_URL = 'http://127.0.0.1:8019'
  const uvicornBin = path.join(ROOT, 'services', 'aura-engine', '.venv', 'Scripts', 'uvicorn.exe')
  const uvicornProc = spawn(
    uvicornBin,
    ['app.main:app', '--host', '127.0.0.1', '--port', '8019'],
    {
      cwd: path.join(ROOT, 'services', 'aura-engine'),
      env: { ...process.env, AURA_ENGINE_SECRET: SECRET, AURA_ENV: 'production' },
      stdio: 'pipe',
    }
  )

  const badSchemaServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ wrong: 'schema' }))
  })
  const malformedJsonServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end('{not-valid-json')
  })
  const slowSockets = new Set()
  const slowServer = http.createServer((_req, _res) => {
    // Intentionally hang longer than 8s AbortController timeout
  })
  slowServer.on('connection', (sock) => {
    slowSockets.add(sock)
    sock.on('close', () => slowSockets.delete(sock))
  })

  await Promise.all([
    new Promise((r) => badSchemaServer.listen(8020, '127.0.0.1', r)),
    new Promise((r) => malformedJsonServer.listen(8021, '127.0.0.1', r)),
    new Promise((r) => slowServer.listen(8022, '127.0.0.1', r)),
  ])

  try {
    await waitForHealth(ENGINE_URL)
    console.log('[PASS] Live uvicorn started & /health ok')

    // G1: Live HTTP Bearer auth check
    const badAuth = await fetch(`${ENGINE_URL}/internal/v1/playlist/next`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong' },
      body: JSON.stringify({
        user_id: 'u1', course_id: 'dsa-101',
        target_concept_id: 'bfs-traversal', current_concept_id: 'bfs-traversal', mastery_prob: 0.5,
      }),
    })
    assert.equal(badAuth.status, 401)
    console.log('[PASS] G1: Live uvicorn rejects invalid Bearer token (401)')

    // G2: Unavailable engine port -> controlled 503
    process.env.AURA_ENGINE_URL = 'http://127.0.0.1:8099'
    process.env.AURA_ENGINE_SECRET = SECRET
    globalThis.__FAKE_AURA_DB__ = createFakeAuraDb()
    await assert.rejects(
      () => startOrResumePlaylist({ userId: 'u1', courseId: 'dsa-101', conceptId: 'bfs-traversal' }),
      (e) => e.name === 'AuraEngineError' && e.statusCode === 503
    )
    assert.equal(globalThis.__FAKE_AURA_DB__.tables.playlist_instances.length, 0)
    console.log('[PASS] G2: Stopped FastAPI returns controlled 503 without corrupting DB')

    // G3a: Invalid schema -> controlled 503
    process.env.AURA_ENGINE_URL = 'http://127.0.0.1:8020'
    await assert.rejects(
      () => startOrResumePlaylist({ userId: 'u1', courseId: 'dsa-101', conceptId: 'bfs-traversal' }),
      (e) => e.name === 'AuraEngineError' && e.statusCode === 503
    )
    console.log('[PASS] G3a: Invalid response schema rejected safely (503)')

    // G3b: Malformed JSON -> controlled 503
    process.env.AURA_ENGINE_URL = 'http://127.0.0.1:8021'
    await assert.rejects(
      () => startOrResumePlaylist({ userId: 'u1', courseId: 'dsa-101', conceptId: 'bfs-traversal' }),
      (e) => e.name === 'AuraEngineError' && e.statusCode === 503
    )
    console.log('[PASS] G3b: Malformed JSON rejected safely (503)')

    // G3c: Slow server timeout -> AbortController returns controlled 503
    process.env.AURA_ENGINE_URL = 'http://127.0.0.1:8022'
    await assert.rejects(
      () => startOrResumePlaylist({ userId: 'u1', courseId: 'dsa-101', conceptId: 'bfs-traversal' }),
      (e) => e.name === 'AuraEngineError' && e.statusCode === 503
    )
    console.log('[PASS] G3c: Slow FastAPI times out cleanly (503)')

    // G4: Recovery to live uvicorn succeeds
    process.env.AURA_ENGINE_URL = ENGINE_URL
    const started = await startOrResumePlaylist({
      userId: 'u1', courseId: 'dsa-101', conceptId: 'bfs-traversal',
    })
    assert.equal(started.duplicate, false)
    assert.equal(started.decision.nextActivityType, 'video')
    assert.equal(globalThis.__FAKE_AURA_DB__.tables.playlist_instances.length, 1)
    console.log('[PASS] G4: Recovery to live uvicorn succeeds (video activity persisted)')

    // C: Partial-write failure injection (activity saved, transition fails -> retry recovers cleanly)
    const playlistId = started.playlist.id
    const act1Id = started.currentActivity.id
    globalThis.__FAKE_AURA_DB__.failOnce.set('playlist_transitions:insert', new Error('simulated_tx_drop'))
    await assert.rejects(
      () => advancePlaylist({
        userId: 'u1', playlistId, idempotencyKey: 'idem-c1',
        completedActivityId: act1Id, diagnosisResult: 'target_concept_difficulty',
      }),
      /simulated_tx_drop/
    )
    assert.equal(globalThis.__FAKE_AURA_DB__.tables.playlist_activities.length, 2)
    const recovered = await advancePlaylist({
      userId: 'u1', playlistId, idempotencyKey: 'idem-c1',
      completedActivityId: act1Id, diagnosisResult: 'target_concept_difficulty',
    })
    assert.equal(globalThis.__FAKE_AURA_DB__.tables.playlist_activities.length, 2, '0 duplicate activities')
    assert.equal(globalThis.__FAKE_AURA_DB__.tables.playlist_transitions.length, 1, '1 transition total')
    assert.equal(recovered.playlist.rounds_used, 1, 'rounds_used incremented once')
    console.log('[PASS] C1: Transition-drop retry recovered with 0 duplicate activities & rounds_used=1')

    // C2: Audit-insert failure AFTER playlist_instances update -> retry MUST NOT double-increment rounds_used
    globalThis.__FAKE_AURA_DB__.failOnce.set('system_audit_logs:insert', new Error('simulated_audit_drop'))
    await assert.rejects(
      () => advancePlaylist({
        userId: 'u1', playlistId, idempotencyKey: 'idem-c2',
        completedActivityId: recovered.currentActivity.id, diagnosisResult: 'target_concept_difficulty',
      }),
      /simulated_audit_drop/
    )
    const recovered2 = await advancePlaylist({
      userId: 'u1', playlistId, idempotencyKey: 'idem-c2',
      completedActivityId: recovered.currentActivity.id, diagnosisResult: 'target_concept_difficulty',
    })
    assert.equal(globalThis.__FAKE_AURA_DB__.tables.playlist_activities.length, 3, '0 duplicate activities on C2')
    assert.equal(globalThis.__FAKE_AURA_DB__.tables.playlist_transitions.length, 2, '1 transition per turn on C2')
    assert.equal(recovered2.playlist.rounds_used, 2, 'rounds_used NOT double-incremented after audit failure')
    console.log('[PASS] C2: Audit-drop retry recovered with rounds_used=2 (no double increment)')

    // E: Owner/operation-scoped replay returns original result; wrong owner rejected
    const replay = await advancePlaylist({
      userId: 'u1', playlistId, idempotencyKey: 'idem-c1',
      completedActivityId: act1Id, diagnosisResult: 'target_concept_difficulty',
    })
    assert.equal(replay.duplicate, true)
    assert.equal(replay.decision.nextActivityType, 'intervention')
    await assert.rejects(
      () => advancePlaylist({ userId: 'u2-attacker', playlistId, idempotencyKey: 'idem-c1' }),
      (e) => e.statusCode === 404
    )
    console.log('[PASS] E: Owner/operation-scoped idempotency replay ok; cross-user blocked (404)')

    // D: Concurrent playlist creation race detection
    const raceDb = createFakeAuraDb()
    let injected = false
    raceDb.hooks.push(async ({ table, mode }) => {
      if (table === 'playlist_instances' && mode === 'insert' && !injected) {
        injected = true
        raceDb.tables.playlist_instances.push({
          id: 'pl-earlier-winner',
          user_id: 'u1', course_id: 'dsa-101', target_concept_id: 'bfs-traversal',
          current_concept_id: 'bfs-traversal', status: 'active', rounds_used: 0,
          created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
          resume_state: { mastery_band: 'below_40' },
        })
      }
    })
    globalThis.__FAKE_AURA_DB__ = raceDb
    const raceRes = await startOrResumePlaylist({
      userId: 'u1', courseId: 'dsa-101', conceptId: 'bfs-traversal',
    })
    assert.equal(raceRes.duplicate, true)
    assert.equal(raceRes.playlist.id, 'pl-earlier-winner')
    assert.ok(raceDb.tables.system_audit_logs.some((l) => l.action === 'playlist_duplicate_detected'))
    console.log('[PASS] D: Concurrent playlist race detected; canonical row returned & audited')

    // F1: Attempt insert failure compensates schedule claim back to 'due'
    const revDb = createFakeAuraDb({
      revision_schedules: [
        { id: 'rev-1', user_id: 'u1', concept_id: 'bfs-traversal', interval_day: 1, status: 'due' },
      ],
      assessment_attempts: [
        { id: 'att-fail', user_id: 'u1', status: 'submitted', score: 0.5 },
      ],
    })
    globalThis.__FAKE_AURA_DB__ = revDb
    revDb.failOnce.set('revision_attempts:insert', new Error('simulated_rev_fail'))
    await assert.rejects(
      () => completeRevision({ userId: 'u1', scheduleId: 'rev-1', attemptId: 'att-fail', idempotencyKey: 'rk-1' }),
      /simulated_rev_fail/
    )
    assert.equal(revDb.tables.revision_schedules[0].status, 'due')
    console.log('[PASS] F1: Revision claim compensated back to "due" when attempt insert failed')

    // F2: Concurrent revision completion creates 1 attempt & 1 remediation playlist
    const [r1, r2] = await Promise.allSettled([
      completeRevision({ userId: 'u1', scheduleId: 'rev-1', attemptId: 'att-fail', idempotencyKey: 'rk-1' }),
      completeRevision({ userId: 'u1', scheduleId: 'rev-1', attemptId: 'att-fail', idempotencyKey: 'rk-2' }),
    ])
    assert.equal([r1, r2].filter((r) => r.status === 'fulfilled').length, 1)
    assert.equal([r1, r2].filter((r) => r.status === 'rejected').length, 1)
    assert.equal(revDb.tables.playlist_instances.filter((p) => p.status === 'active').length, 1)
    assert.equal(revDb.tables.revision_attempts.length, 1)
    console.log('[PASS] F2: Concurrent revision completion produced 1 attempt & 1 remediation playlist')

    console.log('\nALL PHASE 10 HARDENING & LIVE HTTP CHECKS PASSED!')
  } finally {
    uvicornProc.kill()
    for (const sock of slowSockets) sock.destroy()
    badSchemaServer.close()
    malformedJsonServer.close()
    slowServer.close()
    fs.rmSync(OUT_DIR, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error('TEST FAILED:', err)
  process.exit(1)
})
