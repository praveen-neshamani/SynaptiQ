import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient, isAdminConfigError } from '@/lib/supabase/admin'
import { enforceRateLimit, verifyMutationRequest } from '@/lib/api/security'

const ALLOWED_EVENT_TYPES = [
  'resource_started',
  'resource_completed',
  'hint_requested',
  'trigger_fired',
] as const

type ResourceEventType = (typeof ALLOWED_EVENT_TYPES)[number]

function isMissingSchemaError(message: string): boolean {
  return /does not exist|schema cache|42883|PGRST202|could not find the function/i.test(message)
}

export async function POST(req: Request) {
  try {
    const guard = verifyMutationRequest(req)
    if (guard) return guard

    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      if (process.env.NODE_ENV === 'production') {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      }
      return NextResponse.json({ recorded: false, dev: true })
    }

    const limited = enforceRateLimit({
      req,
      scope: 'aite:resource-event',
      userId: user.id,
      limit: 120,
      windowMs: 60_000,
    })
    if (limited) return limited

    const body = (await req.json()) as {
      episodeId?: number
      eventType?: ResourceEventType
      resourceId?: string | null
      arm?: string | null
      hintLevel?: number | null
      metadata?: Record<string, unknown>
    }

    const { episodeId, eventType, resourceId = null, arm = null, hintLevel = null, metadata = {} } = body

    if (typeof episodeId !== 'number' || !Number.isInteger(episodeId)) {
      return NextResponse.json({ error: 'Valid episodeId is required.' }, { status: 400 })
    }
    if (!eventType || !ALLOWED_EVENT_TYPES.includes(eventType)) {
      return NextResponse.json({ error: 'Invalid resource event type.' }, { status: 400 })
    }
    if (hintLevel !== null && (typeof hintLevel !== 'number' || !Number.isInteger(hintLevel))) {
      return NextResponse.json({ error: 'hintLevel must be an integer.' }, { status: 400 })
    }
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
      return NextResponse.json({ error: 'metadata must be a JSON object.' }, { status: 400 })
    }

    let admin
    try {
      admin = getAdminClient()
    } catch (err) {
      if (isAdminConfigError(err)) {
        if (process.env.NODE_ENV === 'production') {
          return NextResponse.json({ error: err.message }, { status: 503 })
        }
        return NextResponse.json({
          recorded: false,
          dev: true,
          persistenceWarning: `Dev mode: ${err.message}`,
        })
      }
      throw err
    }

    const { data, error } = await admin.rpc('aite_log_resource_event', {
      p_user_id: user.id,
      p_episode_id: episodeId,
      p_event_type: eventType,
      p_resource_id: resourceId,
      p_arm: arm,
      p_hint_level: hintLevel,
      p_metadata: metadata,
    })

    if (error) {
      const status = isMissingSchemaError(error.message)
        ? 503
        : error.code === '42501'
          ? 403
          : error.code === '22023'
            ? 400
            : error.code === '54000'
              ? 429
              : 500
      return NextResponse.json(
        {
          error:
            status === 503
              ? 'AITE resource event was not saved. Apply lib/db/schema.sql in Supabase SQL Editor.'
              : error.message || 'Could not record resource event.',
          detail: error.message,
        },
        { status }
      )
    }

    return NextResponse.json({ recorded: true, eventId: data })
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to record resource event'
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
