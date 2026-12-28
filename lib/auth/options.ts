import type { NextAuthOptions } from 'next-auth'
import GoogleProvider from 'next-auth/providers/google'
import GitHubProvider from 'next-auth/providers/github'
import CredentialsProvider from 'next-auth/providers/credentials'
import {
  getUserWithAccessById,
  upsertOAuthUser,
  verifyCredentialsUser,
} from '@/lib/auth/users'
import { getPrimaryRole } from '@/lib/auth/types'

const ROLE_REFRESH_INTERVAL_MS = 5 * 60 * 1000

const googleClientId = process.env.GOOGLE_CLIENT_ID
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET
const githubClientId = process.env.GITHUB_CLIENT_ID || process.env.GITHUB_ID
const githubClientSecret = process.env.GITHUB_CLIENT_SECRET || process.env.GITHUB_SECRET

export function getEnabledOAuthProviders() {
  return {
    google: Boolean(googleClientId && googleClientSecret),
    github: Boolean(githubClientId && githubClientSecret),
  }
}

const providers: NextAuthOptions['providers'] = [
  CredentialsProvider({
    name: 'Credentials',
    credentials: {
      email: { label: 'Email', type: 'email' },
      password: { label: 'Password', type: 'password' },
    },
    async authorize(credentials) {
      const email = credentials?.email?.trim()
      const password = credentials?.password
      if (!email || !password) return null

      try {
        const user = await verifyCredentialsUser(email, password)
        if (!user) return null
        return {
          id: user.id,
          email: user.email,
          name: user.displayName,
          image: user.avatarUrl,
          roles: user.roles,
          primaryRole: user.primaryRole,
          courseIds: user.courseIds,
        }
      } catch (err) {
        console.error('[nextauth] Credentials authorize error:', err)
        throw new Error('AuthenticationServiceUnavailable')
      }
    },
  }),
]

if (googleClientId && googleClientSecret) {
  providers.push(
    GoogleProvider({
      clientId: googleClientId,
      clientSecret: googleClientSecret,
    })
  )
}

if (githubClientId && githubClientSecret) {
  providers.push(
    GitHubProvider({
      clientId: githubClientId,
      clientSecret: githubClientSecret,
    })
  )
}

export const authOptions: NextAuthOptions = {
  providers,
  session: {
    strategy: 'jwt',
    maxAge: 7 * 24 * 60 * 60, // 7 days
  },
  pages: {
    signIn: '/login',
    error: '/login',
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (!account || account.provider === 'credentials') {
        return true
      }

      if (account.provider !== 'google' && account.provider !== 'github') {
        return false
      }

      const email = user.email?.trim()
      if (!email) return false

      const emailVerified =
        account.provider === 'google'
          ? Boolean((profile as { email_verified?: boolean } | undefined)?.email_verified)
          : // GitHub primary email returned via NextAuth OAuth userinfo is verified when present
            Boolean((profile as { email?: string } | undefined)?.email)

      try {
        const linked = await upsertOAuthUser({
          provider: account.provider,
          providerAccountId: account.providerAccountId,
          email,
          name: user.name,
          avatarUrl: user.image,
          emailVerified,
        })
        if (!linked) return false

        user.id = linked.id
        user.email = linked.email
        user.name = linked.displayName
        user.image = linked.avatarUrl
        user.roles = linked.roles
        user.primaryRole = linked.primaryRole
        user.courseIds = linked.courseIds
        return true
      } catch (err) {
        console.error('[nextauth] OAuth signIn error:', err)
        return false
      }
    },

    async jwt({ token, user }) {
      // Initial sign-in: attach canonical aura.users.id + RBAC claims
      if (user) {
        token.userId = user.id
        token.roles = user.roles ?? ['student']
        token.primaryRole = user.primaryRole ?? getPrimaryRole(token.roles)
        token.courseIds = user.courseIds ?? []
        token.roleCheckedAt = Date.now()
        return token
      }

      // Periodically refresh role & course assignments from PostgreSQL so
      // faculty promotions / revocations take effect promptly.
      const lastChecked = token.roleCheckedAt ?? 0
      if (token.userId && Date.now() - lastChecked > ROLE_REFRESH_INTERVAL_MS) {
        try {
          const fresh = await getUserWithAccessById(token.userId)
          if (!fresh) {
            return { ...token, userId: undefined, roles: [], primaryRole: undefined, courseIds: [] }
          }
          token.roles = fresh.roles
          token.primaryRole = fresh.primaryRole
          token.courseIds = fresh.courseIds
          token.name = fresh.displayName
          token.email = fresh.email
          token.picture = fresh.avatarUrl
          token.roleCheckedAt = Date.now()
        } catch (err) {
          console.warn('[nextauth] Role refresh failed; keeping cached claims:', err)
        }
      }

      return token
    },

    async session({ session, token }) {
      if (session.user && token.userId) {
        const roles = token.roles && token.roles.length > 0 ? token.roles : ['student' as const]
        session.user.id = token.userId
        session.user.roles = roles
        session.user.primaryRole = token.primaryRole ?? getPrimaryRole(roles)
        session.user.courseIds = token.courseIds ?? []
      }
      return session
    },

    async redirect({ url, baseUrl }) {
      // Only allow same-origin or relative redirects (prevents open redirects).
      if (url.startsWith('/')) return `${baseUrl}${url}`
      try {
        const target = new URL(url)
        if (target.origin === baseUrl) return url
      } catch {
        // Invalid URL falls through to baseUrl
      }
      return baseUrl
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
}
