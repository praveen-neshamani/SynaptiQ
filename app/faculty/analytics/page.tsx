'use client'

import { useCallback, useEffect, useState } from 'react'
import FacultyHeader from '@/components/faculty/FacultyHeader'
import AuraWorkflowBanner from '@/components/faculty/AuraWorkflowBanner'

interface AnalyticsResponse {
  selectedCourse: { id: string; code: string; title: string } | null
  filterOptions: {
    courses: Array<{ id: string; code: string; title: string }>
    chapters: Array<{ id: string; seqOrder: number; title: string }>
    concepts: Array<{ id: string; chapterId: string | null; title: string }>
    learners: Array<{ id: string; name: string }>
  }
  kpis: {
    enrolledStudents: number
    assessedLearners: number
    averageMasteryPct: number | null
    confirmedCount: number
    knowledgeGapCount: number
    dueRevisionCount: number
  }
  distribution: { below40: number; band40_69: number; band70_84: number; band85Plus: number }
  conceptMastery: Array<{
    conceptId: string
    chapterId: string | null
    chapterTitle: string | null
    title: string
    learnerCount: number
    avgMasteryPct: number | null
    below70Count: number
    confirmedCount: number
    needsRevisionCount: number
  }>
  knowledgeGaps: Array<{
    diagnosisResult: string
    targetConceptId: string
    targetConceptTitle: string
    remediationConceptId: string
    remediationConceptTitle: string
    transitionCount: number
    affectedLearners: number
    avgMasteryAtGapPct: number | null
  }>
  progressionTimeline: Array<{ date: string; avgMasteryPct: number; observations: number }>
  assessmentPerformance: Array<{
    assessmentId: string
    title: string
    category: string
    phase: string | null
    totalAttempts: number
    submittedCount: number
    avgScorePct: number | null
    skippedResponses: number
  }>
  interventions: Array<{
    armId: string
    decisionCount: number
    outcomeCount: number
    avgReward: number | null
    avgMasteryDeltaPct: number | null
    passRatePct: number | null
    avgPropensity: number | null
  }>
  revisionAdherence: Array<{
    intervalDay: number
    scheduledCount: number
    completedCount: number
    missedCount: number
    dueCount: number
    adherenceRatePct: number | null
  }>
  recentDecisions: Array<{
    id: string
    learnerName: string
    conceptTitle: string
    armId: string
    routingMode: string
    propensity: number
    outcomeType: string | null
    deltaPct: number | null
    passed: boolean | null
    createdAt: string
  }>
  generatedAt: string
}

