import { Suspense } from 'react'
import { getEnabledOAuthProviders } from '@/lib/auth/options'
import LoginForm from '@/components/auth/LoginForm'

export const dynamic = 'force-dynamic'

export default function LoginPage() {
  const enabledProviders = getEnabledOAuthProviders()

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F5F0] flex items-center justify-center text-sm text-[#8B3A62] font-medium">
          Loading sign-in...
        </div>
      }
    >
      <LoginForm enabledProviders={enabledProviders} />
    </Suspense>
  )
}
