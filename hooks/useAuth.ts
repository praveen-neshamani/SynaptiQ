'use client'

import { useEffect, useState, useCallback } from 'react'
import { User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'

export interface UserProfile {
  id: string
  email: string
  displayName?: string
  avatarUrl?: string
  role: 'student' | 'faculty' | 'admin'
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [profileRole, setProfileRole] = useState<'student' | 'faculty' | 'admin'>('student')
  const [profileLoading, setProfileLoading] = useState<boolean>(true)
  const router = useRouter()

  const refreshUser = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      setUser(user)
    } catch {
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Initial fetch
    refreshUser()

    // Listen to Supabase auth state changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      setLoading(false)
    })

    return () => {
      subscription.unsubscribe()
    }
  }, [refreshUser])

  // SECURITY: Role is read from the protected profiles table, not from user-editable metadata.
  useEffect(() => {
    let active = true
    if (!user) {
      setProfileRole('student')
      setProfileLoading(false)
      return
    }
    setProfileLoading(true)
    void (async () => {
      try {
        const { data } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .maybeSingle()
        if (!active) return
        const dbRole = data?.role
        setProfileRole(dbRole === 'faculty' || dbRole === 'admin' ? dbRole : 'student')
      } catch {
        if (!active) return
        setProfileRole('student')
      } finally {
        if (active) setProfileLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [user])

  const userRole = profileRole
  const displayName = user?.user_metadata?.full_name || user?.user_metadata?.name || (user?.email ? user.email.split('@')[0] : '')

  const signOut = async () => {
    await supabase.auth.signOut()
    setUser(null)
    router.push('/login')
  }

  const signInWithEmail = async (email: string, password: string) => {
    return await supabase.auth.signInWithPassword({
      email,
      password,
    })
  }

  const signUpWithEmail = async (
    email: string,
    password: string,
    _role: 'student' | 'faculty' = 'student',
    fullName?: string
  ) => {
    // Role is intentionally NOT sent: new profiles always start as 'student' server-side.
    return await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName || email.split('@')[0],
        },
      },
    })
  }

  const signInWithOAuth = async (provider: 'google' | 'github', role: 'student' | 'faculty' = 'student') => {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    const nextDestination = role === 'faculty' ? '/faculty/analytics' : '/dashboard'
    
    return await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(nextDestination)}&method=${provider}`,
        queryParams: {
          access_type: 'offline',
          prompt: 'consent',
        },
      },
    })
  }

  return {
    user,
    role: userRole,
    displayName,
    loading: loading || profileLoading,
    signOut,
    signInWithEmail,
    signUpWithEmail,
    signInWithOAuth,
    refreshUser,
  }
}
