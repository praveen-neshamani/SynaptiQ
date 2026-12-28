'use client'

import { useCallback, useEffect, useState } from 'react'
import type {
  FeynmanEvaluationResponse,
  ToolCatalogResponse,
  ToolCategory,
  ToolEligibilityResponse,
} from '@/lib/tools/types'
import type { AiteSelectResult } from '@/lib/aite/types'

interface InteractiveToolsPanelProps {
  conceptId: string | null
  conceptTitle?: string
  legacySimulatorUrl?: string
  legacyFlashcardsUrl?: string
  onOpenTutor: (mode?: 'chat' | 'hint') => void
  onOpenCodeLab: () => void
}

const TOOL_LABELS: Record<ToolCategory, string> = {
  simulator: 'Simulator',
  flashcards: 'Flashcards',
  ai_tutor: 'AI Tutor',
  game: 'Game-Based Learning',
  tracer: 'Execution Tracer',
  solved_example: 'Solved Examples',
  code_debug_complete: 'Code Debug & Complete',
  podcast: 'Podcast',
  text_learning: 'Text Learning',
  feynman: 'Feynman Technique',
}

function formatVetoReason(reason: string | null): string {
  if (!reason) return ''
  if (reason.startsWith('mastery_below_floor:')) {
    const pct = Math.round(Number(reason.split(':')[1] || 0) * 100)
    return `Requires mastery >= ${pct}%`
  }
  if (reason.startsWith('mastery_above_ceiling:')) {
    const pct = Math.round(Number(reason.split(':')[1] || 0) * 100)
    return `Prioritized below ${pct}% mastery`
  }
  const map: Record<string, string> = {
    missing_visual_model: 'Approved visual model pending',
    missing_flashcards_content: 'Approved flashcards pending',
    not_first_time_synthesis: 'Not for first-time synthesis (<40% unseen)',
    ai_tutor_unavailable: 'AI Tutor unavailable',
    nlp_not_ready: 'AI evaluation unavailable',
    missing_quest_content: 'Approved quest content pending',
    missing_worked_trace: 'Approved worked trace pending',
    missing_code_artifact: 'Approved code artifact pending',
    safe_execution_unavailable: 'Safe execution service not configured',
    missing_audio_asset: 'Approved audio asset pending',
    missing_text_asset: 'Approved reading passage pending',
    missing_text_questions_4_to_5: 'Requires 4–5 check questions',
    requires_audio_capability: 'Requires audio capability',
    requires_mic_capability: 'Requires microphone opt-in',
    insufficient_bandwidth: 'Requires higher bandwidth',
    veto_high_frustration: 'Paused during high frustration',
    veto_strict_exam_mode: 'Disabled in exam mode',
    veto_during_active_coding: 'Paused during active coding',
    veto_reading_fatigue: 'Paused due to reading fatigue',
    veto_repeated_bounce: 'Paused after repeated bounce',
    veto_unseen_novice: 'View concept once first',
    veto_unseen_concept: 'Study concept once first',
    veto_low_confidence_dip: 'Paused during low-confidence dip',
    cooldown_2_turns: 'Cooldown active (2 turns)',
    max_consecutive_passive_2: 'Max 2 passive activities reached',
  }
  return map[reason] || reason.replace(/_/g, ' ')
}

function ToolIcon({ category }: { category: ToolCategory }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }
  switch (category) {
    case 'simulator':
      return (
        <svg {...common}>
          <path d="M10 2v7.31M14 9.3V1.99M8.5 2h7M14 9.3a6.5 6.5 0 1 1-4 0" />
        </svg>
      )
    case 'flashcards':
      return (
        <svg {...common}>
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
        </svg>
      )
    case 'ai_tutor':
      return (
        <svg {...common}>
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      )
    case 'game':
      return (
        <svg {...common}>
          <line x1="6" y1="12" x2="10" y2="12" />
          <line x1="8" y1="10" x2="8" y2="14" />
          <circle cx="15" cy="13" r="1" />
          <circle cx="17" cy="11" r="1" />
          <rect x="2" y="6" width="20" height="12" rx="4" />
        </svg>
      )
    case 'tracer':
      return (
        <svg {...common}>
          <polyline points="4 17 10 11 4 5" />
          <line x1="12" y1="19" x2="20" y2="19" />
        </svg>
      )
    case 'solved_example':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="13" y2="17" />
        </svg>
      )
    case 'code_debug_complete':
      return (
        <svg {...common}>
          <polyline points="16 18 22 12 16 6" />
          <polyline points="8 6 2 12 8 18" />
        </svg>
      )
    case 'podcast':
      return (
        <svg {...common}>
          <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" y1="19" x2="12" y2="23" />
        </svg>
      )
    case 'text_learning':
      return (
        <svg {...common}>
          <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
          <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
        </svg>
      )
    case 'feynman':
      return (
        <svg {...common}>
          <path d="M12 2a7 7 0 0 0-7 7c0 2.38 1.19 4.47 3 5.74V17a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-2.26c1.81-1.27 3-3.36 3-5.74a7 7 0 0 0-7-7z" />
          <line x1="9" y1="21" x2="15" y2="21" />
        </svg>
      )
  }
}

