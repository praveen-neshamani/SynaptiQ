import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url)
  const code = requestUrl.searchParams.get('code')
  const next = requestUrl.searchParams.get('next') ?? '/dashboard'
  const methodParam = requestUrl.searchParams.get('method')

  // Ensure robust origin resolution behind Vercel load balancers
  const forwardedHost = request.headers.get('x-forwarded-host')
  const forwardedProto = request.headers.get('x-forwarded-proto') || 'https'
  const isLocalEnv = process.env.NODE_ENV === 'development'
  const origin = isLocalEnv
    ? requestUrl.origin
    : forwardedHost
      ? `${forwardedProto}://${forwardedHost}`
      : requestUrl.origin

  if (code) {
    const cookieStore = cookies()
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://byarghndcbqsrixgrrzn.supabase.co'
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_placeholder_anon_key'

    // Capture cookies set by exchangeCodeForSession to inject into the redirect response
    const cookiesToSetOnResponse: Array<{ name: string; value: string; options: any }> = []

    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            try {
              cookieStore.set(name, value, options)
            } catch {
              // ignore if server context
            }
            cookiesToSetOnResponse.push({ name, value, options })
          })
        },
      },
    })

    const { error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error) {
      const { data: { user } } = await supabase.auth.getUser()
      // SECURITY: Read role from the protected profiles table. Never self-promote from the URL.
      let role = 'student'
      if (user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .maybeSingle()
        if (profile?.role === 'faculty' || profile?.role === 'admin') {
          role = profile.role
        }
      }

      // A student account must not enter the faculty console, whether the
      // sign-in method was email, Google, or GitHub. Clear the session and
      // return to the faculty login with a method-specific alert.
      if (role === 'student' && next.startsWith('/faculty')) {
        const provider = user?.app_metadata?.provider
        const signInMethod =
          provider === 'google' || provider === 'github'
            ? provider
            : methodParam === 'google' || methodParam === 'github'
              ? methodParam
              : 'email'

        const { error: signOutError } = await supabase.auth.signOut()
        if (signOutError) {
          // Ensure the rejected non-faculty session is cleared even if the revoke request fails.
          await supabase.auth.signOut({ scope: 'local' })
        }

        const invalidUrl = new URL('/faculty/login', origin)
        invalidUrl.searchParams.set('error', 'invalid_faculty')
        invalidUrl.searchParams.set('method', signInMethod)

        const response = NextResponse.redirect(invalidUrl)
        cookiesToSetOnResponse.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options)
        })
        return response
      }

      // Decide destination based on verified role and requested path
      let destination = next
      if ((role === 'faculty' || role === 'admin') && next === '/dashboard') {
        destination = '/faculty/analytics'
      }

      const cleanDestination = destination.startsWith('/') ? destination : `/${destination}`
      const redirectUrl = new URL(cleanDestination, origin)

      // Create the 303/307 redirect response
      const response = NextResponse.redirect(redirectUrl)

      // CRITICAL: Explicitly set every auth cookie onto the redirect response!
      // In Next.js App Router, NextResponse.redirect does not inherit cookies().set() automatically.
      cookiesToSetOnResponse.forEach(({ name, value, options }) => {
        response.cookies.set(name, value, options)
      })

      return response
    }
  }

  // Return the user to login (or reset flow) with error indicator if exchange failed
  if (next === '/reset-password') {
    return NextResponse.redirect(new URL('/reset-password?error=invalid_link', origin))
  }

  const failureUrl = new URL(next.startsWith('/faculty') ? '/faculty/login' : '/login', origin)
  failureUrl.searchParams.set('error', 'auth_callback_failed')
  if (next.startsWith('/faculty')) {
    failureUrl.searchParams.set(
      'method',
      methodParam === 'google' || methodParam === 'github' ? methodParam : 'email'
    )
  }
  return NextResponse.redirect(failureUrl)
}
