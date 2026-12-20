import { createClient, SupabaseClient } from '@supabase/supabase-js'

export class SupabaseAdminConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SupabaseAdminConfigError'
  }
}

let cachedAdmin:
  | {
      cacheKey: string
      client: SupabaseClient
    }
  | null = null

/**
 * Server-only Supabase client using the service-role credential.
 *
 * AITE research-data write RPCs are REVOKE'd from `anon` and `authenticated`
 * and granted only to `service_role`. Never import this module from a client
 * component, and never use it to perform writes for a user that has not been
 * verified first with the cookie-bound session client.
 */
export function getAdminClient(): SupabaseClient {
  if (typeof window !== 'undefined') {
    throw new SupabaseAdminConfigError('Supabase admin client is server-only.')
  }

  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://byarghndcbqsrixgrrzn.supabase.co'
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY

  if (!serviceKey) {
    throw new SupabaseAdminConfigError(
      'SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) is not configured. AITE writes require the server-only Supabase service credential.'
    )
  }

  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (anonKey && serviceKey === anonKey) {
    throw new SupabaseAdminConfigError(
      'Supabase admin client misconfigured: the service credential must not equal the public anon key.'
    )
  }

  const cacheKey = `${supabaseUrl}|${serviceKey}`
  if (!cachedAdmin || cachedAdmin.cacheKey !== cacheKey) {
    cachedAdmin = {
      cacheKey,
      client: createClient(supabaseUrl, serviceKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      }),
    }
  }

  return cachedAdmin.client
}

export function isAdminConfigError(err: unknown): err is SupabaseAdminConfigError {
  return err instanceof SupabaseAdminConfigError
}
