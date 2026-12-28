'use client'

import { useState, type FormEvent } from 'react'
import { signIn } from 'next-auth/react'
import { useRouter, useSearchParams } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'

interface LoginFormProps {
  enabledProviders: {
    google: boolean
    github: boolean
  }
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  CredentialsSignin: 'Invalid email or password.',
  AuthenticationServiceUnavailable:
    'Authentication service is not fully configured yet. Check SUPABASE_SERVICE_ROLE_KEY and NEXTAUTH_SECRET.',
  AccessDenied: 'Sign-in was denied. Please use a verified account or contact your administrator.',
  OAuthAccountNotLinked:
    'This email is already registered using a different sign-in method.',
  Default: 'Unable to sign in. Please try again.',
}

function sanitizeCallbackUrl(raw: string | null): string | null {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return null
  if (raw === '/login') return null
  return raw
}

export default function LoginForm({ enabledProviders }: LoginFormProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const urlError = searchParams.get('error')
  const callbackUrl = sanitizeCallbackUrl(searchParams.get('callbackUrl'))

  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(
    urlError ? AUTH_ERROR_MESSAGES[urlError] || AUTH_ERROR_MESSAGES.Default : null
  )

  const hasOAuth = enabledProviders.google || enabledProviders.github

  const resolveDestination = async (): Promise<string> => {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' })
      if (res.ok) {
        const me = (await res.json()) as { roles?: string[]; primaryRole?: string }
        const isFaculty =
          me.primaryRole === 'faculty' ||
          me.primaryRole === 'admin' ||
          Boolean(me.roles?.includes('faculty') || me.roles?.includes('admin'))

        if (callbackUrl) {
          const isFacultyTarget =
            callbackUrl.startsWith('/faculty') || callbackUrl.startsWith('/faculty-dashboard')
          if (!isFacultyTarget || isFaculty) {
            return callbackUrl
          }
        }
        return isFaculty ? '/faculty/analytics' : '/dashboard'
      }
    } catch {
      // Fallback below
    }
    return '/dashboard'
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setSubmitting(true)

    try {
      if (mode === 'signup') {
        const regRes = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: email.trim(),
            password,
            displayName: displayName.trim() || undefined,
          }),
        })

        const regData = await regRes.json().catch(() => ({}))
        if (!regRes.ok) {
          setErrorMessage(regData.error || 'Unable to create account.')
          setSubmitting(false)
          return
        }
      }

      const result = await signIn('credentials', {
        email: email.trim(),
        password,
        redirect: false,
      })

      if (!result || result.error) {
        setErrorMessage(
          (result?.error && AUTH_ERROR_MESSAGES[result.error]) ||
            AUTH_ERROR_MESSAGES.CredentialsSignin
        )
        setSubmitting(false)
        return
      }

      const target = await resolveDestination()
      router.replace(target)
      router.refresh()
    } catch {
      setErrorMessage('Network error while authenticating. Please try again.')
      setSubmitting(false)
    }
  }

  const handleOAuthSignIn = async (provider: 'google' | 'github') => {
    setErrorMessage(null)
    setSubmitting(true)
    await signIn(provider, { callbackUrl: callbackUrl || '/' })
  }

  const toggleMode = () => {
    setErrorMessage(null)
    setMode((prev) => (prev === 'signin' ? 'signup' : 'signin'))
  }

  return (
    <main className="min-h-screen bg-[#F5F5F0] text-[#171717] flex items-center justify-center px-4 py-10 font-sans">
      <div className="w-full max-w-md">
        {/* Brand Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-[#8B3A62] text-white shadow-sm mb-4">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#171717]">SynaptiQ</h1>
          <p className="text-xs font-mono uppercase tracking-wider text-slate-500 mt-1">
            Project AURA Learning Platform
          </p>
        </div>

        {/* Auth Card */}
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-sm p-6 sm:p-8 overflow-hidden">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={mode}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              <div className="mb-6">
                <h2 className="text-xl font-semibold text-[#171717]">
                  {mode === 'signin' ? 'Sign In' : 'Create Student Account'}
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  {mode === 'signin'
                    ? 'Enter your institutional email and password to continue.'
                    : 'Register as a student. Faculty roles are assigned by administrators.'}
                </p>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 flex items-start gap-2.5"
                >
                  <svg
                    className="w-4 h-4 mt-0.5 shrink-0 text-rose-600"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  <span>{errorMessage}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'signup' && (
                  <div>
                    <label
                      htmlFor="displayName"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Full Name
                    </label>
                    <input
                      id="displayName"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your name"
                      autoComplete="name"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#171717] placeholder:text-slate-400 focus:border-[#8B3A62] focus:outline-none focus:ring-2 focus:ring-[#8B3A62]/20"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="email"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Email Address
                  </label>
                  <input
                    id="email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="student@srec.ac.in"
                    autoComplete="email"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-[#171717] placeholder:text-slate-400 focus:border-[#8B3A62] focus:outline-none focus:ring-2 focus:ring-[#8B3A62]/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="password"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'signup' ? 8 : undefined}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter password'}
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 pr-11 text-sm text-[#171717] placeholder:text-slate-400 focus:border-[#8B3A62] focus:outline-none focus:ring-2 focus:ring-[#8B3A62]/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 hover:text-[#8B3A62] focus:outline-none"
                    >
                      {showPassword ? (
                        <svg
                          className="w-4 h-4"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                          <line x1="1" y1="1" x2="23" y2="23" />
                        </svg>
                      ) : (
                        <svg
                          className="w-4 h-4"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-lg bg-[#8B3A62] hover:bg-[#732F51] disabled:opacity-60 text-white font-semibold text-sm py-2.5 transition-colors cursor-pointer"
                >
                  {submitting
                    ? mode === 'signin'
                      ? 'Signing in...'
                      : 'Creating account...'
                    : mode === 'signin'
                      ? 'Sign In'
                      : 'Create Account'}
                </button>
              </form>

              {mode === 'signin' && hasOAuth && (
                <>
                  <div className="my-5 flex items-center gap-3">
                    <div className="h-px flex-1 bg-slate-200" />
                    <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                      or continue with
                    </span>
                    <div className="h-px flex-1 bg-slate-200" />
                  </div>

                  <div className="grid grid-cols-1 gap-2.5">
                    {enabledProviders.google && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleOAuthSignIn('google')}
                        className="w-full rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium text-sm py-2.5 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#4285F4"
                            d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.27v3.1A12 12 0 0 0 12 24z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.28 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.27a12 12 0 0 0 0 10.8l4.01-3.1z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.6l4.01 3.1c.95-2.84 3.6-4.95 6.72-4.95z"
                          />
                        </svg>
                        <span>Google</span>
                      </button>
                    )}

                    {enabledProviders.github && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleOAuthSignIn('github')}
                        className="w-full rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium text-sm py-2.5 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                      >
                        <svg
                          className="w-4 h-4 fill-current"
                          viewBox="0 0 24 24"
                          aria-hidden="true"
                        >
                          <path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2.16c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.56-.29-5.25-1.28-5.25-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.16 1.18a10.9 10.9 0 0 1 5.76 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.58.23 2.75.11 3.04.74.81 1.19 1.84 1.19 3.1 0 4.43-2.69 5.41-5.26 5.69.42.36.79 1.07.79 2.15v3.19c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" />
                        </svg>
                        <span>GitHub</span>
                      </button>
                    )}
                  </div>
                </>
              )}

              <div className="mt-6 pt-5 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={toggleMode}
                  className="text-sm font-medium text-[#8B3A62] hover:underline cursor-pointer"
                >
                  {mode === 'signin'
                    ? "Don't have an account? Create Account"
                    : 'Already have an account? Sign In'}
                </button>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        <p className="text-center text-xs text-slate-500 mt-5">
          Role-based access is enforced server-side against PostgreSQL (<span className="font-mono">aura</span> schema).
        </p>
      </div>
    </main>
  )
}
