import type { DefaultSession } from 'next-auth'
import type { AuraRole } from '@/lib/auth/types'

declare module 'next-auth' {
  interface Session {
    user: {
      id: string
      roles: AuraRole[]
      primaryRole: AuraRole
      courseIds: string[]
    } & DefaultSession['user']
  }

  interface User {
    id: string
    roles: AuraRole[]
    primaryRole: AuraRole
    courseIds: string[]
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    userId?: string
    roles?: AuraRole[]
    primaryRole?: AuraRole
    courseIds?: string[]
    roleCheckedAt?: number
  }
}
