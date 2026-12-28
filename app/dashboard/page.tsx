'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSession, signOut } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import CodeLabWorkspace from '@/components/CodeLabWorkspace'
import ScholarSettingsWorkspace from '@/components/ScholarSettingsWorkspace'

interface CoursePayload {
  course: {
    id: string
    code: string
    title: string
    description: string | null
    chapterCount?: number
    conceptCount?: number
  } | null
  chapters: Array<{ id: string; seqOrder: number; title: string; description: string | null }>
  concepts: Array<{
    id: string
    chapterId: string | null
    title: string
    description: string | null
    conceptIsCode: boolean
  }>
  approvedResourceCounts: Record<string, number>
}

interface MasteryRow {
  concept_id: string
  mastery_prob: number
  status: string
  evidence_count: number
  updated_at: string
}

interface RevisionRow {
  id: string
  concept_id: string
  interval_day: number
  due_at: string
  status: string
}

interface AssessmentRow {
  id: string
  title: string
  category: string
  phase: string | null
  questionCount: number
}

function statusBadgeClasses(status: string): string {
  switch (status) {
    case 'confirmed':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200'
    case 'eligible_for_confirmation':
      return 'bg-sky-50 text-sky-800 border-sky-200'
    case 'needs_revision':
      return 'bg-amber-50 text-amber-800 border-amber-200'
    case 'in_progress':
      return 'bg-[#FFF5F8] text-[#8B3A62] border-rose-200'
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200'
  }
}

