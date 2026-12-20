'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { supabase } from '@/lib/supabase/client'

type PageStatus = 'checking' | 'ready' | 'invalid' | 'updated'

export default function ResetPasswordPage() {
  const [status, setStatus] = useState<PageStatus>('checking')
  const [userEmail, setUserEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    let active = true

    const verifyRecoverySession = async () => {
      const params = new URLSearchParams(window.location.search)
      if (params.get('error')) {
        if (active) setStatus('invalid')
        return
      }

      try {
        const { data: { user }, error } = await supabase.auth.getUser()
        if (!active) return
        if (error || !user) {
          setStatus('invalid')
          return
        }
        setUserEmail(user.email ?? '')
        setStatus('ready')
      } catch {
        if (active) setStatus('invalid')
      }
    }

    void verifyRecoverySession()
    return () => {
      active = false
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters long.')
      return
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.')
      return
    }

    setSubmitting(true)
    try {
      // Ownership is enforced by the authenticated recovery session issued
      // after the emailed verification link was exchanged for a session.
      // updateUser only applies to the currently authenticated user.
      const { error } = await supabase.auth.updateUser({ password })
      if (error) {
        setErrorMessage(error.message || 'Could not update your password. Please request a new reset link.')
        setSubmitting(false)
        return
      }
      await supabase.auth.signOut()
      setPassword('')
      setConfirmPassword('')
      setSubmitting(false)
      setStatus('updated')
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not update your password.')
      setSubmitting(false)
    }
  }

  return (
    <main className="min-h-screen bg-[#F5F5F0] flex flex-col justify-center py-12 sm:px-6 lg:px-8 font-sans selection:bg-[#8B3A62]/10 selection:text-[#8B3A62]">
      <motion.div
        initial={{ opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className="sm:mx-auto sm:w-full sm:max-w-md text-center"
      >
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-[#8B3A62] text-white shadow-sm mb-4">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="11" width="18" height="10" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#171717]">
          Reset Password
        </h1>
        <p className="mt-2 text-sm text-slate-600 font-normal">
          {status === 'checking'
            ? 'Verifying your password reset link...'
            : status === 'invalid'
              ? 'This reset link is invalid or has expired.'
              : status === 'updated'
                ? 'Your password has been updated successfully.'
                : 'Create a new password for your SynaptiQ account.'}
        </p>
      </motion.div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4 sm:px-0">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          className="bg-white py-8 px-6 sm:px-8 border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden"
        >
          {status === 'checking' && (
            <div className="py-6 flex flex-col items-center justify-center gap-3 text-slate-600">
              <svg className="animate-spin h-6 w-6 text-[#8B3A62]" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
              </svg>
              <span className="text-sm">Checking reset link...</span>
            </div>
          )}

          {status === 'invalid' && (
            <div className="space-y-5">
              <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 flex items-start gap-3">
                <svg className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.02" y2="16" />
                </svg>
                <p className="text-sm text-rose-800 leading-snug">
                  Open the latest password reset link sent to your email, or request a new link from the sign-in page.
                </p>
              </div>
              <Link
                href="/login"
                className="w-full py-2.5 px-4 rounded-lg bg-[#8B3A62] hover:bg-[#722F50] text-white text-sm font-semibold transition-colors shadow-xs flex items-center justify-center"
              >
                Back to Sign In
              </Link>
            </div>
          )}

          {status === 'ready' && (
            <form onSubmit={handleSubmit} className="space-y-4">
              {userEmail && (
                <p className="text-xs text-slate-500">
                  Resetting password for <span className="font-semibold text-slate-700">{userEmail}</span>
                </p>
              )}

              {errorMessage && (
                <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 flex items-start gap-3">
                  <svg className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.02" y2="16" />
                  </svg>
                  <p className="text-sm text-rose-800 leading-snug">{errorMessage}</p>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
                    New Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="text-xs text-[#8B3A62] hover:underline cursor-pointer"
                  >
                    {showPassword ? 'Hide passwords' : 'Show passwords'}
                  </button>
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#8B3A62]/20 focus:border-[#8B3A62] transition-colors font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                  Confirm New Password
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#8B3A62]/20 focus:border-[#8B3A62] transition-colors font-mono"
                />
                <p className="mt-1.5 text-xs text-slate-500">Use at least 8 characters.</p>
              </div>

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
                    <span>Updating password...</span>
                  </>
                ) : (
                  'Update Password'
                )}
              </motion.button>
            </form>
          )}

          {status === 'updated' && (
            <div className="space-y-5">
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <svg className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                <p className="text-sm text-emerald-800 leading-snug">
                  Password updated. Sign in with your new password to continue.
                </p>
              </div>
              <Link
                href="/login"
                className="w-full py-2.5 px-4 rounded-lg bg-[#8B3A62] hover:bg-[#722F50] text-white text-sm font-semibold transition-colors shadow-xs flex items-center justify-center"
              >
                Go to Sign In
              </Link>
            </div>
          )}
        </motion.div>
      </div>
    </main>
  )
}
