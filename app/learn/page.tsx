'use client'

import { useState, useRef, useEffect, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import AttentionTracker from '@/components/learning/AttentionTracker'
import KnowledgeGraph from '@/components/learning/KnowledgeGraph'
import CodePlayground from '@/components/learning/CodePlayground'
import VisualTracer from '@/components/learning/VisualTracer'
import AxonBuddy from '@/components/learning/AxonBuddy'
import { getCourse } from '@/lib/courses/registry'
import { CourseVideo, InterventionModality, PublicQuizQuestion, QuizPhase } from '@/lib/courses/types'
import { AiteDecision } from '@/lib/aite/types'
import {
  buildRemediation,
  normalizeKnowledgeState,
  normalizeTriggerEvaluation,
  type AiteRemediation,
  type AiteTriggerEvaluation,
  type ConceptKnowledgeState,
} from '@/lib/aite/knowledge'
import {
  difficultyLabel,
  interventionLabel,
  isInterventionModality,
  normalizeDiagnosis,
  normalizeInterventionHistoryEntry,
  type AiteDifficultyDiagnosis,
  type InterventionHistoryEntry,
} from '@/lib/aite/diagnosis'
import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { updateModuleProgress } from '@/lib/db/progress'
import { saveQuizAttempt } from '@/lib/db/quizzes'

// ─────────────────────────────────────────────────────────────
// app/learn/page.tsx
//
// Layout:
//   Left  60% → webcam strip + video player + quiz screens
//   Right 40% → KnowledgeGraph (always visible)
//
// All existing logic preserved:
//   - AI quiz generation with fallback
//   - Weakness detection → fundamentals insertion
//   - Attention tracking (distraction + sleep)
//   - Difficulty adaptation
// ─────────────────────────────────────────────────────────────

type Screen = 'video' | 'quiz_intro' | 'quiz' | 'kudos' | 'needs_basics' | 'escalated' | 'trigger_hold'

function KnowledgePulseCard({
  knowledgeState,
  evaluation,
  diagnosis,
  previousIntervention,
  history,
}: {
  knowledgeState: ConceptKnowledgeState | null
  evaluation: AiteTriggerEvaluation | null
  diagnosis?: AiteDifficultyDiagnosis | null
  previousIntervention?: InterventionModality | null
  history?: InterventionHistoryEntry[]
}) {
  const estimatedMastery = evaluation?.estimatedMastery ?? knowledgeState?.pKnow ?? 0.25
  const masteryPct = Math.round(estimatedMastery * 100)
  const opportunities = evaluation?.opportunities ?? knowledgeState?.opportunities ?? 0
  const correctCount = evaluation?.correctCount ?? knowledgeState?.correctCount ?? 0
  const masteryThreshold = evaluation?.masteryThreshold ?? 0.8
  const masteryTargetPct = Math.round(masteryThreshold * 100)
  const prerequisites = evaluation?.prerequisites ?? []

  const statusLabel = (status: string) =>
    status === 'ready'
      ? 'Prerequisite ready'
      : status === 'deficit'
        ? 'Needs review'
        : 'Not yet assessed'
  const statusColor = (status: string) =>
    status === 'ready' ? '#166534' : status === 'deficit' ? '#92400e' : '#64748b'
  const triggerLabel = !evaluation
    ? 'Trigger evaluation pending'
    : evaluation.shouldTrigger
      ? 'AITE trigger ready'
      : evaluation.recommendedAction === 'remediate_prerequisite'
        ? 'Prerequisite remediation recommended'
        : 'Intervention paused: estimated mastery is already high'

  return (
    <div
      style={{
        padding: '12px 14px',
        background: '#fff',
        borderRadius: 10,
        border: '1px solid rgba(139,58,98,0.35)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 700, color: '#8B3A62' }}>
          Knowledge Tracing · Estimated Mastery
        </span>
        <span
          style={{
            fontSize: 12,
            fontFamily: 'var(--font-mono), monospace',
            color: '#475569',
          }}
        >
          {masteryPct}% estimated · target {masteryTargetPct}%
        </span>
      </div>

      <div style={{ height: 8, background: '#E7E5E4', borderRadius: 999, overflow: 'hidden' }}>
        <div
          style={{
            width: `${Math.min(100, Math.max(0, masteryPct))}%`,
            height: '100%',
            background: estimatedMastery >= masteryThreshold ? '#166534' : '#8B3A62',
            transition: 'width 0.3s ease',
          }}
        />
      </div>

      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: '#475569' }}>
        <span>
          Opportunities: <b style={{ color: '#2d2d2d' }}>{opportunities}</b>
        </span>
        <span>
          Correct items: <b style={{ color: '#2d2d2d' }}>{correctCount}</b>
        </span>
        <span>
          Model:{' '}
          <b style={{ color: '#2d2d2d' }}>
            {knowledgeState?.modelVersion || evaluation?.modelVersion || 'bkt-lite-v1'}
          </b>
        </span>
      </div>

      <div
        style={{
          fontSize: 12,
          color: evaluation?.shouldTrigger ? '#166534' : '#8B3A62',
          fontWeight: 600,
        }}
      >
        {triggerLabel}
      </div>

      <div
        style={{
          padding: '8px 10px',
          borderRadius: 8,
          background: '#FAF9F5',
          border: '1px solid #e2e8f0',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>
          Difficulty Diagnosis (deterministic)
        </span>
        {diagnosis ? (
          <>
            <span style={{ fontSize: 12, color: '#2d2d2d' }}>
              {diagnosis.status === 'diagnosed' && diagnosis.difficultyType
                ? `Diagnosed gap: ${difficultyLabel(diagnosis.difficultyType)}`
                : diagnosis.status === 'no_deficit'
                  ? 'No difficulty deficit detected on latest evidence'
                  : 'Awaiting enough evidence to diagnose a difficulty category'}
            </span>
            {diagnosis.status === 'diagnosed' && (
              <span
                style={{
                  fontSize: 12,
                  color: '#64748b',
                  fontFamily: 'var(--font-mono), monospace',
                }}
              >
                accuracy {Math.round(diagnosis.accuracy * 100)}% · evidence{' '}
                {diagnosis.evidenceCount} · errors {diagnosis.errorCount}
              </span>
            )}
          </>
        ) : (
          <span style={{ fontSize: 12, color: '#64748b' }}>
            Diagnosis appears after your next server-graded quiz submission.
          </span>
        )}
        {previousIntervention && (
          <span style={{ fontSize: 12, color: '#64748b' }}>
            Previous intervention: {interventionLabel(previousIntervention)}
          </span>
        )}
        {history && history.length > 0 && (
          <span style={{ fontSize: 12, color: '#64748b' }}>
            Recorded outcomes: {history.length} · latest post-test{' '}
            {Math.round(history[0].postScore * 100)}%
            {history[0].scoreChange !== null
              ? ` (${history[0].scoreChange >= 0 ? '+' : ''}${Math.round(history[0].scoreChange * 100)} pts)`
              : ''}
          </span>
        )}
      </div>

      {prerequisites.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>Prerequisites</span>
          {prerequisites.map((prerequisite) => (
            <div
              key={prerequisite.conceptId}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: 10,
                fontSize: 12,
                padding: '4px 8px',
                borderRadius: 6,
                background: '#FAF9F5',
                border: '1px solid #e7e5e4',
                flexWrap: 'wrap',
              }}
            >
              <span style={{ color: '#2d2d2d' }}>{prerequisite.label}</span>
              <span style={{ color: statusColor(prerequisite.status), fontWeight: 600 }}>
                {prerequisite.pKnow !== null && prerequisite.pKnow !== undefined
                  ? `${Math.round(prerequisite.pKnow * 100)}% · `
                  : ''}
                {statusLabel(prerequisite.status)}
              </span>
            </div>
          ))}
        </div>
      ) : evaluation ? (
        <div style={{ fontSize: 12, color: '#64748b' }}>
          No prerequisite dependencies for this concept.
        </div>
      ) : null}

      {evaluation?.reason && (
        <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.5 }}>{evaluation.reason}</div>
      )}
    </div>
  )
}

function createSubmissionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `sub-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
}

interface QuizLoadResult {
  attemptId: string | null
  questions: PublicQuizQuestion[]
}

async function fetchQuizQuestions(
  courseId: string,
  conceptId: string,
  phase: QuizPhase
): Promise<QuizLoadResult> {
  const res = await fetch(
    `/api/quiz/questions?courseId=${encodeURIComponent(courseId)}&conceptId=${encodeURIComponent(conceptId)}&phase=${encodeURIComponent(phase)}`
  )
  const data = await res.json()
  if (!res.ok) {
    throw new Error(data?.error || 'Could not load quiz questions.')
  }
  return {
    attemptId: typeof data?.attemptId === 'string' ? data.attemptId : null,
    questions: Array.isArray(data?.questions) ? data.questions : [],
  }
}

function LearnContent() {
  const { user } = useAuth()
  const searchParams = useSearchParams()
  const courseId = searchParams.get('course') || 'tree-graph-traversals'
  const requestedConcept = searchParams.get('concept')
  const requestedPhase = searchParams.get('phase') as QuizPhase | null
  const course = getCourse(courseId)

  if (!course) {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: '#ef4444' }}>
        <h1>Course not found</h1>
        <p>The course "{courseId}" does not exist.</p>
      </div>
    )
  }

  const initialIdx = requestedConcept
    ? Math.max(0, course.mainVideos.findIndex((v) => v.id === requestedConcept))
    : 0

  const [playlist, setPlaylist] = useState<CourseVideo[]>([...course.mainVideos])
  const [currentIndex, setCurrentIndex] = useState(initialIdx)

  // ── AxonBuddy State ───────────────────────────────────────
  const [showAxonBuddy, setShowAxonBuddy] = useState(false)
  const [axonBuddyData, setAxonBuddyData] = useState<{
    correctAnswer: string
    explanation: string
  } | null>(null)

  // ── Screen ────────────────────────────────────────────────
  const [screen, setScreen] = useState<Screen>('video')
  const [showVisualTracer, setShowVisualTracer] = useState(false)

  // ── AITE Experiment & Intervention State ──────────────────
  // Phase 0: round, exclusions, experiment group, and propensity are server-owned.
  // The browser only displays the returned decision and sends answers.
  const [quizPhase, setQuizPhase] = useState<QuizPhase>('pre')
  const [activeDecision, setActiveDecision] = useState<AiteDecision | null>(null)
  const [loadingDecision, setLoadingDecision] = useState(false)
  const [knowledgeState, setKnowledgeState] = useState<ConceptKnowledgeState | null>(null)
  const [triggerEvaluation, setTriggerEvaluation] = useState<AiteTriggerEvaluation | null>(null)
  const [diagnosis, setDiagnosis] = useState<AiteDifficultyDiagnosis | null>(null)
  const [previousIntervention, setPreviousIntervention] = useState<InterventionModality | null>(null)
  const [interventionHistory, setInterventionHistory] = useState<InterventionHistoryEntry[]>([])

  // ── Quiz ──────────────────────────────────────────────────
  const [quizQuestions, setQuizQuestions]   = useState<PublicQuizQuestion[]>([])
  const [quizLoading, setQuizLoading]       = useState(false)
  const [currentQIndex, setCurrentQIndex]   = useState(0)
  const [selectedOption, setSelectedOption] = useState<number | null>(null)
  const [userAnswers, setUserAnswers]       = useState<Record<number, number>>({})
  const [answerResults, setAnswerResults]   = useState<
    Record<number, { isCorrect: boolean; correctIndex: number; questionId: string }>
  >({})
  const [currentResult, setCurrentResult]   = useState<{
    questionId: string
    isCorrect: boolean
    correctIndex: number
    explanation: string
  } | null>(null)
  const [answered, setAnswered]             = useState(false)
  const [checkingAnswer, setCheckingAnswer] = useState(false)
  const [submittingOutcome, setSubmittingOutcome] = useState(false)
  // Created on the client when a quiz starts (never during SSR, so server and
  // client render identical state and avoid hydration mismatches).
  const [submissionId, setSubmissionId]     = useState<string>('')
  const [quizAttemptId, setQuizAttemptId]   = useState<string | null>(null)
  const [aiteError, setAiteError]           = useState<string | null>(null)
  const [correctCount, setCorrectCount]     = useState(0)
  const [difficulty, setDifficulty]         = useState<'easy' | 'medium' | 'hard'>('medium')
  const [explanation, setExplanation]       = useState<string>('')
  const [loadingExplanation, setLoadingExplanation] = useState(false)
  const [streak, setStreak]                 = useState(0)

  // ── Graph state ───────────────────────────────────────────
  // newlyInsertedId triggers the flash animation in KnowledgeGraph
  const [newlyInsertedId, setNewlyInsertedId] = useState<string | null>(null)

  // ── Right panel tab state ─────────────────────────────────
  const [rightTab, setRightTab] = useState<'graph' | 'code'>('graph')

  // ── Feedback ──────────────────────────────────────────────
  const [warning, setWarning]                   = useState('')
  const [insertedVideoTitle, setInsertedVideoTitle] = useState('')

  // ── Video ref ─────────────────────────────────────────────
  const videoRef = useRef<HTMLVideoElement>(null)

  const currentVideo = playlist[currentIndex]
  const isLastVideo  = currentIndex >= playlist.length - 1
  const activeRemediation: AiteRemediation | null =
    activeDecision?.remediation ??
    (activeDecision?.trigger ? buildRemediation(activeDecision.trigger) : null)

  // ── Reset when video changes ──────────────────────────────
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.load()
      videoRef.current.play().catch(() => {})
    }
    setWarning('')
    setActiveDecision(null)
    setAiteError(null)
    setAnswerResults({})
    setCurrentResult(null)
    setExplanation('')
    setQuizAttemptId(null)
    setKnowledgeState(null)
    setTriggerEvaluation(null)
    setDiagnosis(null)
    setPreviousIntervention(null)
    setInterventionHistory([])

    if (requestedPhase === 'delayed' && requestedConcept === currentVideo?.id) {
      setQuizPhase('delayed')
      setScreen('quiz')
      setCurrentQIndex(0)
      setCorrectCount(0)
      setSelectedOption(null)
      setUserAnswers({})
      setAnswered(false)
      setSubmissionId(createSubmissionId())
      setQuizLoading(true)
      fetchQuizQuestions(courseId, currentVideo.id, 'delayed')
        .then(({ attemptId, questions }) => {
          setQuizAttemptId(attemptId)
          setQuizQuestions(questions)
        })
        .catch((err) => {
          setQuizAttemptId(null)
          setQuizQuestions([])
          setAiteError(err instanceof Error ? err.message : 'Could not load delayed questions.')
        })
        .finally(() => setQuizLoading(false))
    } else {
      setScreen('video')
      setQuizPhase('pre')
      setQuizQuestions([])
    }
  }, [currentIndex])

  // ── Phase 1: Load server-owned knowledge state + trigger evaluation ──
  useEffect(() => {
    let active = true
    const conceptId = currentVideo?.id
    if (!conceptId) return
    fetch(
      `/api/aite/knowledge?courseId=${encodeURIComponent(courseId)}&conceptId=${encodeURIComponent(conceptId)}`
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return
        setKnowledgeState(normalizeKnowledgeState(data.knowledgeState))
        setTriggerEvaluation(normalizeTriggerEvaluation(data.trigger))
        setDiagnosis(normalizeDiagnosis(data.diagnosis))
        setPreviousIntervention(
          isInterventionModality(data.previousIntervention) ? data.previousIntervention : null
        )
        const rawHistory = Array.isArray(data.interventionHistory) ? data.interventionHistory : []
        setInterventionHistory(
          rawHistory
            .map((entry: unknown) => normalizeInterventionHistoryEntry(entry))
            .filter((entry: InterventionHistoryEntry | null): entry is InterventionHistoryEntry => entry !== null)
        )
      })
      .catch(() => {
        // Knowledge snapshot is advisory; learning flow must not be interrupted.
      })
    return () => {
      active = false
    }
  }, [courseId, currentVideo?.id, user?.id])

  // ── Clear flash signal after 3s ───────────────────────────
  useEffect(() => {
    if (!newlyInsertedId) return
    const t = setTimeout(() => setNewlyInsertedId(null), 3000)
    return () => clearTimeout(t)
  }, [newlyInsertedId])

  // ── Attention callbacks ───────────────────────────────────
  const handleDistraction = () => {
    setWarning('Attention required: Please maintain active focus on the screen.')
    videoRef.current?.pause()
  }

  const handleSleep = () => {
    setWarning('Cognitive fatigue detected: Take a brief pause before resuming.')
    videoRef.current?.pause()
  }

  const dismissWarning = () => {
    setWarning('')
    if (screen === 'video') videoRef.current?.play()
  }

  // ── Video ends → show quiz intro ────────────────────────────────
  const handleVideoEnd = () => {
    if (user?.id) {
      updateModuleProgress({
        user_id: user.id,
        course_id: courseId,
        module_id: currentVideo.id,
        status: 'in_progress',
        video_watched: true,
        quiz_passed: false,
        score: null,
        completed_at: null,
      }).catch((err) => console.warn('Could not save video watch state:', err))
    }
    setScreen('quiz_intro')
  }

  // ── User clicks OK → load and show quiz ──────────────────────────
  const startPhasedQuiz = async (phase: QuizPhase) => {
    setQuizPhase(phase)
    setScreen('quiz')
    setCurrentQIndex(0)
    setCorrectCount(0)
    setSelectedOption(null)
    setUserAnswers({})
    setAnswerResults({})
    setCurrentResult(null)
    setExplanation('')
    setAnswered(false)
    setAiteError(null)
    setSubmissionId(createSubmissionId())
    setQuizAttemptId(null)
    await loadQuiz(phase)
  }

  const handleStartQuiz = async () => {
    await startPhasedQuiz('pre')
  }

  // ── Load strictly disjoint phased quiz (pre | post | delayed) ────
  // Keys stay on the server; the browser only receives question text and options.
  const loadQuiz = async (phase: QuizPhase) => {
    setQuizLoading(true)
    setAiteError(null)
    try {
      const loaded = await fetchQuizQuestions(courseId, currentVideo.id, phase)
      setQuizAttemptId(loaded.attemptId)
      setQuizQuestions(loaded.questions)
    } catch (err) {
      setQuizAttemptId(null)
      setQuizQuestions([])
      setAiteError(err instanceof Error ? err.message : 'Could not load quiz questions.')
    } finally {
      setQuizLoading(false)
    }
  }

  // ── Answer selected (graded on the server; keys never reach the browser) ──
  const handleOptionSelect = async (index: number) => {
    if (answered || checkingAnswer) return
    const currentQ = quizQuestions[currentQIndex]
    if (!currentQ || !currentQ.id) return
    setSelectedOption(index)
    setUserAnswers((prev) => ({ ...prev, [currentQIndex]: index }))
    setCheckingAnswer(true)
    try {
      const res = await fetch('/api/quiz/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attemptId: quizAttemptId,
          conceptId: currentVideo.id,
          phase: quizPhase,
          questionId: currentQ.id,
          selectedIndex: index,
        }),
      })
      const result = await res.json()
      if (!res.ok) {
        throw new Error(result?.error || 'Could not grade answer.')
      }

      const gradedSelectedIndex =
        typeof result.selectedIndex === 'number' ? result.selectedIndex : index
      if (gradedSelectedIndex !== index) {
        setSelectedOption(gradedSelectedIndex)
        setUserAnswers((prev) => ({ ...prev, [currentQIndex]: gradedSelectedIndex }))
      }

      const graded = {
        questionId: String(result.questionId),
        isCorrect: Boolean(result.isCorrect),
        correctIndex: Number(result.correctIndex),
        explanation: String(result.explanation || ''),
      }
      setCurrentResult(graded)
      setAnswerResults((prev) => ({
        ...prev,
        [currentQIndex]: {
          isCorrect: graded.isCorrect,
          correctIndex: graded.correctIndex,
          questionId: graded.questionId,
        },
      }))

      if (graded.isCorrect) {
        setCorrectCount((c) => c + 1)
        setExplanation('')
      } else {
        const exp = graded.explanation || 'Review the highlighted concept step-by-step and try spotting where the rule applies.'
        setExplanation(exp)
        setAxonBuddyData({
          correctAnswer: result.correctAnswer || currentQ.options[graded.correctIndex],
          explanation: exp,
        })
        setShowAxonBuddy(true)
      }
      setAnswered(true)
    } catch (err) {
      setSelectedOption(null)
      setUserAnswers((prev) => {
        const next = { ...prev }
        delete next[currentQIndex]
        return next
      })
      setAiteError(err instanceof Error ? err.message : 'Could not grade answer. Please retry.')
    } finally {
      setCheckingAnswer(false)
    }
  }

  // ── Server-side resource telemetry (activity completion is not mastery) ──
  const logResourceEvent = async (
    decision: AiteDecision | null,
    eventType: 'resource_started' | 'resource_completed' | 'hint_requested'
  ) => {
    if (!decision?.episodeId) return
    try {
      await fetch('/api/aite/resource-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          episodeId: decision.episodeId,
          eventType,
          resourceId: decision.resource?.id ?? decision.resourceId ?? null,
          arm: decision.chosenArm,
          hintLevel: eventType === 'hint_requested' ? 1 : null,
        }),
      })
    } catch {
      // Telemetry must never block the learning flow.
    }
  }

  // ── Next question / end of quiz ───────────────────────────
  const handleNext = async () => {
    if (submittingOutcome) return
    const isLastQ = currentQIndex >= quizQuestions.length - 1

    if (!isLastQ) {
      setCurrentQIndex((i) => i + 1)
      setSelectedOption(null)
      setCurrentResult(null)
      setAnswered(false)
      setExplanation('')
      return
    }

    setSubmittingOutcome(true)
    setAiteError(null)

    try {
      const activeSubmissionId = submissionId || createSubmissionId()
      if (!submissionId) setSubmissionId(activeSubmissionId)

      // Grading and all experiment state are server-owned. The browser sends
      // only identifiers, answer choices, and the submission token.
      const outcomeRes = await fetch('/api/aite/outcome', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId,
          conceptId: currentVideo.id,
          phase: quizPhase,
          attemptId: quizAttemptId,
          answers: userAnswers,
          submissionId: activeSubmissionId,
          eventId: activeDecision?.eventId ?? null,
        }),
      })
      const outcome = await outcomeRes.json()
      if (!outcomeRes.ok) {
        throw new Error(outcome?.error || 'Could not record this assessment. Please retry.')
      }

      const scoreNormalized = Number(outcome.score) || 0
      const scorePct = Math.round(scoreNormalized * 100)
      const masteryAchieved = Boolean(outcome.masteryAchieved)

      if (outcome.knowledgeState) {
        setKnowledgeState(normalizeKnowledgeState(outcome.knowledgeState))
      }
      if (outcome.trigger) {
        setTriggerEvaluation(normalizeTriggerEvaluation(outcome.trigger))
      }
      if (outcome.difficultyDiagnosis) {
        setDiagnosis(normalizeDiagnosis(outcome.difficultyDiagnosis))
      }
      if (outcome.interventionHistory) {
        const entry = normalizeInterventionHistoryEntry(outcome.interventionHistory)
        if (entry) {
          setPreviousIntervention(entry.intervention)
          setInterventionHistory((prev) => [entry, ...prev.filter((item) => item.id !== entry.id)])
        }
      }

      // Save quiz attempt & module progress to Supabase
      if (user?.id) {
        saveQuizAttempt({
          user_id: user.id,
          course_id: courseId,
          module_id: currentVideo.id,
          questions: quizQuestions.map((q, idx) => {
            const chosen = userAnswers[idx] ?? -1
            const graded = answerResults[idx]
            return {
              question: q.question,
              options: q.options,
              correctIndex: graded?.correctIndex ?? -1,
              selectedIndex: chosen,
              isCorrect: Boolean(graded?.isCorrect),
            }
          }),
          score: scorePct,
          total_questions: quizQuestions.length,
          weak_concepts: !masteryAchieved ? [currentVideo.concept] : [],
        }).catch((err) => console.warn('Could not save quiz attempt:', err))

        updateModuleProgress({
          user_id: user.id,
          course_id: courseId,
          module_id: currentVideo.id,
          status: masteryAchieved ? 'completed' : 'in_progress',
          video_watched: true,
          quiz_passed: masteryAchieved,
          score: scorePct,
          completed_at: masteryAchieved ? new Date().toISOString() : null,
        }).catch((err) => console.warn('Could not save module progress:', err))
      }

      if (masteryAchieved) {
        if (difficulty !== 'hard') {
          setDifficulty(difficulty === 'easy' ? 'medium' : 'hard')
        }
        setStreak((prev) => prev + 1)
        setScreen('kudos')
        return
      }

      // Delayed retention is a secondary outcome. Do not silently start a new
      // automated intervention episode from a failed 3-day retention check.
      if (quizPhase === 'delayed') {
        setAiteError(
          'Delayed retention check recorded. Return to the lesson to review this concept; no new automated episode was started.'
        )
        setScreen('video')
        return
      }

      // Mastery not achieved → ask the server for the next intervention.
      // Round number, failed-arm exclusions, and experiment group come from
      // the server-owned episode, not from browser state.
      setStreak(0)
      setLoadingDecision(true)

      try {
        const res = await fetch('/api/aite/recommend', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            courseId,
            conceptId: currentVideo.id,
          }),
        })
        const decision: AiteDecision = await res.json()
        if (!res.ok) {
          throw new Error((decision as unknown as { error?: string })?.error || 'Could not compute the next intervention.')
        }
        setActiveDecision(decision)
        if (decision.trigger) setTriggerEvaluation(decision.trigger)
        if (decision.diagnosis !== undefined) {
          setDiagnosis(normalizeDiagnosis(decision.diagnosis))
        }
        if (decision.persistenceWarning) {
          setAiteError(decision.persistenceWarning)
        }

        if (decision.triggered === false) {
          setScreen('trigger_hold')
        } else if (decision.escalatedToFaculty) {
          setScreen('escalated')
        } else {
          if (decision.chosenArm === 'compiler') {
            setRightTab('code')
          }
          setInsertedVideoTitle(decision.resource?.title || decision.chosenArm)
          setScreen('needs_basics')
          void logResourceEvent(decision, 'resource_started')
        }
      } catch (err) {
        setAiteError(err instanceof Error ? err.message : 'Could not compute the next intervention.')
      } finally {
        setLoadingDecision(false)
      }
    } catch (err) {
      setAiteError(err instanceof Error ? err.message : 'Could not record this assessment. Please retry.')
    } finally {
      setSubmittingOutcome(false)
    }
  }



  // ── Navigation ────────────────────────────────────────────
  const goToNextVideo = () => {
    if (!isLastVideo) setCurrentIndex((i) => i + 1)
    else setScreen('video')
  }

  // ─────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────
  return (
    <>
      {/* ── Page shell ───────────────────────────────────────── */}
      <div style={{
        minHeight: '100vh',
        background: '#F5F5F0',
        color: '#2d2d2d',
        display: 'flex',
        flexDirection: 'column',
      }}>

        {/* ── Top bar ─────────────────────────────────────────── */}
        <div style={{
          padding: '12px 24px',
          background: '#8B3A62',
          boxShadow: '0 2px 8px rgba(0,0,0,0.1)',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
        }}>
          <Link href="/dashboard" style={{ display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none', color: '#fff' }}>
            <div style={{
              width: 28,
              height: 28,
              borderRadius: 6,
              background: 'rgba(255,255,255,0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
              </svg>
            </div>
            <span style={{ fontSize: 18, fontWeight: 700, color: '#fff' }}>
              SynaptiQ
            </span>
          </Link>
          <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.8)' }}>Adaptive Learning</span>
          <span style={{
            marginLeft: 'auto',
            fontSize: 12,
            color: '#fff',
            background: 'rgba(255,255,255,0.2)',
            padding: '3px 10px',
            borderRadius: 20,
            border: '1px solid rgba(255,255,255,0.3)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 3z" />
              </svg>
              <span>Streak: <b style={{ color: '#fff' }}>{streak}</b></span>
            </span>
            <span style={{ color: 'rgba(255,255,255,0.5)' }}>•</span>
            <span>
              Difficulty: <b style={{ color: '#fff' }}>{difficulty}</b>
            </span>
            <span style={{ color: 'rgba(255,255,255,0.5)' }}>•</span>
            <span>
              Video {currentIndex + 1} / {playlist.length}
            </span>
          </span>
        </div>

        {/* ── Main content: left panel + right graph ───────────── */}
        <div style={{
          flex: 1,
          display: 'grid',
          gridTemplateColumns: '3fr 2fr',
          gap: 0,
          minHeight: 0,
        }}>

          {/* ════════════════════════════════════════════════════
              LEFT PANEL
          ════════════════════════════════════════════════════ */}
          <div style={{
            borderRight: '1px solid rgba(99,102,241,0.15)',
            display: 'flex',
            flexDirection: 'column',
            padding: '16px 20px',
            gap: 12,
            overflowY: 'auto',
          }}>

            {/* ── Webcam + attention tracker strip ──────────────── */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '8px 12px',
              background: '#fff',
              borderRadius: 10,
              border: '2px solid #8B3A62',
            }}>
              <AttentionTracker
                onDistraction={handleDistraction}
                onSleep={handleSleep}
              />
            </div>

            {/* ── Loud AITE / persistence error banner ─────────────── */}
            {aiteError && (
              <div style={{
                padding: '10px 14px',
                background: '#fef2f2',
                border: '1px solid #fca5a5',
                borderRadius: 8,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
              }}>
                <span style={{ color: '#991b1b', fontWeight: 600, fontSize: 13, lineHeight: 1.5 }}>
                  {aiteError}
                </span>
                <button
                  onClick={() => setAiteError(null)}
                  style={{
                    padding: '4px 12px',
                    borderRadius: 6,
                    border: '1px solid #fca5a5',
                    background: 'transparent',
                    color: '#991b1b',
                    cursor: 'pointer',
                    fontSize: 12,
                    fontWeight: 600,
                    flexShrink: 0,
                  }}
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* ── Phase 1 knowledge tracing + trigger readiness ─── */}
            {(screen === 'video' || screen === 'quiz_intro') &&
              (knowledgeState || triggerEvaluation) && (
                <KnowledgePulseCard
                  knowledgeState={knowledgeState}
                  evaluation={triggerEvaluation}
                  diagnosis={diagnosis}
                  previousIntervention={previousIntervention}
                  history={interventionHistory}
                />
              )}

            {/* ── Warning banner ─────────────────────────────────── */}
            {warning && (
              <div style={{
                padding: '10px 14px',
                background: 'rgba(245,158,11,0.1)',
                border: '1px solid rgba(245,158,11,0.4)',
                borderRadius: 8,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}>
                <span style={{ color: '#fbbf24', fontWeight: 600, fontSize: 14 }}>
                  {warning}
                </span>
                <button
                  onClick={dismissWarning}
                  style={{
                    padding: '4px 12px',
                    borderRadius: 6,
                    border: '1px solid rgba(245,158,11,0.5)',
                    background: 'transparent',
                    color: '#fbbf24',
                    cursor: 'pointer',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  I am ready
                </button>
              </div>
            )}

            {/* ════════════════════════════════════════════════════
                SCREEN 1 — VIDEO
            ════════════════════════════════════════════════════ */}
            {screen === 'video' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 18, color: '#8B3A62' }}>
                  {currentVideo.title}
                </h2>
                {currentVideo.url.includes('youtube.com') || currentVideo.url.includes('youtu.be') || currentVideo.url.includes('drive.google.com') ? (
                  <>
                    {/* YouTube or Google Drive embed */}
                    <iframe
                      src={currentVideo.url.replace('/view', '/preview')}
                      style={{
                        width: '100%',
                        height: 480,
                        borderRadius: 10,
                        border: '1px solid #8B3A62',
                      }}
                      allow="autoplay; encrypted-media"
                      allowFullScreen
                    />
                    {/* Manual button for iframe videos */}
                    <button
                      onClick={handleVideoEnd}
                      style={{
                        marginTop: 12,
                        padding: '12px 24px',
                        background: '#4f46e5',
                        color: '#fff',
                        border: 'none',
                        borderRadius: 8,
                        cursor: 'pointer',
                        fontWeight: 600,
                        fontSize: 14,
                      }}
                    >
                      I've Finished Watching → Take Quiz
                    </button>
                  </>
                ) : (
                  // Regular video (local files)
                  <video
                    ref={videoRef}
                    width="100%"
                    controls
                    onEnded={handleVideoEnd}
                    style={{ borderRadius: 10, border: '1px solid rgba(99,102,241,0.2)' }}
                  >
                    <source src={currentVideo.url} type="video/mp4" />
                  </video>
                )}
                <p style={{ margin: 0, fontSize: 12, color: '#2d2d2d' }}>
                  Watch the full video — {currentVideo.url.includes('youtube.com') || currentVideo.url.includes('drive.google.com') ? 'click button when done' : 'quiz appears when it ends'}.
                </p>

                {/* ── Interactive Learning Tools ──────────────────── */}
                <div style={{
                  marginTop: 12,
                  padding: 16,
                  background: '#fff',
                  border: '2px solid #8B3A62',
                  borderRadius: 10,
                }}>
                  <h3 style={{
                    margin: '0 0 12px',
                    fontSize: 14,
                    fontWeight: 600,
                    color: '#8B3A62',
                    letterSpacing: '0.03em',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" />
                      <polygon points="10 8 16 12 10 16 10 8" fill="currentColor" />
                    </svg>
                    <span>Interactive Learning Tools</span>
                  </h3>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    {currentVideo.simulatorUrl && (
                      <a
                        href={currentVideo.simulatorUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          flex: 1,
                          minWidth: 140,
                          padding: '12px 16px',
                          background: '#8B3A62',
                          border: '1px solid #8B3A62',
                          borderRadius: 8,
                          color: '#fff',
                          textDecoration: 'none',
                          textAlign: 'center',
                          fontWeight: 600,
                          fontSize: 13,
                          cursor: 'pointer',
                          transition: 'all 0.2s',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-2px)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(139,58,98,0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = 'none'
                        }}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M10 2v7.31M14 9.3V1.99M8.5 2h7M14 9.3a6.5 6.5 0 1 1-4 0" />
                        </svg>
                        <span>Try Simulator</span>
                      </a>
                    )}
                    {currentVideo.flashcardsUrl && (
                      <a
                        href={currentVideo.flashcardsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          flex: 1,
                          minWidth: 140,
                          padding: '12px 16px',
                          background: '#8B3A62',
                          border: '1px solid #8B3A62',
                          borderRadius: 8,
                          color: '#fff',
                          textDecoration: 'none',
                          textAlign: 'center',
                          fontWeight: 600,
                          fontSize: 13,
                          cursor: 'pointer',
                          transition: 'all 0.2s',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-2px)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(139,58,98,0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = 'none'
                        }}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="3" y="3" width="18" height="18" rx="2" />
                          <path d="M7 7h10M7 12h10M7 17h6" />
                        </svg>
                        <span>Study Flashcards</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowVisualTracer((prev) => !prev)}
                      style={{
                        flex: 1,
                        minWidth: 140,
                        padding: '12px 16px',
                        background: showVisualTracer ? '#6E2D4E' : '#8B3A62',
                        border: '1px solid #8B3A62',
                        borderRadius: 8,
                        color: '#fff',
                        textAlign: 'center',
                        fontWeight: 600,
                        fontSize: 13,
                        cursor: 'pointer',
                        transition: 'all 0.2s',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.transform = 'translateY(-2px)'
                        e.currentTarget.style.boxShadow = '0 4px 12px rgba(139,58,98,0.4)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.transform = 'translateY(0)'
                        e.currentTarget.style.boxShadow = 'none'
                      }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="3" />
                        <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z" />
                      </svg>
                      <span>{showVisualTracer ? 'Hide Visual Tracer' : 'Trace Code & Visualize'}</span>
                    </button>
                  </div>
                  {showVisualTracer && (
                    <div
                      style={{
                        marginTop: 14,
                        borderRadius: 10,
                        border: '1.5px solid #e2e8f0',
                        overflow: 'hidden',
                      }}
                    >
                      <VisualTracer activeTopicId={currentVideo.id} />
                    </div>
                  )}
                  <p style={{
                    margin: '10px 0 0',
                    fontSize: 12,
                    color: '#2d2d2d',
                    textAlign: 'center',
                  }}>
                    Practice concepts interactively while watching
                  </p>
                </div>
              </div>
            )}

            {/* ════════════════════════════════════════════════════
                SCREEN 2 — QUIZ INTRO (Transition)
            ════════════════════════════════════════════════════ */}
            {screen === 'quiz_intro' && (
              <div style={{
                background: '#fff',
                border: '2px solid #8B3A62',
                borderRadius: 12,
                padding: 40,
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 16,
              }}>
                <div style={{
                  width: 64,
                  height: 64,
                  borderRadius: 16,
                  background: 'rgba(139,58,98,0.1)',
                  color: '#8B3A62',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                    <path d="M6 12v5c3 3 9 3 12 0v-5" />
                  </svg>
                </div>
                <h2 style={{ color: '#8B3A62', fontSize: 24, margin: 0 }}>
                  Knowledge Assessment
                </h2>
                <p style={{ color: '#2d2d2d', fontSize: 14, lineHeight: 1.6, maxWidth: 400 }}>
                  You have completed <b>{currentVideo.title}</b>. Test your understanding before advancing to subsequent modules.
                </p>
                <button
                  onClick={handleStartQuiz}
                  style={{
                    marginTop: 8,
                    padding: '12px 32px',
                    background: '#8B3A62',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 8,
                    cursor: 'pointer',
                    fontWeight: 600,
                    fontSize: 16,
                    transition: 'all 0.2s',
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#A0466E'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#8B3A62'}
                >
                  Start Assessment
                </button>
              </div>
            )}

            {/* ════════════════════════════════════════════════════
                SCREEN 3 — QUIZ
            ════════════════════════════════════════════════════ */}
            {screen === 'quiz' && (
              <div style={{
                background: '#fff',
                border: '2px solid #8B3A62',
                borderRadius: 12,
                padding: 20,
              }}>
                <h2 style={{ margin: '0 0 4px', fontSize: 17, color: '#8B3A62' }}>
                  {quizPhase === 'pre'
                    ? 'Pre-Test Diagnostic'
                    : quizPhase === 'post'
                      ? 'Unseen Post-Intervention Assessment'
                      : 'Delayed Retention Check'}{' '}
                  — {currentVideo.title}
                </h2>
                <p style={{ margin: '0 0 16px', fontSize: 12, color: '#2d2d2d' }}>
                  Question {currentQIndex + 1} of {quizQuestions.length}
                  &nbsp;·&nbsp;Difficulty: {quizQuestions[currentQIndex]?.difficulty || difficulty}
                  &nbsp;·&nbsp;Set: {quizPhase.toUpperCase()}
                </p>

                {quizLoading ? (
                  <p style={{ color: '#8B3A62', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
                      <path d="M12 2a10 10 0 0 1 10 10" />
                    </svg>
                    <span>Generating questions...</span>
                  </p>
                ) : quizQuestions.length === 0 ? (
                  <div>
                    <p style={{ color: '#8B3A62' }}>Could not load questions.</p>
                    <button
                      onClick={() => loadQuiz(quizPhase)}
                      style={{
                        padding: '6px 14px', borderRadius: 6,
                        background: '#8B3A62',
                        border: '1px solid #8B3A62',
                        color: '#fff', cursor: 'pointer',
                      }}
                    >
                      Retry
                    </button>
                  </div>
                ) : (
                  <>
                    <p style={{ fontWeight: 600, fontSize: 15, marginBottom: 14, color: '#2d2d2d' }}>
                      {quizQuestions[currentQIndex].question}
                    </p>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {quizQuestions[currentQIndex].options.map((opt, idx) => {
                        const isCorrect = answered && currentResult?.correctIndex === idx
                        const isSelected = idx === selectedOption

                        let bg     = '#F5F5F0'
                        let border = '2px solid #8B3A62'
                        let color  = '#2d2d2d'

                        if (answered) {
                          if (isCorrect)              { bg = '#8B3A62';  border = '2px solid #8B3A62'; color = '#fff' }
                          else if (isSelected)        { bg = '#F5F5F0'; border = '2px solid #8B3A62'; color = '#8B3A62' }
                        } else if (isSelected) {
                          bg = '#8B3A62'; border = '2px solid #8B3A62'; color = '#fff'
                        }

                        return (
                          <button
                            key={idx}
                            onClick={() => handleOptionSelect(idx)}
                            disabled={checkingAnswer || answered}
                            style={{
                              padding: '11px 14px',
                              borderRadius: 8,
                              border,
                              background: bg,
                              color,
                              textAlign: 'left',
                              cursor: answered ? 'default' : 'pointer',
                              fontWeight: answered && isCorrect ? 600 : 400,
                              fontSize: 14,
                              transition: 'all 0.15s',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                            }}
                          >
                            <span>{String.fromCharCode(65 + idx)}. {opt}</span>
                            {answered && isCorrect && (
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                            )}
                            {answered && isSelected && !isCorrect && (
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                              </svg>
                            )}
                          </button>
                        )
                      })}
                    </div>

                    {/* Explanation box for wrong answers */}
                    {answered && currentResult && !currentResult.isCorrect && (
                      <div style={{
                        marginTop: 16,
                        padding: 14,
                        background: '#fff',
                        border: '2px solid #8B3A62',
                        borderRadius: 8,
                      }}>
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          marginBottom: 8,
                        }}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8B3A62" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M9 18h6M10 22h4M15 2a6 6 0 0 0-6 6c0 2.2 1.2 4.2 3 5.3V15h6v-1.7c1.8-1.1 3-3.1 3-5.3a6 6 0 0 0-6-6z" />
                          </svg>
                          <h4 style={{
                            margin: 0,
                            fontSize: 14,
                            fontWeight: 600,
                            color: '#8B3A62',
                          }}>
                            Concept Explanation
                          </h4>
                        </div>
                        {loadingExplanation ? (
                          <p style={{ color: '#8B3A62', fontSize: 13, margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                            <svg className="animate-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                              <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
                              <path d="M12 2a10 10 0 0 1 10 10" />
                            </svg>
                            <span>Retrieving pedagogical explanation...</span>
                          </p>
                        ) : (
                          <p style={{
                            color: '#2d2d2d',
                            fontSize: 13,
                            lineHeight: 1.6,
                            margin: 0,
                            whiteSpace: 'pre-wrap',
                          }}>
                            {explanation}
                          </p>
                        )}
                      </div>
                    )}

                    {answered && (
                      <button
                        onClick={handleNext}
                        disabled={submittingOutcome}
                        style={{
                          marginTop: 16,
                          padding: '10px 22px',
                          background: '#8B3A62',
                          color: '#fff',
                          border: 'none',
                          borderRadius: 8,
                          cursor: submittingOutcome ? 'wait' : 'pointer',
                          fontWeight: 600,
                          fontSize: 14,
                          opacity: submittingOutcome ? 0.7 : 1,
                        }}
                      >
                        {submittingOutcome
                          ? 'Saving assessment...'
                          : currentQIndex < quizQuestions.length - 1
                            ? 'Next Question →'
                            : 'See Result →'}
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ════════════════════════════════════════════════════
                SCREEN 4 — KUDOS
            ════════════════════════════════════════════════════ */}
            {screen === 'kudos' && (
              <div style={{
                background: '#fff',
                border: '2px solid #8B3A62',
                borderRadius: 12,
                padding: 28,
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
              }}>
                <div style={{
                  width: 56,
                  height: 56,
                  borderRadius: 14,
                  background: 'rgba(139,58,98,0.1)',
                  color: '#8B3A62',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 8,
                }}>
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="8" r="6" />
                    <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
                  </svg>
                </div>
                <h2 style={{ color: '#8B3A62', fontSize: 22, margin: '6px 0' }}>
                  Concept Mastered
                </h2>
                <p style={{ color: '#2d2d2d', fontSize: 14, lineHeight: 1.6 }}>
                  Demonstrated strong comprehension of <b>{currentVideo.title}</b>.<br />
                  {!isLastVideo
                    ? "You are ready for the subsequent architectural concept."
                    : 'You have completed the entire course curriculum.'}
                </p>
                {!isLastVideo && (
                  <button
                    onClick={goToNextVideo}
                    style={{
                      marginTop: 16,
                      padding: '10px 24px',
                      background: '#8B3A62',
                      color: '#fff',
                      border: 'none',
                      borderRadius: 8,
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: 14,
                    }}
                  >
                    Next Concept →
                  </button>
                )}
              </div>
            )}

            {/* ════════════════════════════════════════════════════
                SCREEN 5 — AITE INTERVENTION DELIVERY
            ════════════════════════════════════════════════════ */}
            {screen === 'needs_basics' && (
              <div style={{
                background: '#fff',
                border: '2px solid #8B3A62',
                borderRadius: 12,
                padding: 24,
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <span style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: '#8B3A62',
                    background: '#FFF5F8',
                    border: '1px solid rgba(139,58,98,0.3)',
                    padding: '4px 10px',
                    borderRadius: 20,
                  }}>
                    AITE Round {(activeDecision?.round ?? 0) + 1} / 3 • {activeDecision?.experimentGroup === 'control' ? 'Control Review' : 'Adaptive Intervention'}
                  </span>
                  <span style={{ fontSize: 12, color: '#64748b', fontFamily: 'var(--font-mono), monospace' }}>
                    p={activeDecision?.propensity ?? 1.0}
                  </span>
                </div>

                <div>
                  <h2 style={{ color: '#8B3A62', fontSize: 20, margin: '0 0 6px' }}>
                    {activeDecision?.resource?.title || insertedVideoTitle || 'Targeted Concept Intervention'}
                  </h2>
                  <p style={{ color: '#334155', fontSize: 14, lineHeight: 1.55, margin: 0 }}>
                    {activeDecision?.resource?.description || `Let's strengthen "${currentVideo.concept}" with an alternative learning modality before taking unseen reassessment questions.`}
                  </p>
                  {activeDecision?.reason && (
                    <p style={{ color: '#64748b', fontSize: 12, margin: '6px 0 0' }}>
                      Policy decision: {activeDecision.reason}
                    </p>
                  )}
                  {activeDecision?.trigger?.reason && (
                    <p style={{ color: '#64748b', fontSize: 12, margin: '4px 0 0' }}>
                      Knowledge trigger: {activeDecision.trigger.reason}
                    </p>
                  )}
                  {activeDecision?.diagnosis?.difficultyType && (
                    <p style={{ color: '#64748b', fontSize: 12, margin: '4px 0 0' }}>
                      Diagnosed difficulty:{' '}
                      <strong style={{ color: '#2d2d2d' }}>
                        {difficultyLabel(activeDecision.diagnosis.difficultyType)}
                      </strong>{' '}
                      (accuracy {Math.round(activeDecision.diagnosis.accuracy * 100)}%, evidence{' '}
                      {activeDecision.diagnosis.evidenceCount})
                    </p>
                  )}
                  {activeDecision?.ruleSelection && (
                    <p style={{ color: '#64748b', fontSize: 12, margin: '4px 0 0' }}>
                      Rule-based selection: {activeDecision.ruleSelection.explanation}
                    </p>
                  )}
                </div>

                {/* Modality-specific action or inline embedded tool */}
                {activeDecision?.chosenArm === 'visual_tracer' && (
                  <div style={{ borderRadius: 10, border: '1.5px solid #e2e8f0', overflow: 'hidden' }}>
                    <VisualTracer activeTopicId={currentVideo.id} />
                  </div>
                )}

                {(activeDecision?.chosenArm === 'simulation' || activeDecision?.chosenArm === 'flashcards') && activeDecision.resource?.url && (
                  <a
                    href={activeDecision.resource.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      padding: '12px 18px',
                      background: '#FFF5F8',
                      border: '1.5px solid #8B3A62',
                      borderRadius: 8,
                      color: '#8B3A62',
                      fontWeight: 700,
                      fontSize: 14,
                      textAlign: 'center',
                      textDecoration: 'none',
                    }}
                  >
                    Launch {activeDecision.chosenArm === 'simulation' ? 'Interactive Simulator' : 'Recall Flashcards'} →
                  </a>
                )}

                {activeDecision?.chosenArm === 'video' && (
                  <button
                    type="button"
                    onClick={() => setScreen('video')}
                    style={{
                      padding: '10px 18px',
                      background: '#FFF5F8',
                      border: '1.5px solid #8B3A62',
                      borderRadius: 8,
                      color: '#8B3A62',
                      fontWeight: 600,
                      fontSize: 13,
                      cursor: 'pointer',
                    }}
                  >
                    Revisit Lesson Video
                  </button>
                )}

                {activeDecision?.chosenArm === 'compiler' && (
                  <div style={{ padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #cbd5e1', fontSize: 13, color: '#1e293b' }}>
                    The <strong>Code Playground</strong> has been opened on the right panel. Write and test a working implementation for <strong>{currentVideo.title}</strong>, then take the fresh post-test.
                  </div>
                )}

                {activeDecision?.chosenArm === 'ai_tutor' && (
                  <button
                    type="button"
                    onClick={() => {
                      void logResourceEvent(activeDecision, 'hint_requested')
                      setAxonBuddyData({
                        correctAnswer: currentVideo.concept,
                        explanation: `Think step-by-step about the core rule of ${currentVideo.title}: what structure controls the next step, and what invariant must hold before moving forward?`,
                      })
                      setShowAxonBuddy(true)
                    }}
                    style={{
                      padding: '10px 18px',
                      background: '#FFF5F8',
                      border: '1.5px solid #8B3A62',
                      borderRadius: 8,
                      color: '#8B3A62',
                      fontWeight: 600,
                      fontSize: 13,
                      cursor: 'pointer',
                    }}
                  >
                    Open AxonBuddy Step-by-Step Hint Tutor
                  </button>
                )}

                <div style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: '#F5F5F0',
                  border: '1px solid #e2e8f0',
                  fontSize: 12,
                  color: '#475569',
                }}>
                  Note: Completing an activity prepares you for mastery, which is measured strictly by answering <strong>new, unseen questions</strong> afterward.
                </div>

                <button
                  type="button"
                  disabled={loadingDecision}
                  onClick={() => {
                    void logResourceEvent(activeDecision, 'resource_completed')
                    void startPhasedQuiz('post')
                  }}
                  style={{
                    padding: '12px 22px',
                    background: '#8B3A62',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 8,
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: 14,
                  }}
                >
                  I Completed This Activity → Take Fresh Post-Test
                </button>
              </div>
            )}

            {/* ════════════════════════════════════════════════════
                SCREEN 5B — PREREQUISITE-AWARE TRIGGER HOLD
            ════════════════════════════════════════════════════ */}
            {screen === 'trigger_hold' && (
              <div style={{
                background: '#fff',
                border: '2px solid #8B3A62',
                borderRadius: 12,
                padding: 24,
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}>
                <span style={{
                  alignSelf: 'flex-start',
                  fontSize: 12,
                  fontWeight: 700,
                  color: '#8B3A62',
                  background: '#FFF5F8',
                  border: '1px solid rgba(139,58,98,0.3)',
                  padding: '4px 10px',
                  borderRadius: 20,
                }}>
                  {activeDecision?.trigger?.recommendedAction === 'no_trigger'
                    ? 'Intervention Not Needed'
                    : 'Prerequisite Review Recommended'}
                </span>
                <h2 style={{ color: '#8B3A62', fontSize: 20, margin: 0 }}>
                  {activeDecision?.trigger?.recommendedAction === 'no_trigger'
                    ? 'Estimated Mastery Is Already High'
                    : 'Review Prerequisite Before Intervention'}
                </h2>
                <p style={{ color: '#334155', fontSize: 14, lineHeight: 1.55, margin: 0 }}>
                  {activeDecision?.trigger?.reason ||
                    'The prerequisite-aware trigger paused the next intervention.'}
                </p>

                <KnowledgePulseCard
                  knowledgeState={knowledgeState}
                  evaluation={activeDecision?.trigger ?? triggerEvaluation}
                  diagnosis={activeDecision?.diagnosis ?? diagnosis}
                  previousIntervention={previousIntervention}
                  history={interventionHistory}
                />

                {activeRemediation && (
                  <button
                    type="button"
                    onClick={() => {
                      window.location.href = activeRemediation.path
                    }}
                    style={{
                      padding: '11px 18px',
                      background: '#8B3A62',
                      color: '#fff',
                      border: 'none',
                      borderRadius: 8,
                      cursor: 'pointer',
                      fontWeight: 700,
                      fontSize: 14,
                    }}
                  >
                    Review {activeRemediation.label} →
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setScreen('video')}
                  style={{
                    padding: '10px 18px',
                    background: '#FFF5F8',
                    border: '1.5px solid #8B3A62',
                    borderRadius: 8,
                    color: '#8B3A62',
                    cursor: 'pointer',
                    fontWeight: 600,
                    fontSize: 13,
                    alignSelf: 'flex-start',
                  }}
                >
                  Return to Lesson Video
                </button>

                <div style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: '#F5F5F0',
                  border: '1px solid #e2e8f0',
                  fontSize: 12,
                  color: '#475569',
                }}>
                  Prerequisite knowledge is estimated from server-graded quiz items. Complete the prerequisite
                  check to update readiness; no post-test was assigned for this concept yet.
                </div>
              </div>
            )}

            {/* ════════════════════════════════════════════════════
                SCREEN 6 — FACULTY ESCALATION (after 3 rounds)
            ════════════════════════════════════════════════════ */}
            {screen === 'escalated' && (
              <div style={{
                background: '#fff',
                border: '2px solid #d97706',
                borderRadius: 12,
                padding: 28,
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
              }}>
                <span style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: '#92400e',
                  background: '#fef3c7',
                  padding: '4px 12px',
                  borderRadius: 20,
                }}>
                  Escalated to Faculty Support
                </span>
                <h2 style={{ color: '#92400e', fontSize: 20, margin: '4px 0 0' }}>
                  Instructor Assistance Recommended
                </h2>
                <p style={{ color: '#334155', fontSize: 14, lineHeight: 1.6, margin: 0 }}>
                  You have completed 3 automated AITE rounds for <b>{currentVideo.title}</b>. Rather than looping endlessly, this concept has been flagged for direct faculty review.
                </p>
                <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                  <button
                    type="button"
                    onClick={() => setScreen('video')}
                    style={{
                      padding: '10px 18px',
                      background: '#ffffff',
                      border: '1.5px solid #8B3A62',
                      color: '#8B3A62',
                      borderRadius: 8,
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: 13,
                    }}
                  >
                    Review Lesson Video
                  </button>
                  {!isLastVideo && (
                    <button
                      type="button"
                      onClick={goToNextVideo}
                      style={{
                        padding: '10px 18px',
                        background: '#8B3A62',
                        color: '#fff',
                        border: 'none',
                        borderRadius: 8,
                        cursor: 'pointer',
                        fontWeight: 600,
                        fontSize: 13,
                      }}
                    >
                      Continue to Next Concept →
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* ════════════════════════════════════════════════════
              RIGHT PANEL — Tabbed: Knowledge Graph OR Code Lab
          ════════════════════════════════════════════════════ */}
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            padding: 16,
            minHeight: 0,
          }}>
            {/* Tab buttons */}
            <div style={{
              display: 'flex',
              gap: 8,
              marginBottom: 12,
            }}>
              <button
                onClick={() => setRightTab('graph')}
                style={{
                  flex: 1,
                  padding: '10px 16px',
                  background: rightTab === 'graph' ? '#8B3A62' : '#fff',
                  color: rightTab === 'graph' ? '#fff' : '#8B3A62',
                  border: '2px solid #8B3A62',
                  borderRadius: 8,
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: 14,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  transition: 'all 0.2s',
                }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="18" cy="5" r="3" />
                  <circle cx="6" cy="12" r="3" />
                  <circle cx="18" cy="19" r="3" />
                  <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                  <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                </svg>
                <span>Knowledge Graph</span>
              </button>
              <button
                onClick={() => setRightTab('code')}
                style={{
                  flex: 1,
                  padding: '10px 16px',
                  background: rightTab === 'code' ? '#8B3A62' : '#fff',
                  color: rightTab === 'code' ? '#fff' : '#8B3A62',
                  border: '2px solid #8B3A62',
                  borderRadius: 8,
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: 14,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  transition: 'all 0.2s',
                }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="16 18 22 12 16 6" />
                  <polyline points="8 6 2 12 8 18" />
                </svg>
                <span>Code Lab</span>
              </button>
            </div>

            {/* Tab content */}
            <div style={{
              flex: 1,
              minHeight: 0,
              background: '#fff',
              border: '2px solid #8B3A62',
              borderRadius: 12,
              overflow: 'hidden',
            }}>
              {rightTab === 'graph' ? (
                <KnowledgeGraph
                  playlist={playlist}
                  currentIndex={currentIndex}
                  newlyInsertedId={newlyInsertedId}
                />
              ) : (
                <CodePlayground />
              )}
            </div>
          </div>

        </div>
      </div>

      {/* AxonBuddy */}
      {showAxonBuddy && axonBuddyData && (
        <AxonBuddy
          correctAnswer={axonBuddyData.correctAnswer}
          explanation={axonBuddyData.explanation}
          onClose={() => setShowAxonBuddy(false)}
        />
      )}
    </>
  )
}

export default function LearnPage() {
  return (
    <Suspense fallback={<div style={{ padding: 40, textAlign: 'center' }}>Loading...</div>}>
      <LearnContent />
    </Suspense>
  )
}