'use client'

import { useCallback, useEffect, useState } from 'react'
import type { AssessmentSummary, SanitizedQuestion } from '@/lib/assessment/types'

interface ConceptAssessmentCardProps {
  courseId: string
  conceptId: string
  onMasteryUpdated?: () => void
}

export default function ConceptAssessmentCard({
  courseId,
  conceptId,
  onMasteryUpdated,
}: ConceptAssessmentCardProps) {
  const [assessments, setAssessments] = useState<AssessmentSummary[]>([])
  const [loadingList, setLoadingList] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  const [activeAssessment, setActiveAssessment] = useState<AssessmentSummary | null>(null)
  const [attemptId, setAttemptId] = useState<string | null>(null)
  const [questions, setQuestions] = useState<SanitizedQuestion[]>([])
  const [qIndex, setQIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [selectedMulti, setSelectedMulti] = useState<number[]>([])
  const [confidence, setConfidence] = useState<number>(0.6)
  const [startedAt, setStartedAt] = useState<number>(Date.now())
  const [submitting, setSubmitting] = useState(false)
  const [savedIds, setSavedIds] = useState<string[]>([])
  const [feedback, setFeedback] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [summary, setSummary] = useState<{
    score: number | null
    answeredCount: number
    skippedCount: number
    masteryNote: string
  } | null>(null)

  const loadList = useCallback(async () => {
    setLoadingList(true)
    setListError(null)
    try {
      const res = await fetch(`/api/v1/assessments?courseId=${encodeURIComponent(courseId)}`, {
        cache: 'no-store',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to load assessments.')
      setAssessments((data.assessments ?? []) as AssessmentSummary[])
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Unable to load assessments.')
    } finally {
      setLoadingList(false)
    }
  }, [courseId])

  useEffect(() => {
    setActiveAssessment(null)
    setAttemptId(null)
    setQuestions([])
    setSummary(null)
    setError(null)
    void loadList()
  }, [conceptId, loadList])

  const startAssessment = async (item: AssessmentSummary) => {
    setError(null)
    setFeedback(null)
    setSummary(null)
    setSavedIds([])
    try {
      const [detailRes, attRes] = await Promise.all([
        fetch(`/api/v1/assessments/${encodeURIComponent(item.id)}`, { cache: 'no-store' }),
        fetch(`/api/v1/assessments/${encodeURIComponent(item.id)}/attempts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ conceptId }),
        }),
      ])
      const detail = await detailRes.json().catch(() => ({}))
      const att = await attRes.json().catch(() => ({}))
      if (!detailRes.ok) throw new Error(detail.error || 'Unable to load questions.')
      if (!attRes.ok) throw new Error(att.error || 'Unable to start attempt.')

      const qList = (detail.questions ?? []) as SanitizedQuestion[]
      const mapped = qList.filter(
        (q) => q.concepts.length === 0 || q.concepts.some((c) => c.conceptId === conceptId)
      )
      setActiveAssessment(item)
      setAttemptId(att.attempt?.id ?? null)
      setQuestions(mapped.length > 0 ? mapped : qList)
      setQIndex(0)
      setSelected(null)
      setSelectedMulti([])
      setConfidence(0.6)
      setStartedAt(Date.now())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start assessment.')
    }
  }

  const toggleMultiOption = (idx: number) => {
    setSelectedMulti((prev) =>
      prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx].sort((a, b) => a - b)
    )
  }

  const submitCurrent = async (status: 'answered' | 'skipped') => {
    const q = questions[qIndex]
    if (!q || !attemptId || submitting) return
    const hasOptions = Array.isArray(q.options) && q.options.length > 0
    if (status === 'answered' && hasOptions) {
      if (q.itemFormat === 'multi_select' && selectedMulti.length === 0) {
        setError('Select at least one option or click Skip Question.')
        return
      }
      if (q.itemFormat !== 'multi_select' && selected === null) {
        setError('Select an option or click Skip Question.')
        return
      }
    }

    setSubmitting(true)
    setError(null)
    setFeedback(null)

    const submittedAnswer =
      status === 'skipped'
        ? null
        : q.itemFormat === 'multi_select'
          ? { indices: selectedMulti }
          : q.itemFormat === 'true_false'
            ? { index: selected }
            : { index: selected }

    try {
      const res = await fetch('/api/v1/submissions/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attemptId,
          questionId: q.id,
          status,
          submittedAnswer,
          confidencePre: q.promptConfidence && status === 'answered' ? confidence : null,
          responseTimeMs: Math.max(100, Date.now() - startedAt),
          idempotencyKey: `resp-${attemptId}-${q.id}`,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Failed to save response.')

      const responseId = data.response?.id as string | undefined
      const nextSaved = responseId ? [...savedIds, responseId] : savedIds
      setSavedIds(nextSaved)
      setFeedback(
        status === 'skipped'
          ? 'Skipped question recorded separately (does not reduce mastery).'
          : 'Response saved securely.'
      )

      if (qIndex < questions.length - 1) {
        setQIndex((i) => i + 1)
        setSelected(null)
        setSelectedMulti([])
        setStartedAt(Date.now())
        return
      }

      // Finalize attempt first (persisted regardless of FastAPI availability).
      const finRes = await fetch(
        `/api/v1/assessments/attempts/${encodeURIComponent(attemptId)}/submit`,
        { method: 'POST' }
      )
      const fin = await finRes.json().catch(() => ({}))
      if (!finRes.ok) throw new Error(fin.error || 'Failed to finalize attempt.')

      let masteryNote = 'Responses persisted. Mastery update is pending.'
      if (nextSaved.length > 0) {
        let okCount = 0
        let engineDown = false
        for (const rId of nextSaved) {
          const mRes = await fetch('/api/v1/mastery/recompute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ responseId: rId }),
          })
          if (mRes.ok) okCount += 1
          else if (mRes.status === 503) engineDown = true
        }
        masteryNote = engineDown
          ? 'Attempt saved in PostgreSQL. Mastery service is temporarily unavailable; recompute later without data loss.'
          : `Mastery recomputed from ${okCount} saved response(s).`
        if (okCount > 0) onMasteryUpdated?.()
      }

      const rawScore = fin.summary?.score ?? fin.attempt?.score
      setSummary({
        score: typeof rawScore === 'number' ? rawScore : null,
        answeredCount: Number(fin.summary?.answeredCount ?? fin.attempt?.answered_count ?? 0),
        skippedCount: Number(fin.summary?.skippedCount ?? fin.attempt?.skipped_count ?? 0),
        masteryNote,
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission error.')
    } finally {
      setSubmitting(false)
    }
  }

  const currentQ = questions[qIndex]
  const showConfidence = Boolean(currentQ?.promptConfidence)

  return (
    <section className="p-4 bg-white border-2 border-[#8B3A62] rounded-xl space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#8B3A62]">Assessments &amp; Probes</h3>
          <p className="text-xs text-slate-600">
            Submissions persist before grading. Skipping never counts as incorrect.
          </p>
        </div>
        {activeAssessment && (
          <button
            type="button"
            onClick={() => {
              setActiveAssessment(null)
              setAttemptId(null)
              setQuestions([])
              setSummary(null)
            }}
            className="text-xs font-semibold text-[#8B3A62] hover:underline cursor-pointer"
          >
            All Assessments
          </button>
        )}
      </div>

      {error && (
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {error}
        </div>
      )}

      {feedback && !summary && (
        <div className="p-2 rounded-lg bg-[#F5F5F0] border border-slate-200 text-xs text-slate-700">
          {feedback}
        </div>
      )}

      {!activeAssessment ? (
        loadingList ? (
          <p className="text-xs text-slate-600">Loading approved assessments...</p>
        ) : listError ? (
          <div className="flex items-center justify-between gap-2 text-xs text-rose-700">
            <span>{listError}</span>
            <button
              type="button"
              onClick={() => void loadList()}
              className="font-semibold underline cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : assessments.length === 0 ? (
          <p className="text-xs text-slate-600">No approved assessments available yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {assessments.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-lg bg-[#F5F5F0] border border-slate-200 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#171717] truncate">{item.title}</div>
                  <div className="text-xs font-mono text-slate-600 capitalize">
                    {item.category} · {item.questionCount} Q
                    {item.phase ? ` · ${item.phase}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void startAssessment(item)}
                  className="px-3 py-1.5 rounded-md bg-[#8B3A62] hover:bg-[#6E2D4E] text-white text-xs font-semibold shrink-0 cursor-pointer"
                >
                  Start
                </button>
              </div>
            ))}
          </div>
        )
      ) : summary ? (
        <div className="p-4 rounded-lg bg-[#F5F5F0] border border-[#8B3A62]/30 space-y-2 text-xs">
          <div className="text-sm font-bold text-[#8B3A62]">Attempt Submitted</div>
          <div className="font-mono text-slate-900 font-semibold flex flex-wrap gap-3">
            {summary.score !== null && <span>Score: {Math.round(summary.score * 100)}%</span>}
            <span>Answered: {summary.answeredCount}</span>
            <span>Skipped: {summary.skippedCount}</span>
          </div>
          <p className="text-slate-700">{summary.masteryNote}</p>
        </div>
      ) : currentQ ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs font-mono text-slate-600">
            <span>
              Question {qIndex + 1} / {questions.length}
            </span>
            <span className="capitalize">
              {currentQ.difficulty} · {currentQ.itemFormat.replace('_', ' ')}
            </span>
          </div>
          <p className="text-sm font-semibold text-[#171717] leading-snug">{currentQ.prompt}</p>

          {Array.isArray(currentQ.options) && currentQ.options.length > 0 ? (
            <div className="space-y-2">
              {currentQ.options.map((opt, idx) => {
                const active =
                  currentQ.itemFormat === 'multi_select'
                    ? selectedMulti.includes(idx)
                    : selected === idx
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      currentQ.itemFormat === 'multi_select'
                        ? toggleMultiOption(idx)
                        : setSelected(idx)
                    }
                    className={`w-full text-left px-3 py-2.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#8B3A62] border-[#8B3A62] text-white font-semibold'
                        : 'bg-[#F5F5F0] border-slate-200 text-[#171717] hover:border-[#8B3A62]'
                    }`}
                  >
                    {String.fromCharCode(65 + idx)}. {opt}
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-600">
              Use the Code Lab tab for programming submissions or skip to continue.
            </p>
          )}

          {showConfidence && (
            <div className="p-2.5 rounded-lg bg-[#F5F5F0] border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <label htmlFor="conf-slider" className="text-slate-700 font-medium">
                Pre-submit confidence (for diagnosis only):
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="conf-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={10}
                  value={Math.round(confidence * 100)}
                  onChange={(e) => setConfidence(Number(e.target.value) / 100)}
                  className="accent-[#8B3A62]"
                />
                <span className="font-mono font-semibold text-[#8B3A62] w-10 text-right tabular-nums">
                  {Math.round(confidence * 100)}%
                </span>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitCurrent('answered')}
              className="px-4 py-2 rounded-lg bg-[#8B3A62] hover:bg-[#6E2D4E] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {submitting
                ? 'Saving...'
                : qIndex < questions.length - 1
                  ? 'Save & Next'
                  : 'Save & Submit'}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitCurrent('skipped')}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Skip Question
            </button>
          </div>
        </div>
      ) : (
        <p className="text-xs text-slate-600">No questions mapped to this assessment yet.</p>
      )}
    </section>
  )
}