export default function FacultyAnalyticsPage() {
  const [courseId, setCourseId] = useState('')
  const [chapterId, setChapterId] = useState('')
  const [conceptId, setConceptId] = useState('')
  const [learnerId, setLearnerId] = useState('')

  const [data, setData] = useState<AnalyticsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadAnalytics = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (courseId) params.set('courseId', courseId)
      if (chapterId) params.set('chapterId', chapterId)
      if (conceptId) params.set('conceptId', conceptId)
      if (learnerId) params.set('learnerId', learnerId)
      const res = await fetch(`/api/v1/faculty/analytics?${params.toString()}`, {
        cache: 'no-store',
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(body.error || `Request failed (${res.status}).`)
      }
      setData(body as AnalyticsResponse)
      if (!courseId && body.selectedCourse?.id) {
        setCourseId(body.selectedCourse.id)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load faculty analytics.')
    } finally {
      setLoading(false)
    }
  }, [courseId, chapterId, conceptId, learnerId])

  useEffect(() => {
    void loadAnalytics()
  }, [loadAnalytics])

  const filteredConceptOptions = (data?.filterOptions.concepts ?? []).filter(
    (c) => !chapterId || c.chapterId === chapterId
  )
  const totalDist = data
    ? data.distribution.below40 +
      data.distribution.band40_69 +
      data.distribution.band70_84 +
      data.distribution.band85Plus
    : 0

  return (
    <div
      style={{ backgroundColor: '#F5F5F0', color: '#2D2D2D' }}
      className="faculty-dashboard min-h-screen flex flex-col font-sans"
    >
      <FacultyHeader
        courses={data?.filterOptions.courses ?? []}
        selectedCourseId={courseId || data?.selectedCourse?.id || ''}
        onCourseChange={(id) => {
          setCourseId(id)
          setChapterId('')
          setConceptId('')
          setLearnerId('')
        }}
        onRefresh={() => void loadAnalytics()}
        refreshing={loading}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6 flex-1 w-full">
        <AuraWorkflowBanner />

        {/* Filter Bar */}
        <section className="bg-white border border-[#8B3A62]/25 rounded-xl p-4 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="flt-chapter" className="block text-xs font-mono text-slate-500 mb-1">
              Chapter
            </label>
            <select
              id="flt-chapter"
              value={chapterId}
              onChange={(e) => {
                setChapterId(e.target.value)
                setConceptId('')
              }}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
            >
              <option value="">All chapters</option>
              {(data?.filterOptions.chapters ?? []).map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {String(ch.seqOrder).padStart(2, '0')} · {ch.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="flt-concept" className="block text-xs font-mono text-slate-500 mb-1">
              Concept
            </label>
            <select
              id="flt-concept"
              value={conceptId}
              onChange={(e) => setConceptId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
            >
              <option value="">All concepts</option>
              {filteredConceptOptions.map((co) => (
                <option key={co.id} value={co.id}>
                  {co.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="flt-learner" className="block text-xs font-mono text-slate-500 mb-1">
              Learner
            </label>
            <select
              id="flt-learner"
              value={learnerId}
              onChange={(e) => setLearnerId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
            >
              <option value="">All enrolled learners</option>
              {(data?.filterOptions.learners ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => {
                setChapterId('')
                setConceptId('')
                setLearnerId('')
              }}
              className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-[#F5F5F0] hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        </section>

        {error && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3 text-xs text-rose-800">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadAnalytics()}
              className="px-3 py-1.5 rounded bg-white border border-rose-300 font-semibold cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {loading && !data ? (
          <div className="p-10 bg-white rounded-xl border border-slate-200 text-center text-sm text-[#8B3A62] font-medium">
            Loading live course analytics...
          </div>
        ) : data && !data.selectedCourse ? (
          <div className="p-10 bg-white rounded-xl border border-slate-200 text-center space-y-2">
            <h2 className="text-base font-bold text-[#8B3A62]">No Assigned Courses</h2>
            <p className="text-xs text-slate-600">
              Your account currently has no courses assigned in <code>aura.faculty_assignments</code>.
            </p>
          </div>
        ) : (
          data && (
            <>
              {/* Live KPI Cards */}
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border-2 border-[#8B3A62] rounded-xl p-5 shadow-xs">
                  <div className="text-xs font-mono font-semibold text-[#8B3A62] uppercase">
                    Enrolled Learners
                  </div>
                  <div className="text-3xl font-bold text-[#171717] tabular-nums mt-1">
                    {data.kpis.enrolledStudents}
                  </div>
                  <div className="text-xs text-slate-500 mt-2">
                    {data.kpis.assessedLearners} with mastery evidence
                  </div>
                </div>

                <div className="bg-white border-2 border-[#8B3A62] rounded-xl p-5 shadow-xs">
                  <div className="text-xs font-mono font-semibold text-[#8B3A62] uppercase">
                    Avg Mastery
                  </div>
                  <div className="text-3xl font-bold text-[#171717] tabular-nums mt-1">
                    {data.kpis.averageMasteryPct !== null
                      ? `${data.kpis.averageMasteryPct}%`
                      : '--'}
                  </div>
                  <div className="text-xs text-slate-500 mt-2">
                    Target threshold: 70% (confirm &gt;=85%)
                  </div>
                </div>

                <div className="bg-white border-2 border-[#8B3A62] rounded-xl p-5 shadow-xs">
                  <div className="text-xs font-mono font-semibold text-[#8B3A62] uppercase">
                    Confirmed Records
                  </div>
                  <div className="text-3xl font-bold text-[#171717] tabular-nums mt-1">
                    {data.kpis.confirmedCount}
                  </div>
                  <div className="text-xs text-slate-500 mt-2">
                    Learner-concept mastery confirmed
                  </div>
                </div>

                <div className="bg-white border-2 border-[#8B3A62] rounded-xl p-5 shadow-xs">
                  <div className="text-xs font-mono font-semibold text-[#8B3A62] uppercase">
                    Diagnosed Gaps / Due
                  </div>
                  <div className="text-3xl font-bold text-[#171717] tabular-nums mt-1">
                    {data.kpis.knowledgeGapCount}{' '}
                    <span className="text-base font-normal text-slate-500">
                      / {data.kpis.dueRevisionCount} due
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-2">
                    Confirmed prerequisite/target transitions
                  </div>
                </div>
              </section>

              {/* Concept Mastery & Distribution */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-7 bg-white border border-[#8B3A62]/25 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-rose-100 pb-3">
                    <div>
                      <h2 className="text-base font-bold text-[#8B3A62]">
                        Concept Mastery Overview
                      </h2>
                      <p className="text-xs text-slate-500">
                        Live averages against 70% target benchmark (blank = no assessments yet)
                      </p>
                    </div>
                    <span className="text-xs font-mono text-slate-500">
                      {data.conceptMastery.length} concepts
                    </span>
                  </div>

                  {data.conceptMastery.length === 0 ? (
                    <p className="text-xs text-slate-600">No concepts match the active filter.</p>
                  ) : (
                    <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                      {data.conceptMastery.map((c) => (
                        <div key={c.conceptId}>
                          <div className="flex items-center justify-between text-xs gap-2 mb-1">
                            <span className="font-semibold text-slate-800 truncate">
                              {c.title}
                            </span>
                            <span className="font-mono text-slate-600 shrink-0 tabular-nums">
                              {c.avgMasteryPct !== null ? `${c.avgMasteryPct}%` : 'No data'} · n={c.learnerCount}
                            </span>
                          </div>
                          <div className="relative w-full h-3 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="absolute top-0 bottom-0 w-0.5 bg-slate-500/70 z-10"
                              style={{ left: '70%' }}
                            />
                            {c.avgMasteryPct !== null && (
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${c.avgMasteryPct}%`,
                                  backgroundColor:
                                    c.avgMasteryPct < 40
                                      ? '#BE123C'
                                      : c.avgMasteryPct < 70
                                        ? '#D97706'
                                        : '#8B3A62',
                                }}
                              />
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="lg:col-span-5 bg-white border border-[#8B3A62]/25 rounded-xl p-5 space-y-4">
                  <div className="border-b border-rose-100 pb-3">
                    <h2 className="text-base font-bold text-[#8B3A62]">Mastery Band Distribution</h2>
                    <p className="text-xs text-slate-500">
                      Counts of learner-concept records ({totalDist} total)
                    </p>
                  </div>

                  {totalDist === 0 ? (
                    <div className="p-4 rounded-lg bg-[#F5F5F0] border border-slate-200 text-xs text-slate-700">
                      No mastery observations recorded for this filter yet.
                    </div>
                  ) : (
                    <div className="space-y-3 text-xs">
                      {[
                        { label: 'Below 40% (Foundation)', count: data.distribution.below40, color: '#BE123C' },
                        { label: '40% – 69% (Developing)', count: data.distribution.band40_69, color: '#D97706' },
                        { label: '70% – 84% (Approaching)', count: data.distribution.band70_84, color: '#3B82F6' },
                        { label: '85%+ (Confirm Eligible)', count: data.distribution.band85Plus, color: '#16A34A' },
                      ].map((band) => {
                        const pct = totalDist > 0 ? Math.round((band.count / totalDist) * 100) : 0
                        return (
                          <div key={band.label}>
                            <div className="flex justify-between font-mono mb-1">
                              <span className="text-slate-700">{band.label}</span>
                              <span className="font-semibold">
                                {band.count} ({pct}%)
                              </span>
                            </div>
                            <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${pct}%`, backgroundColor: band.color }}
                              />
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {/* Progression Timeline */}
                  <div className="pt-3 border-t border-rose-100 space-y-2">
                    <h3 className="text-sm font-bold text-[#8B3A62]">Progression Timeline</h3>
                    {data.progressionTimeline.length === 0 ? (
                      <p className="text-xs text-slate-600">
                        No historical mastery points logged yet.
                      </p>
                    ) : (
                      <div className="flex items-end gap-1.5 h-24 pt-2">
                        {data.progressionTimeline.slice(-14).map((pt) => (
                          <div
                            key={pt.date}
                            className="flex-1 flex flex-col items-center justify-end gap-1 h-full"
                            title={`${pt.date}: ${pt.avgMasteryPct}% (n=${pt.observations})`}
                          >
                            <div
                              className="w-full rounded-t bg-[#8B3A62]"
                              style={{ height: `${Math.max(6, pt.avgMasteryPct)}%` }}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              </div>

              {/* Knowledge Gaps & Assessment Performance */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-6 bg-white border border-[#8B3A62]/25 rounded-xl p-5 space-y-3">
                  <div className="border-b border-rose-100 pb-2">
                    <h2 className="text-base font-bold text-[#8B3A62]">Diagnosed Knowledge Gaps</h2>
                    <p className="text-xs text-slate-500">
                      Only verified diagnostic transitions (never inferred from a single miss)
                    </p>
                  </div>
                  {data.knowledgeGaps.length === 0 ? (
                    <p className="text-xs text-slate-600">
                      No diagnostic transitions recorded yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="font-mono text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="py-2 pr-2">Diagnosis</th>
                            <th className="py-2 pr-2">Target</th>
                            <th className="py-2 pr-2">Count</th>
                            <th className="py-2">Learners</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.knowledgeGaps.map((g, i) => (
                            <tr key={i}>
                              <td className="py-2 pr-2 font-mono">{g.diagnosisResult}</td>
                              <td className="py-2 pr-2">{g.targetConceptTitle}</td>
                              <td className="py-2 pr-2 font-mono">{g.transitionCount}</td>
                              <td className="py-2 font-mono">{g.affectedLearners}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="lg:col-span-6 bg-white border border-[#8B3A62]/25 rounded-xl p-5 space-y-3">
                  <div className="border-b border-rose-100 pb-2">
                    <h2 className="text-base font-bold text-[#8B3A62]">Assessment Performance</h2>
                    <p className="text-xs text-slate-500">
                      Real submitted attempts (skipped items tracked separately)
                    </p>
                  </div>
                  {data.assessmentPerformance.length === 0 ? (
                    <p className="text-xs text-slate-600">No assessments configured yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="font-mono text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="py-2 pr-2">Assessment</th>
                            <th className="py-2 pr-2">Category</th>
                            <th className="py-2 pr-2">Submitted</th>
                            <th className="py-2 pr-2">Avg Score</th>
                            <th className="py-2">Skipped</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.assessmentPerformance.map((a) => (
                            <tr key={a.assessmentId}>
                              <td className="py-2 pr-2 font-medium">{a.title}</td>
                              <td className="py-2 pr-2 font-mono capitalize">{a.category}</td>
                              <td className="py-2 pr-2 font-mono">
                                {a.submittedCount}/{a.totalAttempts}
                              </td>
                              <td className="py-2 pr-2 font-mono">
                                {a.avgScorePct !== null ? `${a.avgScorePct}%` : '--'}
                              </td>
                              <td className="py-2 font-mono">{a.skippedResponses}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>

              {/* Intervention Effectiveness & Revision Adherence */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <section className="lg:col-span-7 bg-white border border-[#8B3A62]/25 rounded-xl p-5 space-y-3">
                  <div className="border-b border-rose-100 pb-2">
                    <h2 className="text-base font-bold text-[#8B3A62]">
                      Intervention History &amp; Effectiveness
                    </h2>
                    <p className="text-xs text-slate-500">
                      Logged propensities and observed post-intervention rewards (AITE)
                    </p>
                  </div>
                  {data.interventions.length === 0 ? (
                    <p className="text-xs text-slate-600">
                      No AITE decisions recorded for this filter yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="font-mono text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="py-2 pr-2">Tool Arm</th>
                            <th className="py-2 pr-2">Decisions</th>
                            <th className="py-2 pr-2">Outcomes</th>
                            <th className="py-2 pr-2">Avg Delta</th>
                            <th className="py-2 pr-2">Avg Reward</th>
                            <th className="py-2">Propensity</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.interventions.map((row) => (
                            <tr key={row.armId}>
                              <td className="py-2 pr-2 font-mono font-semibold">{row.armId}</td>
                              <td className="py-2 pr-2 font-mono">{row.decisionCount}</td>
                              <td className="py-2 pr-2 font-mono">{row.outcomeCount}</td>
                              <td className="py-2 pr-2 font-mono">
                                {row.avgMasteryDeltaPct !== null
                                  ? `${row.avgMasteryDeltaPct > 0 ? '+' : ''}${row.avgMasteryDeltaPct}%`
                                  : '--'}
                              </td>
                              <td className="py-2 pr-2 font-mono">
                                {row.avgReward !== null ? row.avgReward : '--'}
                              </td>
                              <td className="py-2 font-mono">
                                {row.avgPropensity !== null ? row.avgPropensity : '--'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className="lg:col-span-5 bg-white border border-[#8B3A62]/25 rounded-xl p-5 space-y-3">
                  <div className="border-b border-rose-100 pb-2">
                    <h2 className="text-base font-bold text-[#8B3A62]">Spaced Revision Adherence</h2>
                    <p className="text-xs text-slate-500">Day 1, 3, 5, 7, and 14 schedule status</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="font-mono text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2 pr-2">Interval</th>
                          <th className="py-2 pr-2">Scheduled</th>
                          <th className="py-2 pr-2">Done</th>
                          <th className="py-2 pr-2">Due</th>
                          <th className="py-2">Adherence</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.revisionAdherence.map((r) => (
                          <tr key={r.intervalDay}>
                            <td className="py-2 pr-2 font-mono">Day {r.intervalDay}</td>
                            <td className="py-2 pr-2 font-mono">{r.scheduledCount}</td>
                            <td className="py-2 pr-2 font-mono">{r.completedCount}</td>
                            <td className="py-2 pr-2 font-mono">{r.dueCount}</td>
                            <td className="py-2 font-mono">
                              {r.adherenceRatePct !== null ? `${r.adherenceRatePct}%` : '--'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>

              {/* Recent Decision Trace */}
              {data.recentDecisions.length > 0 && (
                <section className="bg-white border border-[#8B3A62]/25 rounded-xl p-5 space-y-3">
                  <div className="border-b border-rose-100 pb-2">
                    <h2 className="text-base font-bold text-[#8B3A62]">Recent Intervention Trace</h2>
                    <p className="text-xs text-slate-500">Latest append-only AITE decision logs</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="font-mono text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="py-2 pr-2">Learner</th>
                          <th className="py-2 pr-2">Concept</th>
                          <th className="py-2 pr-2">Arm</th>
                          <th className="py-2 pr-2">Routing</th>
                          <th className="py-2 pr-2">Outcome</th>
                          <th className="py-2">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.recentDecisions.map((d) => (
                          <tr key={d.id}>
                            <td className="py-2 pr-2 font-medium">{d.learnerName}</td>
                            <td className="py-2 pr-2">{d.conceptTitle}</td>
                            <td className="py-2 pr-2 font-mono">{d.armId}</td>
                            <td className="py-2 pr-2 font-mono">{d.routingMode}</td>
                            <td className="py-2 pr-2 font-mono">
                              {d.outcomeType
                                ? `${d.outcomeType}${d.deltaPct !== null ? ` (${d.deltaPct > 0 ? '+' : ''}${d.deltaPct}%)` : ''}`
                                : 'Pending'}
                            </td>
                            <td className="py-2 font-mono">{d.createdAt.slice(0, 10)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              <footer
                style={{ borderColor: 'rgba(139, 58, 98, 0.2)' }}
                className="pt-5 pb-8 border-t text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-2"
              >
                <div>
                  <span style={{ color: '#8B3A62' }} className="font-bold">
                    AURA Platform
                  </span>{' '}
                  — Live persisted data only (no fabricated sample metrics)
                </div>
                <div className="font-mono">
                  {data.selectedCourse?.title} ({data.selectedCourse?.code}) · Updated{' '}
                  {data.generatedAt.slice(11, 19)} UTC
                </div>
              </footer>
            </>
          )
        )}
      </main>
    </div>
  )
}