export default function InteractiveToolsPanel({
  conceptId,
  conceptTitle,
  legacySimulatorUrl,
  legacyFlashcardsUrl,
  onOpenTutor,
  onOpenCodeLab,
}: InteractiveToolsPanelProps) {
  const [catalog, setCatalog] = useState<ToolCatalogResponse | null>(null)
  const [eligibility, setEligibility] = useState<ToolEligibilityResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [engineError, setEngineError] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)

  const [recommendation, setRecommendation] = useState<AiteSelectResult | null>(null)
  const [recommending, setRecommending] = useState(false)
  const [recError, setRecError] = useState<string | null>(null)

  const [showFeynman, setShowFeynman] = useState(false)
  const [feynmanText, setFeynmanText] = useState('')
  const [feynmanLoading, setFeynmanLoading] = useState(false)
  const [feynmanError, setFeynmanError] = useState<string | null>(null)
  const [feynmanResult, setFeynmanResult] = useState<FeynmanEvaluationResponse | null>(null)

  const [statusNotice, setStatusNotice] = useState<string | null>(null)

  const loadToolsAndEligibility = useCallback(async () => {
    if (!conceptId) {
      setCatalog(null)
      setEligibility(null)
      setEngineError(null)
      return
    }
    setLoading(true)
    setEngineError(null)
    try {
      const [catRes, eligRes] = await Promise.all([
        fetch('/api/v1/tools', { cache: 'no-store' }),
        fetch('/api/v1/tools/eligibility', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ conceptId }),
        }),
      ])
      if (!catRes.ok || !eligRes.ok) {
        const failed = !eligRes.ok ? eligRes : catRes
        const body = await failed.json().catch(() => ({}))
        throw new Error(
          typeof body.error === 'string'
            ? body.error
            : 'Adaptive tools service is temporarily unavailable.'
        )
      }
      const [catData, eligData] = await Promise.all([
        catRes.json() as Promise<ToolCatalogResponse>,
        eligRes.json() as Promise<ToolEligibilityResponse>,
      ])
      setCatalog(catData)
      setEligibility(eligData)
    } catch (err) {
      setEngineError(
        err instanceof Error
          ? err.message
          : 'Adaptive tools service is temporarily unavailable.'
      )
    } finally {
      setLoading(false)
    }
  }, [conceptId])

  useEffect(() => {
    setRecommendation(null)
    setRecError(null)
    setFeynmanResult(null)
    setShowFeynman(false)
    setStatusNotice(null)
    void loadToolsAndEligibility()
  }, [loadToolsAndEligibility])

  const recordToolStart = async (category: ToolCategory) => {
    if (!conceptId) return
    try {
      await fetch('/api/v1/tools/activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conceptId,
          eventType: 'tool_started',
          payload: { tool: category },
        }),
      })
    } catch {
      // Non-blocking activity log.
    }
  }

  const handleRecommendNext = async () => {
    if (!conceptId || recommending) return
    setRecommending(true)
    setRecError(null)
    try {
      const res = await fetch('/api/v1/interventions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conceptId,
          idempotencyKey: `ui-${conceptId}-${crypto.randomUUID()}`,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string'
            ? data.error
            : 'Could not select an adaptive recommendation right now.'
        )
      }
      setRecommendation(data as AiteSelectResult)
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Recommendation unavailable.')
    } finally {
      setRecommending(false)
    }
  }

  const handleLaunchTool = (category: ToolCategory) => {
    setStatusNotice(null)
    void recordToolStart(category)
    if (category === 'ai_tutor') {
      onOpenTutor('chat')
      return
    }
    if (category === 'feynman') {
      setShowFeynman(true)
      return
    }
    if (category === 'tracer' || category === 'code_debug_complete') {
      onOpenCodeLab()
      return
    }
    if (category === 'simulator' && legacySimulatorUrl) {
      window.open(legacySimulatorUrl, '_blank', 'noopener,noreferrer')
      return
    }
    if (category === 'flashcards' && legacyFlashcardsUrl) {
      window.open(legacyFlashcardsUrl, '_blank', 'noopener,noreferrer')
      return
    }
    setStatusNotice(`${TOOL_LABELS[category]} content for this concept awaits approved upload.`)
  }

  const handleFeynmanSubmit = async () => {
    if (!conceptId || !feynmanText.trim() || feynmanLoading) return
    setFeynmanLoading(true)
    setFeynmanError(null)
    try {
      const res = await fetch('/api/v1/feynman', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conceptId,
          explanation: feynmanText.trim(),
          runtimeSignals: { micCapability: true },
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string'
            ? data.error
            : 'Feynman evaluation is temporarily unavailable.'
        )
      }
      setFeynmanResult(data as FeynmanEvaluationResponse)
      void fetch('/api/v1/tools/activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conceptId,
          eventType: 'reflection_submitted',
          payload: {
            tool: 'feynman',
            verdict: data.verdict,
            clarityScore: data.clarity_score,
            accuracyScore: data.accuracy_score,
          },
        }),
      }).catch(() => {})
    } catch (err) {
      setFeynmanError(err instanceof Error ? err.message : 'Evaluation unavailable.')
    } finally {
      setFeynmanLoading(false)
    }
  }

  const entriesMap = new Map(
    (eligibility?.entries ?? []).map((e) => [e.category, e])
  )
  const recommendedArm = recommendation?.chosenArm as ToolCategory | undefined

  const orderedCategories: ToolCategory[] = catalog
    ? [...catalog.categories].sort((a, b) => {
        if (a === recommendedArm) return -1
        if (b === recommendedArm) return 1
        const aElig = entriesMap.get(a)?.is_eligible ? 1 : 0
        const bElig = entriesMap.get(b)?.is_eligible ? 1 : 0
        return bElig - aElig
      })
    : []

  const relevantCategories = orderedCategories.filter(
    (cat) => cat === recommendedArm || entriesMap.get(cat)?.is_eligible
  )
  const displayedCategories = showAll
    ? orderedCategories
    : relevantCategories.length > 0
      ? relevantCategories.slice(0, 4)
      : orderedCategories.slice(0, 3)

  return (
    <section
      className="mt-3 p-4 bg-white border-2 border-[#8B3A62] rounded-xl space-y-3"
      aria-label="Interactive learning tools"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[#8B3A62] tracking-tight">
            Interactive Learning Tools
          </h3>
          <p className="text-xs text-slate-600">
            Activity completion supports practice and never replaces assessment mastery.
          </p>
        </div>

        {conceptId && (
          <button
            type="button"
            onClick={() => void handleRecommendNext()}
            disabled={recommending}
            className="px-3 py-1.5 rounded-lg bg-[#8B3A62] hover:bg-[#6E2D4E] disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            {recommending ? 'Selecting...' : 'Recommend Next Activity'}
          </button>
        )}
      </div>

      {/* Legacy quick buttons preserved when static local assets exist */}
      {(legacySimulatorUrl || legacyFlashcardsUrl) && (
        <div className="flex flex-wrap gap-2">
          {legacySimulatorUrl && (
            <a
              href={legacySimulatorUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void recordToolStart('simulator')}
              className="flex-1 min-w-[140px] py-2.5 px-4 bg-[#8B3A62] hover:bg-[#6E2D4E] rounded-lg text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <ToolIcon category="simulator" />
              <span>Try Simulator</span>
            </a>
          )}
          {legacyFlashcardsUrl && (
            <a
              href={legacyFlashcardsUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void recordToolStart('flashcards')}
              className="flex-1 min-w-[140px] py-2.5 px-4 bg-[#8B3A62] hover:bg-[#6E2D4E] rounded-lg text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <ToolIcon category="flashcards" />
              <span>Study Flashcards</span>
            </a>
          )}
        </div>
      )}

      {/* AITE-selected highlighted recommendation */}
      {recommendation && recommendedArm && (
        <div className="p-3.5 rounded-xl bg-[#FFF5F8] border-2 border-[#8B3A62] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#8B3A62]">
                Recommended Next Activity
              </span>
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-white border border-rose-200 text-slate-700">
                {recommendation.routingMode}
              </span>
            </div>
            <div className="text-sm font-bold text-[#171717] flex items-center gap-2">
              <ToolIcon category={recommendedArm} />
              <span>{TOOL_LABELS[recommendedArm]}</span>
            </div>
            <p className="text-xs text-slate-700">{recommendation.reason}</p>
          </div>
          <button
            type="button"
            onClick={() => handleLaunchTool(recommendedArm)}
            className="px-4 py-2 rounded-lg bg-[#8B3A62] hover:bg-[#6E2D4E] text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            Launch
          </button>
        </div>
      )}

      {recError && (
        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
          <span>{recError}</span>
          <button
            type="button"
            onClick={() => void handleRecommendNext()}
            className="text-xs font-semibold underline shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Dynamic catalog + eligibility state */}
      {conceptId && loading && (
        <div className="text-xs text-slate-600 py-2">Checking eligible tools...</div>
      )}

      {conceptId && !loading && engineError && (
        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
          <span>{engineError}</span>
          <button
            type="button"
            onClick={() => void loadToolsAndEligibility()}
            className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {catalog && displayedCategories.length > 0 && (
        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {displayedCategories.map((cat) => {
              const entry = entriesMap.get(cat)
              const isRec = cat === recommendedArm
              const isEligible = entry?.is_eligible ?? false
              const reasonText =
                formatVetoReason(entry?.selection_veto_reason ?? entry?.veto_reason ?? null)
              const contract = catalog.tools.find((t) => t.category === cat)

              return (
                <div
                  key={cat}
                  className={`p-3 rounded-lg border flex flex-col justify-between gap-2 ${
                    isRec
                      ? 'border-[#8B3A62] bg-[#FFF5F8]'
                      : isEligible
                        ? 'border-slate-200 bg-[#F5F5F0]'
                        : 'border-slate-200 bg-slate-50 opacity-85'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#171717]">
                        <ToolIcon category={cat} />
                        <span>{TOOL_LABELS[cat]}</span>
                      </span>
                      <span
                        className={`text-xs font-mono px-1.5 py-0.5 rounded border ${
                          isEligible
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {isEligible ? 'Eligible' : 'Locked'}
                      </span>
                    </div>
                    {contract && (
                      <p className="text-xs text-slate-600 line-clamp-2">{contract.purpose}</p>
                    )}
                    {!isEligible && reasonText && (
                      <p className="text-xs text-amber-800 font-medium">{reasonText}</p>
                    )}
                    {isEligible && entry && !entry.eligible_for_selection && entry.selection_veto_reason && (
                      <p className="text-xs text-slate-600 font-medium">
                        {formatVetoReason(entry.selection_veto_reason)}
                      </p>
                    )}
                  </div>

                  {isEligible && (
                    <button
                      type="button"
                      onClick={() => handleLaunchTool(cat)}
                      className="self-start px-3 py-1.5 rounded-md bg-white border border-[#8B3A62]/40 hover:bg-[#8B3A62] hover:text-white text-[#8B3A62] text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Open
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="text-xs font-semibold text-[#8B3A62] hover:underline cursor-pointer"
          >
            {showAll
              ? 'Show Recommended & Eligible Only'
              : `View All Tools (${catalog.categories.length})`}
          </button>
        </div>
      )}

      {statusNotice && (
        <div className="p-2.5 rounded-lg bg-[#F5F5F0] border border-slate-200 text-xs text-slate-700">
          {statusNotice}
        </div>
      )}

      {/* Inline Feynman Technique evaluator */}
      {showFeynman && conceptId && (
        <div className="p-3.5 rounded-lg bg-[#F5F5F0] border border-[#8B3A62]/40 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-[#8B3A62] uppercase tracking-wider font-mono">
              Feynman Explanation — {conceptTitle || conceptId}
            </h4>
            <button
              type="button"
              onClick={() => setShowFeynman(false)}
              className="text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Close
            </button>
          </div>
          <textarea
            value={feynmanText}
            onChange={(e) => setFeynmanText(e.target.value)}
            maxLength={4000}
            rows={3}
            placeholder="Explain this concept in your own plain words as if teaching a classmate..."
            className="w-full p-2.5 rounded-lg border border-slate-300 bg-white text-xs text-[#171717] focus:outline-none focus:border-[#8B3A62]"
          />
          <button
            type="button"
            disabled={feynmanLoading || !feynmanText.trim()}
            onClick={() => void handleFeynmanSubmit()}
            className="px-3.5 py-2 rounded-lg bg-[#8B3A62] hover:bg-[#6E2D4E] disabled:opacity-45 text-white text-xs font-semibold cursor-pointer"
          >
            {feynmanLoading ? 'Evaluating...' : 'Evaluate Explanation'}
          </button>

          {feynmanError && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {feynmanError}
            </div>
          )}

          {feynmanResult && (
            <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-2 font-mono">
                <span className="font-bold text-[#8B3A62] uppercase">
                  Verdict: {feynmanResult.verdict.replace('_', ' ')}
                </span>
                <span>Clarity: {Math.round(feynmanResult.clarity_score * 100)}%</span>
                <span>Accuracy: {Math.round(feynmanResult.accuracy_score * 100)}%</span>
              </div>
              <p className="text-slate-800">{feynmanResult.feedback}</p>
              {feynmanResult.follow_up_question && (
                <p className="text-slate-700">
                  <strong>Follow-up:</strong> {feynmanResult.follow_up_question}
                </p>
              )}
              {feynmanResult.missing_concepts.length > 0 && (
                <p className="text-amber-800">
                  <strong>Missing:</strong> {feynmanResult.missing_concepts.join(', ')}
                </p>
              )}
              {feynmanResult.misconceptions.length > 0 && (
                <p className="text-rose-800">
                  <strong>Check:</strong> {feynmanResult.misconceptions.join(', ')}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
