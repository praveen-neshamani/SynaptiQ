import { getAuraAdmin } from '@/lib/supabase/aura-admin'
import { hashPassword, verifyPassword } from '@/lib/auth/password'
import {
  type AuraRole,
  type AuthenticatedUser,
  getPrimaryRole,
  isAuraRole,
} from '@/lib/auth/types'

const DEFAULT_COURSE_ID = 'dsa-101'

export class AuthConflictError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AuthConflictError'
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function fallbackDisplayName(email: string): string {
  return email.split('@')[0] || 'Learner'
}

export async function getUserWithAccessById(
  userId: string
): Promise<AuthenticatedUser | null> {
  const db = getAuraAdmin()

  const { data: user, error: userErr } = await db
    .from('users')
    .select('id, email, display_name, avatar_url, is_active')
    .eq('id', userId)
    .maybeSingle()

  if (userErr) throw userErr
  if (!user || !user.is_active) return null

  const [rolesRes, membershipsRes, facultyRes] = await Promise.all([
    db.from('role_assignments').select('role_code').eq('user_id', user.id),
    db
      .from('course_memberships')
      .select('course_id')
      .eq('user_id', user.id)
      .eq('status', 'active'),
    db.from('faculty_assignments').select('course_id').eq('faculty_id', user.id),
  ])

  if (rolesRes.error) throw rolesRes.error
  if (membershipsRes.error) throw membershipsRes.error
  if (facultyRes.error) throw facultyRes.error

  const roleSet = new Set<AuraRole>()
  for (const row of rolesRes.data ?? []) {
    if (isAuraRole(row.role_code)) roleSet.add(row.role_code)
  }
  const roles: AuraRole[] = roleSet.size > 0 ? Array.from(roleSet) : ['student']

  const courseSet = new Set<string>()
  for (const row of membershipsRes.data ?? []) {
    if (typeof row.course_id === 'string') courseSet.add(row.course_id)
  }
  for (const row of facultyRes.data ?? []) {
    if (typeof row.course_id === 'string') courseSet.add(row.course_id)
  }

  return {
    id: user.id,
    email: user.email,
    displayName: user.display_name || fallbackDisplayName(user.email),
    avatarUrl: user.avatar_url ?? null,
    isActive: Boolean(user.is_active),
    roles,
    primaryRole: getPrimaryRole(roles),
    courseIds: Array.from(courseSet),
  }
}

async function enrollDefaultStudent(
  userId: string,
  provider: 'credentials' | 'google' | 'github',
  providerAccountId: string
) {
  const db = getAuraAdmin()

  const { error: mapErr } = await db.from('identity_mappings').upsert(
    {
      user_id: userId,
      provider,
      provider_account_id: providerAccountId,
    },
    { onConflict: 'provider,provider_account_id' }
  )
  if (mapErr) throw mapErr

  // Server-controlled default role: ALWAYS student on self-registration / OAuth signup.
  const { error: roleErr } = await db.from('role_assignments').upsert(
    { user_id: userId, role_code: 'student' },
    { onConflict: 'user_id,role_code', ignoreDuplicates: true }
  )
  if (roleErr) throw roleErr

  const { error: enrollErr } = await db.from('course_memberships').upsert(
    {
      course_id: DEFAULT_COURSE_ID,
      user_id: userId,
      role_code: 'student',
      status: 'active',
    },
    { onConflict: 'course_id,user_id', ignoreDuplicates: true }
  )
  if (enrollErr) {
    // Do not break auth if default course is absent in a fresh test DB.
    console.warn('[auth] Default course enrollment warning:', enrollErr.message)
  }

  await db.from('role_audit_log').insert({
    user_id: userId,
    role_code: 'student',
    action: 'grant',
    reason: `Automatic student assignment via ${provider}`,
  })
}

async function touchLastLogin(userId: string) {
  const db = getAuraAdmin()
  await db
    .from('users')
    .update({ last_login_at: new Date().toISOString() })
    .eq('id', userId)
}

export async function verifyCredentialsUser(
  rawEmail: string,
  password: string
): Promise<AuthenticatedUser | null> {
  const email = normalizeEmail(rawEmail)
  if (!email || !password) return null

  const db = getAuraAdmin()
  const { data: user, error } = await db
    .from('users')
    .select('id, email, password_hash, is_active')
    .ilike('email', email)
    .maybeSingle()

  if (error) throw error
  if (!user || !user.is_active || !user.password_hash) return null

  const ok = await verifyPassword(password, user.password_hash)
  if (!ok) return null

  await touchLastLogin(user.id)
  return getUserWithAccessById(user.id)
}

