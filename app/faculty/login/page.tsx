'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase/client'

type SignInMethod = 'email' | 'google' | 'github'

function normalizeSignInMethod(method: string | null | undefined): SignInMethod {
  return method === 'google' || method === 'github' ? method : 'email'
}

function signInMethodLabel(method: string | null | undefined): string {
  const normalized = normalizeSignInMethod(method)
  return normalized === 'google' ? 'Google (Gmail)' : normalized === 'github' ? 'GitHub' : 'email'
}

function facultyAccessErrorMessage(method: string | null | undefined): string {
  return `Invalid email or user. This ${signInMethodLabel(method)} account is not authorized for the faculty portal.`
}

export default function FacultyLoginPage() {
  const router = useRouter()
  const { user, role, loading: authLoading, signInWithEmail, signUpWithEmail, signInWithOAuth } = useAuth()

  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const rejectingSessionRef = useRef(false)

  const rejectSession = useCallback(async (method: string | null | undefined) => {
    if (rejectingSessionRef.current) return
    rejectingSessionRef.current = true
    try {
      const { error } = await supabase.auth.signOut()
      if (error) {
        // Ensure the non-faculty session is cleared even if the revoke request fails.
        await supabase.auth.signOut({ scope: 'local' })
      }
    } finally {
      rejectingSessionRef.current = false
    }
    setErrorMessage(facultyAccessErrorMessage(method))
  }, [])

  // Auto-redirect only verified faculty/admin accounts.
  useEffect(() => {
    if (!authLoading && user) {
      if (role === 'faculty' || role === 'admin') {
        router.replace('/faculty/analytics')
      }
    }
  }, [authLoading, user, role, router])

  // Clear any existing non-faculty session on this page and show a method-aware alert.
  useEffect(() => {
    if (authLoading || !user || role === 'faculty' || role === 'admin') return
    void rejectSession(normalizeSignInMethod(user.app_metadata?.provider))
  }, [authLoading, user, role, rejectSession])

  // Surface role-gate rejections from OAuth callback / email sign-in.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const error = params.get('error')
    if (error === 'invalid_faculty') {
      setErrorMessage(facultyAccessErrorMessage(params.get('method')))
      window.history.replaceState({}, '', window.location.pathname)
    } else if (error === 'auth_callback_failed') {
      setErrorMessage(`${signInMethodLabel(params.get('method'))} login could not be completed. Please try again.`)
      window.history.replaceState({}, '', window.location.pathname)
    }
  }, [])

  const handleOAuth = async (provider: 'google' | 'github') => {
    try {
      setErrorMessage(null)
      setNoticeMessage(null)
      setSubmitting(true)
      const { error } = await signInWithOAuth(provider, 'faculty')
      if (error) {
        setErrorMessage(error.message || `${signInMethodLabel(provider)} login failed.`)
        setSubmitting(false)
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'An unexpected error occurred.')
      setSubmitting(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setNoticeMessage(null)

    if (mode === 'forgot') {
      if (!email) {
        setErrorMessage('Please enter your institutional email address.')
        return
      }
      setSubmitting(true)
      try {
        const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent('/reset-password')}`
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo })
        if (error) {
          setErrorMessage(error.message || 'Could not send password reset email.')
          setSubmitting(false)
          return
        }
        setNoticeMessage(
          'If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder.'
        )
        setSubmitting(false)
      } catch (err: any) {
        setErrorMessage(err?.message || 'Could not send password reset email.')
        setSubmitting(false)
      }
      return
    }

    if (!email || !password) {
      setErrorMessage('Please enter both email and password.')
      return
    }

    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters long.')
      return
    }

    setSubmitting(true)

    try {
      if (mode === 'signin') {
        const { data, error } = await signInWithEmail(email, password)
        if (error) {
          setErrorMessage('Invalid email or user. Email login failed. Please check your email and password.')
          setSubmitting(false)
          return
        }
        // SECURITY: Faculty status is granted only server-side (profiles.role).
        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', data.user.id)
          .maybeSingle()
        if (profile?.role === 'faculty' || profile?.role === 'admin') {
          router.push('/faculty/analytics')
          return
        }
        await rejectSession('email')
        setSubmitting(false)
      } else {
        const { error, data } = await signUpWithEmail(email, password, 'student')
        if (error) {
          setErrorMessage(error.message || 'Failed to create account.')
          setSubmitting(false)
          return
        }

        // Registration creates a standard student account; an administrator must promote it.
        if (data?.session) {
          await supabase.auth.signOut()
        }
        setErrorMessage(
          'Account created. Faculty access is not automatic — ask an administrator to promote your profile to faculty.'
        )
        setMode('signin')
        setSubmitting(false)
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Authentication error. Please try again.')
      setSubmitting(false)
    }
  }

  return (
    <main className="min-h-screen bg-[#F5F5F0] flex flex-col justify-center py-12 sm:px-6 lg:px-8 font-sans selection:bg-[#8B3A62]/10 selection:text-[#8B3A62]">
      {/* Brand Header */}
      <motion.div
        initial={{ opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className="sm:mx-auto sm:w-full sm:max-w-md text-center"
      >
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-[#8B3A62] text-white shadow-sm mb-4">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
            <path d="M6 12v5c3 3 9 3 12 0v-5" />
          </svg>
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#171717]">
          SynaptiQ Faculty Portal
        </h1>
        <p className="mt-2 text-sm text-slate-600 font-normal">
          {mode === 'signin'
            ? 'Sign in to access the faculty analytics console'
            : mode === 'signup'
              ? 'Create an account with your institutional email'
              : 'Enter your email to receive a secure password reset link'}
        </p>
      </motion.div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4 sm:px-0">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          className="bg-white py-8 px-6 sm:px-8 border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden"
        >
          {/* Portal Switcher */}
          <nav className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 mb-6 border border-slate-200/60" aria-label="Portal selection">
            <Link
              href="/login"
              className="py-1.5 px-3 rounded-md text-xs font-semibold text-slate-600 hover:text-slate-900 text-center transition-colors"
            >
              Student
            </Link>
            <Link
              href="/faculty/login"
              aria-current="page"
              className="py-1.5 px-3 rounded-md bg-white border border-slate-200/70 shadow-xs text-xs font-semibold text-[#8B3A62] text-center"
            >
              Faculty
            </Link>
          </nav>

          {/* Error Banner */}
          <AnimatePresence>
            {errorMessage && (
              <motion.div
                initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                animate={{ opacity: 1, height: 'auto', marginBottom: 24 }}
                exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden"
              >
                <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 flex items-start gap-3">
                  <svg className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.02" y2="16" />
                  </svg>
                  <p className="text-sm text-rose-800 leading-snug">{errorMessage}</p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Notice Banner */}
          <AnimatePresence>
            {noticeMessage && (
              <motion.div
                initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                animate={{ opacity: 1, height: 'auto', marginBottom: 24 }}
                exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden"
              >
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                  <svg className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <p className="text-sm text-emerald-800 leading-snug">{noticeMessage}</p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {mode === 'signin' && (
            <>
          {/* Social Auth Providers */}
          <div className="grid grid-cols-2 gap-3 mb-6">
            <button
              type="button"
              onClick={() => handleOAuth('google')}
              disabled={submitting}
              className="w-full inline-flex justify-center items-center gap-2.5 py-2.5 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              <span>Google</span>
            </button>

            <button
              type="button"
              onClick={() => handleOAuth('github')}
              disabled={submitting}
              className="w-full inline-flex justify-center items-center gap-2.5 py-2.5 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
            >
              <svg className="w-4 h-4 text-[#171717]" fill="currentColor" viewBox="0 0 24 24">
                <path
                  fillRule="evenodd"
                  clipRule="evenodd"
                  d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                />
              </svg>
              <span>GitHub</span>
            </button>
          </div>

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-3 text-slate-500 font-medium tracking-wider">
                Or continue with institutional email
              </span>
            </div>
          </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                Institutional Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="faculty@srec.ac.in"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#8B3A62]/20 focus:border-[#8B3A62] transition-colors"
              />
            </div>

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
                    Password
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage(null)
                        setNoticeMessage(null)
                        setMode('forgot')
                      }}
                      className="text-xs text-[#8B3A62] hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full pl-3.5 pr-11 py-2.5 rounded-lg border border-slate-200 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#8B3A62]/20 focus:border-[#8B3A62] transition-colors font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-700 transition-colors cursor-pointer focus:outline-none"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  ) : (
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>
              </div>
            )}

            <motion.button
              whileTap={{ scale: 0.985 }}
              type="submit"
              disabled={submitting}
              className="w-full mt-2 py-2.5 px-4 rounded-lg bg-[#8B3A62] hover:bg-[#722F50] text-white text-sm font-semibold transition-colors shadow-xs flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? (
                <>
                  <svg className="animate-spin h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                  </svg>
                  <span>
                    {mode === 'signin'
                      ? 'Signing in...'
                      : mode === 'signup'
                        ? 'Creating account...'
                        : 'Sending reset link...'}
                  </span>
                </>
              ) : mode === 'signin' ? (
                'Sign In'
              ) : mode === 'signup' ? (
                'Create Account'
              ) : (
                'Send Reset Link'
              )}
            </motion.button>

            <button
              type="button"
              onClick={() => {
                setErrorMessage(null)
                setNoticeMessage(null)
                setMode(mode === 'signin' ? 'signup' : 'signin')
              }}
              disabled={submitting}
              className="w-full py-2 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 hover:text-[#8B3A62] transition-colors disabled:opacity-60 cursor-pointer"
            >
              {mode === 'signin'
                ? "Don't have an account? Create Account"
                : mode === 'signup'
                  ? 'Already have an account? Sign In'
                  : 'Back to Sign In'}
            </button>
          </form>
        </motion.div>
      </div>
    </main>
  )
}
