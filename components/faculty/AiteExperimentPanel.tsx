'use client'

import { useEffect, useState } from 'react'
import type { AiteKnowledgeAnalytics } from '@/lib/aite/knowledge'
import {
  AiteDiagnosisAnalytics,
  buildDiagnosisAnalytics,
  difficultyLabel,
  normalizeDiagnosis,
  normalizeInterventionHistoryEntry,
  type AiteDifficultyDiagnosis,
  type InterventionHistoryEntry,
  type AiteRuleSelection,
} from '@/lib/aite/diagnosis'

interface GroupStats {
  n: number
  rate: number
  lower: number
  upper: number
}

interface ModalityEffectRow {
  conceptId: string
  arm: string
  pulls: number
  trials: number
  successes: number
  masteryRate: number
  ciLower: number
  ciUpper: number
  avgPostScore: number
  delayedTrials: number
  delayedSuccesses: number
  delayedRetentionRate: number
  delayedCiLower: number
  delayedCiUpper: number
}

interface AiteAnalyticsPayload {
  totalOutcomes: number
  control: GroupStats
  aite: GroupStats
  allRounds: {
    control: GroupStats
    aite: GroupStats
  }
  delayed: {
    control: GroupStats
    aite: GroupStats
  }
  modalityEffects: ModalityEffectRow[]
  knowledgeTracing?: AiteKnowledgeAnalytics
  diagnosisAnalytics?: AiteDiagnosisAnalytics
  pilot: boolean
  primaryOutcomeLabel: string
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`
}

function GroupCard({
  label,
  stats,
  tone,
}: {
  label: string
  stats: GroupStats
  tone: 'neutral' | 'brand'
}) {
  const isBrand = tone === 'brand'
  return (
    <div
      className={`rounded-lg border p-4 ${
        isBrand ? 'bg-[#FFF5F8] border-rose-200' : 'bg-slate-50 border-slate-200'
      }`}
    >
      <div
        className={`text-xs font-semibold uppercase ${
          isBrand ? 'text-[#8B3A62]' : 'text-slate-500'
        }`}
      >
        {label}
      </div>
      <div
        className={`text-2xl font-bold mt-1 ${isBrand ? 'text-[#8B3A62]' : 'text-slate-800'}`}
      >
        {pct(stats.rate)} Mastery
      </div>
      <div
        className={`text-xs font-mono mt-1 ${
          isBrand ? 'text-[#8B3A62]/80' : 'text-slate-500'
        }`}
      >
        n = {stats.n} · 95% CI [{pct(stats.lower)}, {pct(stats.upper)}]
      </div>
      {stats.n < 10 && (
        <div className="text-xs text-amber-700 mt-1">
          Too few outcomes to judge reliably (pilot data).
        </div>
      )}
    </div>
  )
}

export default function AiteExperimentPanel() {
  const [analytics, setAnalytics] = useState<AiteAnalyticsPayload | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    fetch('/api/aite/analytics')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json) setAnalytics(json)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <div className="bg-white border border-slate-200/80 rounded-xl p-5 sm:p-6 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h3 className="text-base font-bold text-[#8B3A62]">
            Live AITE Experiment &amp; Modality Effectiveness (Unseen Post-Tests)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Sticky Control vs. AITE comparison from append-only `aite_events`. Primary outcome: first
            unseen post-test mastery (round 0); delayed retention is reported separately.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
            Pilot data - not confirmatory
          </span>
          <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-full bg-[#FFF5F8] text-[#8B3A62] border border-rose-200">
            {loading ? 'Loading...' : `${analytics?.totalOutcomes ?? 0} Recorded Post-Quiz Outcomes`}
          </span>
        </div>
      </div>

      {!loading && !analytics && (
        <div className="rounded-lg bg-[#FAF9F5] border border-slate-200 p-4 text-xs text-slate-600 leading-relaxed">
          No live AITE analytics loaded yet. Confirm <code className="font-mono">lib/db/schema.sql</code> has
          been applied in your Supabase SQL Editor, then reload this page.
        </div>
      )}

      {analytics && analytics.totalOutcomes === 0 && (
        <div className="rounded-lg bg-[#FAF9F5] border border-slate-200 p-4 text-xs text-slate-600 leading-relaxed">
          No live post-intervention outcomes recorded yet. Complete unseen post-intervention assessments in{' '}
          <code className="font-mono">/learn</code> to populate real pilot data here.
        </div>
      )}

      {analytics && analytics.totalOutcomes > 0 && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <GroupCard
                label="Control (Re-Watch Video) - First Post-Test"
                stats={analytics.control}
                tone="neutral"
              />
              <GroupCard
                label="AITE (Pooled Concept Bandit) - First Post-Test"
                stats={analytics.aite}
                tone="brand"
              />
            </div>

            <div className="rounded-lg border border-slate-200 p-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <div className="text-xs font-semibold text-slate-600 uppercase">
                  3-Day Delayed Retention (Unseen)
                </div>
                <div className="text-xs text-slate-500 font-mono">
                  Control n={analytics.delayed.control.n} · AITE n={analytics.delayed.aite.n}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
                <div className="text-xs text-slate-600">
                  <span className="font-semibold">Control:</span> {pct(analytics.delayed.control.rate)} retained
                  <span className="font-mono text-slate-500">
                    {' '}
                    (95% CI [{pct(analytics.delayed.control.lower)}, {pct(analytics.delayed.control.upper)}])
                  </span>
                </div>
                <div className="text-xs text-slate-600">
                  <span className="font-semibold text-[#8B3A62]">AITE:</span>{' '}
                  {pct(analytics.delayed.aite.rate)} retained
                  <span className="font-mono text-slate-500">
                    {' '}
                    (95% CI [{pct(analytics.delayed.aite.lower)}, {pct(analytics.delayed.aite.upper)}])
                  </span>
                </div>
              </div>
              {(analytics.delayed.control.n < 10 || analytics.delayed.aite.n < 10) && (
                <div className="text-xs text-amber-700 mt-2">
                  Delayed-retention sample is still very small; treat these numbers as directional only.
                </div>
              )}
            </div>

            <div className="text-xs text-slate-500">
              Across all post-test rounds (including rescue rounds): Control{' '}
              <span className="font-mono">{pct(analytics.allRounds.control.rate)}</span> (n=
              {analytics.allRounds.control.n}) vs AITE{' '}
              <span className="font-mono">{pct(analytics.allRounds.aite.rate)}</span> (n=
              {analytics.allRounds.aite.n}). Pooling rounds is shown for context only; the primary
              comparison above uses round 0.
            </div>

            {analytics.modalityEffects.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                      <th className="py-2 pr-3">Concept</th>
                      <th className="py-2 pr-3">Modality</th>
                      <th className="py-2 pr-3">Immediate n</th>
                      <th className="py-2 pr-3">Mastery Rate</th>
                      <th className="py-2 pr-3">95% Wilson CI</th>
                      <th className="py-2 pr-3">Avg Post-Score</th>
                      <th className="py-2 pr-3">Delayed n</th>
                      <th className="py-2">Delayed Retention</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.modalityEffects.map((row) => (
                      <tr
                        key={`${row.conceptId}-${row.arm}`}
                        className="border-b border-slate-100 text-slate-700"
                      >
                        <td className="py-2 pr-3 font-mono font-semibold">{row.conceptId}</td>
                        <td className="py-2 pr-3 capitalize">{row.arm.replace('_', ' ')}</td>
                        <td className="py-2 pr-3 font-mono">{row.trials}</td>
                        <td className="py-2 pr-3 font-semibold text-[#8B3A62]">
                          {pct(row.masteryRate)}
                        </td>
                        <td className="py-2 pr-3 font-mono text-slate-500">
                          [{pct(row.ciLower)}, {pct(row.ciUpper)}]
                        </td>
                        <td className="py-2 pr-3 font-mono">{pct(row.avgPostScore)}</td>
                        <td className="py-2 pr-3 font-mono">{row.delayedTrials}</td>
                        <td className="py-2 font-mono">
                          {row.delayedTrials > 0 ? (
                            <>
                              {pct(row.delayedRetentionRate)}{' '}
                              <span className="text-slate-500">
                                [{pct(row.delayedCiLower)}, {pct(row.delayedCiUpper)}]
                              </span>
                            </>
                          ) : (
                            <span className="text-slate-400">No data</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
      )}

      {analytics?.knowledgeTracing && (
        <KnowledgeTracingSection analytics={analytics.knowledgeTracing} />
      )}

      {analytics?.diagnosisAnalytics && (
        <DiagnosisHistorySection analytics={analytics.diagnosisAnalytics} />
      )}
    </div>
  )
}

function KnowledgeTracingSection({ analytics }: { analytics: AiteKnowledgeAnalytics }) {
  return (
    <div className="rounded-lg border border-slate-200 p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-[#8B3A62]">
            Knowledge Tracing (BKT-lite) &amp; Prerequisite Readiness
          </h4>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            Derived server-side from item-level quiz responses; activity completion is never treated as mastery.
            Model {analytics.modelVersion} · Trigger policy {analytics.triggerPolicyVersion}.
          </p>
        </div>
        <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-full bg-[#FFF5F8] text-[#8B3A62] border border-rose-200 self-start">
          {analytics.totalTrackedStates} Tracked Concept States
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="text-xs font-semibold uppercase text-slate-500">Learners Tracked</div>
          <div className="text-xl font-bold text-slate-800 mt-1">{analytics.learnersTracked}</div>
        </div>
        <div className="rounded-lg border border-rose-200 bg-[#FFF5F8] p-3">
          <div className="text-xs font-semibold uppercase text-[#8B3A62]">Avg Estimated Mastery</div>
          <div className="text-xl font-bold text-[#8B3A62] mt-1">{pct(analytics.avgEstimatedMastery)}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="text-xs font-semibold uppercase text-slate-500">
            At/Above {pct(analytics.masteryThreshold)} Est. Mastery
          </div>
          <div className="text-xl font-bold text-slate-800 mt-1">{pct(analytics.masteryRate)}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="text-xs font-semibold uppercase text-slate-500">
            Below {pct(analytics.prerequisiteThreshold)} Readiness
          </div>
          <div className="text-xl font-bold text-slate-800 mt-1">{pct(analytics.needsSupportRate)}</div>
        </div>
      </div>

      {analytics.concepts.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                <th className="py-2 pr-3">Concept</th>
                <th className="py-2 pr-3">Learners</th>
                <th className="py-2 pr-3">Avg Est. Mastery</th>
                <th className="py-2 pr-3">Mastery Rate</th>
                <th className="py-2 pr-3">Needs Support</th>
                <th className="py-2 pr-3">Avg Opportunities</th>
                <th className="py-2">Prerequisite Deficits</th>
              </tr>
            </thead>
            <tbody>
              {analytics.concepts.map((row) => (
                <tr key={row.conceptId} className="border-b border-slate-100 text-slate-700">
                  <td className="py-2 pr-3 font-mono font-semibold">{row.conceptId}</td>
                  <td className="py-2 pr-3 font-mono">{row.learners}</td>
                  <td className="py-2 pr-3 font-semibold text-[#8B3A62]">
                    {pct(row.avgEstimatedMastery)}
                  </td>
                  <td className="py-2 pr-3 font-mono">{pct(row.masteryRate)}</td>
                  <td className="py-2 pr-3 font-mono">{pct(row.needsSupportRate)}</td>
                  <td className="py-2 pr-3 font-mono">{row.avgOpportunities}</td>
                  <td className="py-2 font-mono">
                    {row.prerequisiteDeficitCount > 0 ? (
                      <span className="text-amber-700">{row.prerequisiteDeficitCount} learners</span>
                    ) : (
                      <span className="text-slate-400">None</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-lg bg-[#FAF9F5] border border-slate-200 p-3 text-xs text-slate-600">
          No knowledge-tracing states recorded yet. Knowledge state is created from server-graded quiz item
          responses via <code className="font-mono">aite_log_outcome</code>.
        </div>
      )}

      {analytics.prerequisiteDeficits.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <div className="text-xs font-semibold uppercase text-amber-800">
            Active Prerequisite Deficits (Below {pct(analytics.prerequisiteThreshold)} Estimated Knowledge)
          </div>
          <ul className="mt-2 space-y-1 text-xs text-amber-900">
            {analytics.prerequisiteDeficits.map((deficit) => (
              <li
                key={`${deficit.conceptId}|${deficit.prerequisiteConceptId}`}
                className="font-mono"
              >
                {deficit.conceptId} requires {deficit.prerequisiteConceptId}:{' '}
                {deficit.learnersWithDeficit} learner
                {deficit.learnersWithDeficit === 1 ? '' : 's'} need remediation
              </li>
            ))}
          </ul>
        </div>
      )}

      {analytics.prerequisiteGraph.length > 0 && (
        <div className="text-xs text-slate-500">
          Prerequisite graph:{' '}
          <span className="font-mono text-slate-600">
            {analytics.prerequisiteGraph
              .map((edge) => `${edge.conceptId} <- ${edge.prerequisiteConceptId}`)
              .join(' · ')}
          </span>
        </div>
      )}
    </div>
  )
}

function DiagnosisHistorySection({ analytics }: { analytics: AiteDiagnosisAnalytics }) {
  return (
    <div className="rounded-lg border border-slate-200 p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-[#8B3A62]">
            Difficulty Diagnosis &amp; Intervention History
          </h4>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            Deterministic diagnosis from server-recorded quiz item responses; rule-based intervention
            selection avoids repeating the previous modality. Policy {analytics.diagnosisPolicyVersion}
            · Selection {analytics.selectionPolicyVersion}.
          </p>
        </div>
        <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-full bg-[#FFF5F8] text-[#8B3A62] border border-rose-200 self-start">
          {analytics.diagnosedCount} Diagnosed · {analytics.totalDiagnoses} Tracked
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="text-xs font-semibold uppercase text-slate-500">Diagnosed Learners</div>
          <div className="text-xl font-bold text-slate-800 mt-1">{analytics.diagnosedCount}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="text-xs font-semibold uppercase text-slate-500">No Deficit</div>
          <div className="text-xl font-bold text-slate-800 mt-1">{analytics.noDeficitCount}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="text-xs font-semibold uppercase text-slate-500">Insufficient Evidence</div>
          <div className="text-xl font-bold text-slate-800 mt-1">{analytics.insufficientEvidenceCount}</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="text-xs font-semibold uppercase text-slate-500">Recorded Outcomes</div>
          <div className="text-xl font-bold text-slate-800 mt-1">{analytics.recentHistory.length}</div>
        </div>
      </div>

      {analytics.difficultyCounts.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                <th className="py-2 pr-3">Difficulty Category</th>
                <th className="py-2 pr-3">Diagnosed</th>
                <th className="py-2 pr-3">Share</th>
              </tr>
            </thead>
            <tbody>
              {analytics.difficultyCounts.map((row) => (
                <tr key={row.difficultyType} className="border-b border-slate-100 text-slate-700">
                  <td className="py-2 pr-3 font-mono font-semibold">
                    {difficultyLabel(row.difficultyType)}
                  </td>
                  <td className="py-2 pr-3 font-mono">{row.count}</td>
                  <td className="py-2 pr-3 font-mono text-slate-500">{pct(row.share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-lg bg-[#FAF9F5] border border-slate-200 p-3 text-xs text-slate-600">
          No difficulty diagnoses recorded yet. Diagnoses are created from server-graded quiz item
          responses via <code className="font-mono">aite_log_outcome</code>.
        </div>
      )}

      {analytics.interventionEffectiveness.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs mt-4">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                <th className="py-2 pr-3">Intervention</th>
                <th className="py-2 pr-3">N</th>
                <th className="py-2 pr-3">Avg Pre</th>
                <th className="py-2 pr-3">Avg Post</th>
                <th className="py-2 pr-3">Avg Change</th>
                <th className="py-2 pr-3">Mastery Rate</th>
                <th className="py-2 pr-3">Avg Time (s)</th>
              </tr>
            </thead>
            <tbody>
              {analytics.interventionEffectiveness.map((row) => (
                <tr key={row.intervention} className="border-b border-slate-100 text-slate-700">
                  <td className="py-2 pr-3 font-mono font-semibold capitalize">
                    {row.intervention.replace('_', ' ')}
                  </td>
                  <td className="py-2 pr-3 font-mono">{row.n}</td>
                  <td className="py-2 pr-3 font-mono">{pct(row.avgPreScore)}</td>
                  <td className="py-2 pr-3 font-mono">{pct(row.avgPostScore)}</td>
                  <td className="py-2 pr-3 font-mono">
                    {row.avgScoreChange >= 0 ? '+' : ''}{pct(row.avgScoreChange)}
                  </td>
                  <td className="py-2 pr-3 font-mono text-slate-500">{pct(row.masteryRate)}</td>
                  <td className="py-2 pr-3 font-mono text-slate-500">{row.avgTimeSpentSeconds}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {analytics.recentHistory.length > 0 && (
        <div className="overflow-x-auto mt-4">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                <th className="py-2 pr-3">Concept</th>
                <th className="py-2 pr-3">Intervention</th>
                <th className="py-2 pr-3">Diagnosis</th>
                <th className="py-2 pr-3">Pre Score</th>
                <th className="py-2 pr-3">Post Score</th>
                <th className="py-2 pr-3">Score Change</th>
                <th className="py-2 pr-3">Round</th>
                <th className="py-2 pr-3">Mastery</th>
              </tr>
            </thead>
            <tbody>
              {analytics.recentHistory.map((row) => (
                <tr key={String(row.id)} className="border-b border-slate-100 text-slate-700">
                  <td className="py-2 pr-3 font-mono font-semibold">{row.conceptId}</td>
                  <td className="py-2 pr-3 font-mono capitalize">{row.intervention.replace('_', ' ')}</td>
                  <td className="py-2 pr-3 font-mono text-slate-500">
                    {row.difficultyType ? difficultyLabel(row.difficultyType) : '—'}
                  </td>
                  <td className="py-2 pr-3 font-mono">
                    {row.preScore === null ? '—' : pct(row.preScore)}
                  </td>
                  <td className="py-2 pr-3 font-mono">{pct(row.postScore)}</td>
                  <td className="py-2 pr-3 font-mono">
                    {row.scoreChange === null ? '—' : row.scoreChange >= 0 ? `+${pct(row.scoreChange)}` : pct(row.scoreChange)}
                  </td>
                  <td className="py-2 pr-3 font-mono">{row.round}</td>
                  <td className="py-2 pr-3 font-mono text-slate-500">
                    {row.masteryAchieved ? 'Yes' : 'No'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="text-xs text-slate-500 leading-relaxed">
        {analytics.caveat}
      </div>
    </div>
  )
}