export async function registerStudentUser(input: {
  email: string
  password: string
  displayName?: string
}): Promise<AuthenticatedUser> {
  const email = normalizeEmail(input.email)
  const displayName = input.displayName?.trim().slice(0, 80) || fallbackDisplayName(email)
  const db = getAuraAdmin()

  const { data: existing, error: existingErr } = await db
    .from('users')
    .select('id')
    .ilike('email', email)
    .maybeSingle()

  if (existingErr) throw existingErr
  if (existing) {
    throw new AuthConflictError('An account with this email already exists.')
  }

  const passwordHash = await hashPassword(input.password)

  const { data: created, error: createErr } = await db
    .from('users')
    .insert({
      email,
      display_name: displayName,
      password_hash: passwordHash,
      is_active: true,
    })
    .select('id')
    .single()

  if (createErr) {
    if (createErr.code === '23505') {
      throw new AuthConflictError('An account with this email already exists.')
    }
    throw createErr
  }

  await enrollDefaultStudent(created.id, 'credentials', email)

  await db.from('system_audit_logs').insert({
    actor_id: created.id,
    action: 'user_registered',
    entity_type: 'user',
    entity_id: created.id,
    metadata: { provider: 'credentials', role: 'student' },
  })

  const fullUser = await getUserWithAccessById(created.id)
  if (!fullUser) {
    throw new Error('Failed to load newly created user account.')
  }
  return fullUser
}

export async function upsertOAuthUser(input: {
  provider: 'google' | 'github'
  providerAccountId: string
  email: string
  name?: string | null
  avatarUrl?: string | null
  emailVerified?: boolean
}): Promise<AuthenticatedUser | null> {
  const email = normalizeEmail(input.email)
  if (!email || !input.providerAccountId) return null

  const db = getAuraAdmin()

  // 1. Existing provider identity mapping
  const { data: mapping, error: mapErr } = await db
    .from('identity_mappings')
    .select('user_id')
    .eq('provider', input.provider)
    .eq('provider_account_id', input.providerAccountId)
    .maybeSingle()

  if (mapErr) throw mapErr
  if (mapping?.user_id) {
    await touchLastLogin(mapping.user_id)
    return getUserWithAccessById(mapping.user_id)
  }

  // 2. Link to existing verified account with matching email
  const { data: existingUser, error: userErr } = await db
    .from('users')
    .select('id, is_active, display_name, avatar_url')
    .ilike('email', email)
    .maybeSingle()

  if (userErr) throw userErr

  if (existingUser) {
    if (!existingUser.is_active) return null
    // Prevent linking an unverified OAuth email onto an existing account.
    if (!input.emailVerified) return null
    await db.from('identity_mappings').upsert(
      {
        user_id: existingUser.id,
        provider: input.provider,
        provider_account_id: input.providerAccountId,
      },
      { onConflict: 'provider,provider_account_id' }
    )
    await db
      .from('users')
      .update({
        last_login_at: new Date().toISOString(),
        display_name: existingUser.display_name || input.name?.trim() || fallbackDisplayName(email),
        avatar_url: existingUser.avatar_url || input.avatarUrl || null,
        ...(input.emailVerified ? { email_verified: new Date().toISOString() } : {}),
      })
      .eq('id', existingUser.id)
    return getUserWithAccessById(existingUser.id)
  }

  // 3. Create new student user
  const { data: created, error: createErr } = await db
    .from('users')
    .insert({
      email,
      display_name: input.name?.trim().slice(0, 80) || fallbackDisplayName(email),
      avatar_url: input.avatarUrl || null,
      email_verified: input.emailVerified ? new Date().toISOString() : null,
      is_active: true,
    })
    .select('id')
    .single()

  if (createErr) throw createErr

  await enrollDefaultStudent(created.id, input.provider, input.providerAccountId)
  await touchLastLogin(created.id)

  await db.from('system_audit_logs').insert({
    actor_id: created.id,
    action: 'user_registered',
    entity_type: 'user',
    entity_id: created.id,
    metadata: { provider: input.provider, role: 'student' },
  })

  return getUserWithAccessById(created.id)
}
