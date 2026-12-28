import { redirect } from 'next/navigation'
import { getAuraSession } from '@/lib/auth/guards'
import { getDefaultHomeForRole } from '@/lib/auth/types'

export const dynamic = 'force-dynamic'

export default async function Home() {
  const user = await getAuraSession()
  if (!user) {
    redirect('/login')
  }
  redirect(getDefaultHomeForRole(user.primaryRole))
}
