export type AuraRole = 'student' | 'faculty' | 'admin'

export interface AuthenticatedUser {
  id: string
  email: string
  displayName: string
  avatarUrl: string | null
  isActive: boolean
  roles: AuraRole[]
  primaryRole: AuraRole
  courseIds: string[]
}

export const ROLE_PRIORITY: Record<AuraRole, number> = {
  student: 1,
  faculty: 2,
  admin: 3,
}

export function isAuraRole(value: unknown): value is AuraRole {
  return value === 'student' || value === 'faculty' || value === 'admin'
}

export function getPrimaryRole(roles: AuraRole[]): AuraRole {
  if (roles.includes('admin')) return 'admin'
  if (roles.includes('faculty')) return 'faculty'
  return 'student'
}

export function getDefaultHomeForRole(role: AuraRole): string {
  return role === 'faculty' || role === 'admin' ? '/faculty/analytics' : '/dashboard'
}
