import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export class AuraConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AuraConfigError'
  }
}

let cachedClient: SupabaseClient<any, 'aura'> | null = null

/**
 * Server-only Supabase client scoped to the dedicated `aura` PostgreSQL schema.
 * Uses SUPABASE_SERVICE_ROLE_KEY (never exposed to browsers / NEXT_PUBLIC_*).
 */
export function getAuraAdmin(): SupabaseClient<any, 'aura'> {
  if (typeof window !== 'undefined') {
    throw new Error('getAuraAdmin() must only be called on the server.')
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY

  if (!supabaseUrl) {
    throw new AuraConfigError('Missing NEXT_PUBLIC_SUPABASE_URL environment variable.')
  }
  if (!serviceRoleKey) {
    throw new AuraConfigError(
      'Missing SUPABASE_SERVICE_ROLE_KEY (server-only) environment variable.'
    )
  }

  if (!cachedClient) {
    cachedClient = createClient(supabaseUrl, serviceRoleKey, {
      db: { schema: 'aura' },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  }

  return cachedClient
}
