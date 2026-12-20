import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function GET() {
  try {
    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ dueChecks: [] })
    }

    const { data, error } = await supabase
      .from('concept_mastery')
      .select('concept_id, course_id, current_mastery, delayed_due_at')
      .eq('user_id', user.id)
      .not('delayed_due_at', 'is', null)
      .lte('delayed_due_at', new Date().toISOString())
      .order('delayed_due_at', { ascending: true })

    if (error || !data) {
      return NextResponse.json({ dueChecks: [] })
    }

    return NextResponse.json({ dueChecks: data })
  } catch {
    return NextResponse.json({ dueChecks: [] })
  }
}