export default function StudentDashboard() {
  const { data: session, status } = useSession()
  const router = useRouter()

  const [activeTab, setActiveTab] = useState<'cockpit' | 'codelab' | 'settings'>('cockpit')
  const [selectedLabId, setSelectedLabId] = useState<string>('avl-rotation')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [curriculum, setCurriculum] = useState<CoursePayload | null>(null)
  const [masteryRows, setMasteryRows] = useState<MasteryRow[]>([])
  const [revisions, setRevisions] = useState<RevisionRow[]>([])
  const [dueCount, setDueCount] = useState(0)
  const [assessments, setAssessments] = useState<AssessmentRow[]>([])

  const email = session?.user?.email || ''
  const studentDisplayName = session?.user?.name || (email ? email.split('@')[0] : 'Student')

  const loadDashboardData = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [cRes, mRes, rRes, aRes] = await Promise.all([
        fetch('/api/v1/courses/dsa-101', { cache: 'no-store' }),
        fetch('/api/v1/mastery', { cache: 'no-store' }),
        fetch('/api/v1/revisions', { cache: 'no-store' }),
        fetch('/api/v1/assessments?courseId=dsa-101', { cache: 'no-store' }),
      ])

      if (!cRes.ok) {
        const body = await cRes.json().catch(() => ({}))
        throw new Error(body.error || 'Unable to load course data.')
      }

      const [cData, mData, rData, aData] = await Promise.all([
        cRes.json() as Promise<CoursePayload>,
        mRes.ok ? mRes.json() : Promise.resolve({ mastery: [] }),
        rRes.ok ? rRes.json() : Promise.resolve({ dueCount: 0, revisions: [] }),
        aRes.ok ? aRes.json() : Promise.resolve({ assessments: [] }),
      ])

      setCurriculum(cData)
      setMasteryRows((mData.mastery ?? []) as MasteryRow[])
      setRevisions((rData.revisions ?? []) as RevisionRow[])
      setDueCount(Number(rData.dueCount ?? 0))
      setAssessments((aData.assessments ?? []) as AssessmentRow[])
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load learner data.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (status === 'authenticated') {
      void loadDashboardData()
    }
  }, [status, loadDashboardData])

  const masteryByConcept = useMemo(
    () => new Map(masteryRows.map((m) => [m.concept_id, m])),
    [masteryRows]
  )

  const avgMasteryPct = useMemo(() => {
    if (masteryRows.length === 0) return null
    const total = masteryRows.reduce((sum, r) => sum + Number(r.mastery_prob), 0)
    return Math.round((total / masteryRows.length) * 1000) / 10
  }, [masteryRows])

  const confirmedCount = useMemo(
    () => masteryRows.filter((r) => r.status === 'confirmed').length,
    [masteryRows]
  )

  const filteredChapters = useMemo(() => {
    const chapters = curriculum?.chapters ?? []
    const concepts = curriculum?.concepts ?? []
    const q = searchQuery.trim().toLowerCase()
    if (!q) return chapters
    return chapters.filter((ch) => {
      if (ch.title.toLowerCase().includes(q)) return true
      return concepts.some(
        (co) => co.chapterId === ch.id && co.title.toLowerCase().includes(q)
      )
    })
  }, [curriculum, searchQuery])

  const firstConceptForChapter = (chapterId: string) =>
    curriculum?.concepts.find((c) => c.chapterId === chapterId) ?? null

  const chapterMasteryAvg = (chapterId: string): number | null => {
    const chConcepts = (curriculum?.concepts ?? []).filter((c) => c.chapterId === chapterId)
    const scored = chConcepts
      .map((c) => masteryByConcept.get(c.id))
      .filter((m): m is MasteryRow => Boolean(m))
    if (scored.length === 0) return null
    return Math.round(
      (scored.reduce((sum, m) => sum + Number(m.mastery_prob), 0) / scored.length) * 100
    )
  }

  const openConcept = (conceptId: string) => {
    router.push(`/learn?course=dsa-101&concept=${encodeURIComponent(conceptId)}`)
  }

  const openLegacyTrack = (courseId: string) => {
    router.push(`/learn?course=${encodeURIComponent(courseId)}`)
  }

  const logout = async () => {
    await signOut({ callbackUrl: '/login' })
  }

  if (status === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F5F0]">
        <div className="flex items-center gap-3 text-[#8B3A62] font-semibold text-base">
          <svg className="animate-spin h-5 w-5 text-[#8B3A62]" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
          </svg>
          <span>Loading SynaptiQ Learner Cockpit...</span>
        </div>
      </div>
    )
  }

  const conceptTitleMap = new Map((curriculum?.concepts ?? []).map((c) => [c.id, c.title]))
  const resumeTarget =
    masteryRows[0]?.concept_id || curriculum?.concepts[0]?.id || 'arr-memory-indexing'

  return (
    <div className="min-h-screen bg-[#F5F5F0] text-[#171717] flex flex-col md:flex-row font-sans">
      {/* ── Left Sidebar Navigation ── */}
      <aside
        className={`
        fixed inset-y-0 left-0 z-40 w-64 bg-[#FFFFFF] border-r border-slate-200/80 flex flex-col justify-between
        transform transition-transform duration-200 ease-in-out
        ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
      `}
      >
        <div className="p-5 flex-1 overflow-y-auto">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-8 h-8 rounded-lg bg-[#8B3A62] flex items-center justify-center text-white shadow-xs">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
              </svg>
            </div>
            <div>
              <div className="font-bold text-base tracking-tight text-[#171717]">SynaptiQ</div>
              <div className="text-xs uppercase tracking-wider text-slate-500 font-semibold font-mono">
                PROJECT AURA
              </div>
            </div>
          </div>

          <div className="mb-6 p-3 rounded-lg bg-[#FFF5F8] border border-rose-200/60 flex items-center gap-3">
            <div className="w-8 h-8 rounded-md bg-[#8B3A62] text-white flex items-center justify-center shrink-0">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 2L2 7l10 5 10-5-10-5z" />
                <path d="M2 17l10 5 10-5" />
                <path d="M2 12l10 5 10-5" />
              </svg>
            </div>
            <div className="overflow-hidden">
              <div className="text-xs font-bold text-[#8B3A62] truncate">
                {curriculum?.course?.code || 'DSA-101'}
              </div>
              <div className="text-xs font-mono text-slate-600 truncate">
                Student Workspace
              </div>
            </div>
          </div>

          <div className="mb-6">
            <div className="text-xs uppercase font-semibold text-slate-500 tracking-wider px-3 mb-2 font-mono">
              LEARNING
            </div>
            <nav className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('cockpit')
                  setMobileMenuOpen(false)
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === 'cockpit'
                    ? 'bg-[#8B3A62] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <line x1="3" y1="9" x2="21" y2="9" />
                  <line x1="9" y1="21" x2="9" y2="9" />
                </svg>
                <span>Learner Cockpit</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('codelab')
                  setMobileMenuOpen(false)
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === 'codelab'
                    ? 'bg-[#8B3A62] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="16 18 22 12 16 6" />
                  <polyline points="8 6 2 12 8 18" />
                </svg>
                <span>Code Lab</span>
                <span
                  className={`ml-auto text-xs font-mono px-1.5 py-0.5 rounded ${
                    activeTab === 'codelab'
                      ? 'bg-white/20 text-white font-semibold'
                      : 'bg-[#FFF5F8] text-[#8B3A62] font-bold border border-rose-200/60'
                  }`}
                >
                  IDE
                </span>
              </button>

              <button
                type="button"
                onClick={() => openConcept(resumeTarget)}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                  <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                </svg>
                <span>Curriculum & Workspace</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('cockpit')
                  setMobileMenuOpen(false)
                  setTimeout(() => {
                    document
                      .getElementById('student-progress-analytics')
                      ?.scrollIntoView({ behavior: 'smooth' })
                  }, 50)
                }}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="18" y1="20" x2="18" y2="10" />
                  <line x1="12" y1="20" x2="12" y2="4" />
                  <line x1="6" y1="20" x2="6" y2="14" />
                </svg>
                <span>Concept Mastery</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('cockpit')
                  setMobileMenuOpen(false)
                  setTimeout(() => {
                    document
                      .getElementById('revision-schedule-section')
                      ?.scrollIntoView({ behavior: 'smooth' })
                  }, 50)
                }}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <line x1="16" y1="2" x2="16" y2="6" />
                  <line x1="8" y1="2" x2="8" y2="6" />
                  <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
                <span>Revision Schedule</span>
              </button>
            </nav>
          </div>

          <div>
            <div className="text-xs uppercase font-semibold text-slate-500 tracking-wider px-3 mb-2 font-mono">
              ACCOUNT
            </div>
            <nav className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('settings')
                  setMobileMenuOpen(false)
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === 'settings'
                    ? 'bg-[#8B3A62] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
                <span>Settings</span>
              </button>

              <button
                type="button"
                onClick={() => void logout()}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                  <polyline points="16 17 21 12 16 7" />
                  <line x1="21" y1="12" x2="9" y2="12" />
                </svg>
                <span>Sign Out</span>
              </button>
            </nav>
          </div>
        </div>

        <div className="p-4 border-t border-slate-200/80">
          <div className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/70 text-slate-600 font-mono">
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full ${
                  loadError ? 'bg-rose-500' : 'bg-emerald-500'
                }`}
              />
              <span>{loadError ? 'Sync Error' : 'Connected'}</span>
            </div>
            <span className="text-slate-500">{curriculum?.chapters.length ?? 0} ch</span>
          </div>
        </div>
      </aside>

      {/* ── Main Content ── */}
      <div className="flex-1 md:ml-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-[#FFFFFF] border-b border-slate-200/80 px-4 sm:px-8 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            aria-label="Toggle Navigation Menu"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>

          <div className="flex-1 max-w-md relative hidden sm:block">
            <svg className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search DSA chapters or concepts..."
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200/80 rounded-lg text-xs placeholder:text-slate-400 focus:outline-none focus:border-[#8B3A62] focus:bg-white transition-colors"
            />
          </div>

          <div className="flex items-center gap-3 ml-auto">
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="flex items-center gap-3 pl-2 sm:border-l sm:border-slate-200 hover:opacity-80 transition-opacity text-left cursor-pointer"
              title="Open Scholar Settings"
            >
              <div className="w-8 h-8 rounded-full bg-[#8B3A62] text-white font-bold flex items-center justify-center text-xs shadow-xs">
                {studentDisplayName.charAt(0).toUpperCase()}
              </div>
              <div className="hidden sm:block text-left">
                <div className="text-xs font-bold text-[#171717] leading-none">
                  {studentDisplayName}
                </div>
                <div className="text-xs text-slate-500 font-medium mt-0.5">Student</div>
              </div>
            </button>
          </div>
        </header>

        <main className="p-4 sm:p-8 space-y-6 max-w-7xl w-full mx-auto">
          {activeTab === 'codelab' ? (
            <CodeLabWorkspace
              initialChallengeId={selectedLabId}
              onBackToCockpit={() => setActiveTab('cockpit')}
            />
          ) : activeTab === 'settings' ? (
            <ScholarSettingsWorkspace
              studentName={studentDisplayName}
              studentEmail={email}
              onBackToCockpit={() => setActiveTab('cockpit')}
            />
          ) : (
            <>
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-mono font-semibold text-[#8B3A62] tracking-wider mb-1">
                    {curriculum?.course?.code || 'DSA-101'} · Adaptive Learning Track
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#171717]">
                    Welcome back, {studentDisplayName.split(' ')[0]}
                  </h1>
                  <p className="text-xs text-slate-600 mt-1">
                    {curriculum?.course?.title || 'Data Structures and Algorithms'} — live mastery and spaced revision progress
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => openLegacyTrack('tree-graph-traversals')}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Interactive Demo: Trees &amp; Graphs
                  </button>
                  <button
                    type="button"
                    onClick={() => openConcept(resumeTarget)}
                    className="px-4 py-2 rounded-lg bg-[#8B3A62] hover:bg-[#6E2D4E] text-white text-xs font-semibold cursor-pointer"
                  >
                    Open Adaptive Workspace
                  </button>
                </div>
              </div>

              {loadError && (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3 text-xs text-rose-800">
                  <span>{loadError}</span>
                  <button
                    type="button"
                    onClick={() => void loadDashboardData()}
                    className="px-3 py-1 rounded bg-white border border-rose-300 font-semibold cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              )}

              {/* ── 4 Live KPI Cards ── */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-[#FFFFFF] border border-slate-200/80 rounded-xl p-5 shadow-xs">
                  <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 font-mono">
                    Chapters
                  </div>
                  <div className="text-3xl font-bold text-[#171717] tabular-nums">
                    {loading ? '--' : curriculum?.chapters.length ?? 0}
                  </div>
                  <div className="mt-3 pt-2 border-t border-slate-100 text-xs text-slate-500">
                    {loading ? 'Loading...' : `${curriculum?.concepts.length ?? 0} mapped concepts`}
                  </div>
                </div>

                <div className="bg-[#FFFFFF] border border-slate-200/80 rounded-xl p-5 shadow-xs">
                  <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 font-mono">
                    Avg Mastery
                  </div>
                  <div className="text-3xl font-bold text-[#171717] tabular-nums">
                    {loading ? '--' : avgMasteryPct !== null ? `${avgMasteryPct}%` : '--'}
                  </div>
                  <div className="mt-3 pt-2 border-t border-slate-100 text-xs text-slate-500">
                    {masteryRows.length === 0
                      ? 'Complete an assessment to begin'
                      : `${masteryRows.length} concept(s) assessed`}
                  </div>
                </div>

                <div className="bg-[#FFFFFF] border border-slate-200/80 rounded-xl p-5 shadow-xs">
                  <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 font-mono">
                    Confirmed
                  </div>
                  <div className="text-3xl font-bold text-[#171717] tabular-nums">
                    {loading ? '--' : confirmedCount}
                  </div>
                  <div className="mt-3 pt-2 border-t border-slate-100 text-xs text-slate-500">
                    Requires confirmation check (&gt;=85% + retention)
                  </div>
                </div>

                <div className="bg-[#FFFFFF] border border-slate-200/80 rounded-xl p-5 shadow-xs">
                  <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 font-mono">
                    Due Revisions
                  </div>
                  <div className="text-3xl font-bold text-[#171717] tabular-nums">
                    {loading ? '--' : dueCount}
                  </div>
                  <div className="mt-3 pt-2 border-t border-slate-100 text-xs text-slate-500">
                    Day 1 / 3 / 5 / 7 / 14 schedule
                  </div>
                </div>
              </div>

              {/* ── Primary Milestone Banner ── */}
              <div
                className="rounded-xl p-6 text-white shadow-md flex flex-col md:flex-row md:items-center justify-between gap-6"
                style={{
                  background: 'linear-gradient(135deg, #7A2E53 0%, #8B3A62 50%, #9C456E 100%)',
                }}
              >
                <div className="space-y-2 max-w-2xl">
                  <div className="text-xs font-mono font-semibold px-2.5 py-0.5 rounded bg-white/20 text-white tracking-wider uppercase inline-block">
                    {curriculum?.course?.code || 'DSA-101'} · NEXT STEP
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                    {conceptTitleMap.get(resumeTarget) || 'Start Your Adaptive DSA Track'}
                  </h2>
                  <p className="text-xs text-white/90 leading-relaxed">
                    Open the workspace to view objectives, solar knowledge graph prerequisites, approved assessments, and eligible interactive learning tools.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => openConcept(resumeTarget)}
                  className="px-5 py-2.5 rounded-lg bg-white text-[#7A2E53] hover:bg-slate-50 font-bold text-xs shadow-md transition-colors shrink-0 cursor-pointer"
                >
                  Resume Learning
                </button>
              </div>

              {/* ── 10 DSA Chapters Grid ── */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#171717]">
                    Course Chapters ({filteredChapters.length})
                  </h2>
                  <span className="text-xs font-mono text-slate-500">
                    Order does not imply prerequisite order
                  </span>
                </div>

                {loading ? (
                  <div className="p-6 bg-white rounded-xl border border-slate-200 text-xs text-slate-600">
                    Loading chapters...
                  </div>
                ) : filteredChapters.length === 0 ? (
                  <div className="p-6 bg-white rounded-xl border border-slate-200 text-xs text-slate-600">
                    No chapters match your search.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {filteredChapters.map((ch) => {
                      const entryConcept = firstConceptForChapter(ch.id)
                      const avg = chapterMasteryAvg(ch.id)
                      const chConcepts = (curriculum?.concepts ?? []).filter(
                        (c) => c.chapterId === ch.id
                      )
                      return (
                        <div
                          key={ch.id}
                          className="bg-white border border-slate-200/80 rounded-xl p-5 shadow-xs flex flex-col justify-between gap-4 hover:border-[#8B3A62]/50 transition-colors"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-mono font-semibold text-[#8B3A62]">
                                CHAPTER {String(ch.seqOrder).padStart(2, '0')}
                              </span>
                              <span className="text-xs font-mono text-slate-500">
                                {chConcepts.length} concepts
                              </span>
                            </div>
                            <h3 className="text-sm font-bold text-[#171717]">{ch.title}</h3>
                            <div className="space-y-1">
                              <div className="flex justify-between text-xs font-mono text-slate-500">
                                <span>Mastery</span>
                                <span className="font-semibold text-[#8B3A62]">
                                  {avg !== null ? `${avg}%` : 'Unassessed'}
                                </span>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[#8B3A62]"
                                  style={{ width: `${avg ?? 0}%` }}
                                />
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={!entryConcept}
                            onClick={() => entryConcept && openConcept(entryConcept.id)}
                            className="w-full py-2 rounded-lg bg-[#FFF5F8] hover:bg-[#8B3A62] text-[#8B3A62] hover:text-white border border-rose-200/80 text-xs font-semibold transition-colors disabled:opacity-45 cursor-pointer"
                          >
                            Open Chapter
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* ── Lower Grid: Concept Mastery & Revisions / Assessments ── */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-7 space-y-6">
                  <div
                    id="student-progress-analytics"
                    className="bg-white border border-slate-200/80 rounded-xl p-6 shadow-xs space-y-4"
                  >
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                      <div>
                        <h3 className="text-base font-bold text-[#171717]">Concept Mastery</h3>
                        <p className="text-xs text-slate-500">
                          Bayesian estimates computed strictly from graded assessments
                        </p>
                      </div>
                      <span className="text-xs font-mono text-slate-500 bg-slate-100 px-2.5 py-1 rounded">
                        {masteryRows.length} tracked
                      </span>
                    </div>

                    {masteryRows.length === 0 ? (
                      <div className="p-4 rounded-lg bg-[#F5F5F0] border border-slate-200 text-xs text-slate-700">
                        No mastery records yet. Open any chapter and complete a diagnostic or objective assessment to generate real estimates.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {masteryRows.map((row) => {
                          const pct = Math.round(Number(row.mastery_prob) * 100)
                          return (
                            <div key={row.concept_id}>
                              <div className="flex items-center justify-between text-xs mb-1 gap-2">
                                <button
                                  type="button"
                                  onClick={() => openConcept(row.concept_id)}
                                  className="font-semibold text-slate-800 hover:text-[#8B3A62] text-left cursor-pointer"
                                >
                                  {conceptTitleMap.get(row.concept_id) || row.concept_id}
                                </button>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                                    {pct}%
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded border text-xs font-mono uppercase ${statusBadgeClasses(
                                      row.status
                                    )}`}
                                  >
                                    {row.status.replace(/_/g, ' ')}
                                  </span>
                                </div>
                              </div>
                              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[#8B3A62]"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-5 space-y-6">
                  {/* Available Assessments */}
                  <div className="bg-white border border-slate-200/80 rounded-xl p-6 shadow-xs space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <h3 className="text-base font-bold text-[#171717]">Assessments</h3>
                      <span className="text-xs font-mono text-slate-500">
                        {assessments.length} approved
                      </span>
                    </div>
                    {assessments.length === 0 ? (
                      <p className="text-xs text-slate-600">No approved assessments found yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {assessments.slice(0, 5).map((a) => (
                          <div
                            key={a.id}
                            className="p-3 rounded-lg bg-[#F5F5F0] border border-slate-200 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-800 truncate">
                                {a.title}
                              </div>
                              <div className="text-xs font-mono text-slate-500 capitalize">
                                {a.category} · {a.questionCount} Q
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => openConcept(resumeTarget)}
                              className="px-2.5 py-1 rounded bg-[#8B3A62] text-white text-xs font-semibold shrink-0 cursor-pointer"
                            >
                              Open
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Live Spaced Revision Schedule */}
                  <div
                    id="revision-schedule-section"
                    className="bg-white border border-slate-200/80 rounded-xl p-6 shadow-xs space-y-3"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <div>
                        <h3 className="text-base font-bold text-[#171717]">
                          Spaced Revision Schedule
                        </h3>
                        <p className="text-xs text-slate-500">
                          Intervals: Day 1, 3, 5, 7, 14
                        </p>
                      </div>
                      <span className="text-xs font-mono text-[#8B3A62] font-semibold">
                        {dueCount} due
                      </span>
                    </div>

                    {revisions.length === 0 ? (
                      <p className="text-xs text-slate-600">
                        No revisions scheduled yet. Confirm a concept at &gt;=85% mastery to schedule spaced reviews.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {revisions.slice(0, 6).map((rev) => (
                          <div
                            key={rev.id}
                            className="p-2.5 rounded-lg bg-[#F5F5F0] border border-slate-200 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-800 truncate">
                                {conceptTitleMap.get(rev.concept_id) || rev.concept_id}
                              </div>
                              <div className="font-mono text-slate-500">
                                Day {rev.interval_day} · Due {rev.due_at.slice(0, 10)}
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded border font-mono capitalize shrink-0 ${
                                rev.status === 'due'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : rev.status === 'completed'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-white text-slate-600 border-slate-200'
                              }`}
                            >
                              {rev.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  )
}
