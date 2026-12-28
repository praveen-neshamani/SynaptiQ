import { getAuraAdmin } from '@/lib/supabase/aura-admin'
import { buildOutboxCypher, type CypherStatement } from '@/lib/pkg/cypher'

const MAX_RETRIES = 5

export interface Neo4jConfig {
  queryUrl: string
  authHeader: string
}

export function getNeo4jConfig(): Neo4jConfig | null {
  const uri = process.env.NEO4J_URI?.trim()
  const user = process.env.NEO4J_USERNAME?.trim()
  const pass = process.env.NEO4J_PASSWORD?.trim()
  const database = process.env.NEO4J_DATABASE?.trim() || 'neo4j'

  if (!uri || !user || !pass) return null

  // Convert neo4j+s://<host> or https://<host> to AuraDB Query API v2 endpoint
  const host = uri
    .replace(/^neo4j\+s:\/\//, '')
    .replace(/^neo4j:\/\//, '')
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')

  if (!host) return null

  const encoded = Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')
  return {
    queryUrl: `https://${host}/db/${encodeURIComponent(database)}/query/v2`,
    authHeader: `Basic ${encoded}`,
  }
}

export async function runNeo4jQuery(
  config: Neo4jConfig,
  cypher: CypherStatement,
  timeoutMs = 8000
): Promise<void> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(config.queryUrl, {
      method: 'POST',
      headers: {
        Authorization: config.authHeader,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(cypher),
      signal: controller.signal,
    })

    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Neo4j HTTP ${res.status}: ${text.slice(0, 240)}`)
    }

    const payload = (await res.json().catch(() => ({}))) as {
      errors?: Array<{ code?: string; message?: string }>
    }
    if (Array.isArray(payload.errors) && payload.errors.length > 0) {
      const first = payload.errors[0]
      throw new Error(`Neo4j query error ${first.code ?? ''}: ${first.message ?? 'unknown'}`)
    }
  } finally {
    clearTimeout(timer)
  }
}

export interface OutboxSyncResult {
  status: 'synced' | 'neo4j_unconfigured' | 'partial_failure'
  processed: number
  synced: number
  failed: number
  skipped: number
  message: string
}

/**
 * Reconciles pending `aura.graph_outbox` rows into Neo4j AuraDB Free.
 * Outage-safe: failures only update attempts/last_error on the outbox row
 * and never modify authoritative curriculum tables.
 */
export async function syncPendingOutboxToNeo4j(batchSize = 100): Promise<OutboxSyncResult> {
  const config = getNeo4jConfig()
  if (!config) {
    return {
      status: 'neo4j_unconfigured',
      processed: 0,
      synced: 0,
      failed: 0,
      skipped: 0,
      message:
        'Neo4j is not configured (set NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD). PostgreSQL PKG remains active.',
    }
  }

  const db = getAuraAdmin()
  const { data: events, error } = await db
    .from('graph_outbox')
    .select('id, aggregate_type, aggregate_id, operation, payload, attempts')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(Math.min(Math.max(batchSize, 1), 200))

  if (error) throw error

  let synced = 0
  let failed = 0
  let skipped = 0

  for (const ev of events ?? []) {
    const cypher = buildOutboxCypher({
      aggregate_type: ev.aggregate_type,
      aggregate_id: ev.aggregate_id,
      operation: ev.operation,
      payload: (ev.payload ?? {}) as Record<string, unknown>,
    })

    if (!cypher) {
      skipped += 1
      await db
        .from('graph_outbox')
        .update({
          status: 'failed',
          attempts: (ev.attempts ?? 0) + 1,
          last_error: `Unsupported outbox event: ${ev.aggregate_type}:${ev.operation}`,
        })
        .eq('id', ev.id)
      continue
    }

    try {
      await runNeo4jQuery(config, cypher)
      synced += 1
      await db
        .from('graph_outbox')
        .update({
          status: 'synced',
          attempts: (ev.attempts ?? 0) + 1,
          last_error: null,
          synced_at: new Date().toISOString(),
        })
        .eq('id', ev.id)
    } catch (err) {
      failed += 1
      const attempts = (ev.attempts ?? 0) + 1
      await db
        .from('graph_outbox')
        .update({
          status: attempts >= MAX_RETRIES ? 'failed' : 'pending',
          attempts,
          last_error: err instanceof Error ? err.message.slice(0, 500) : String(err).slice(0, 500),
        })
        .eq('id', ev.id)
    }
  }

  return {
    status: failed > 0 ? 'partial_failure' : 'synced',
    processed: (events ?? []).length,
    synced,
    failed,
    skipped,
    message:
      failed > 0
        ? `Synced ${synced} events; ${failed} failed and remain queued or dead-lettered.`
        : `Synced ${synced} outbox events to Neo4j.`,
  }
}
