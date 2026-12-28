'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import AttentionTracker from '@/components/AttentionTracker'
import KnowledgeGraph from '@/components/KnowledgeGraph'
import PkgSolarGraph from '@/components/pkg/PkgSolarGraph'
import CodePlayground from '@/components/CodePlayground'
import AxonBuddy from '@/components/AxonBuddy'
import InteractiveToolsPanel from '@/components/learning/InteractiveToolsPanel'
import TutorPanel from '@/components/learning/TutorPanel'
import ConceptAssessmentCard from '@/components/learning/ConceptAssessmentCard'
import { getCourse } from '@/lib/coursesRegistry'
import { CourseVideo, QuizQuestion } from '@/lib/courseData'
import type {
  CurriculumConcept,
  LearningObjective,
  LearningResource,
} from '@/lib/pkg/types'

type Screen = 'video' | 'quiz_intro' | 'quiz' | 'kudos' | 'needs_basics'

interface LiveConceptPayload {
  concept: CurriculumConcept | null
  objectives: LearningObjective[]
  resources: LearningResource[]
  directPrerequisites: Array<{
    prerequisiteConceptId: string
    title: string
    weight: number
    rationale: string | null
  }>
}

interface MasteryRecord {
  concept_id: string
  mastery_prob: number
  status: string
  evidence_count: number
}

const LEGACY_TO_CONCEPT_ID: Record<string, string> = {
  bfs: 'bfs-traversal',
  dfs: 'dfs-traversal',
  fund_queue: 'queue-operations',
  fund_stack: 'stack-operations',
  insertion_sort: 'basic-sorting',
  fund_array: 'arr-memory-indexing',
}

function LearnContent() {
  const searchParams = useSearchParams()
  const courseParam = searchParams.get('course') || ''
  const conceptParam = searchParams.get('concept') || ''

  const legacyCourse = useMemo(
    () => (courseParam && courseParam !== 'dsa-101' ? getCourse(courseParam) : undefined),
    [courseParam]
  )
  const isLiveMode = Boolean(conceptParam) || courseParam === 'dsa-101' || (!legacyCourse && !courseParam)
  const activeCourseId = isLiveMode ? courseParam || 'dsa-101' : courseParam

  // ── Shared workspace state ────────────────────────────────
  const [rightTab, setRightTab] = useState<'graph' | 'code'>('graph')
  const [warning, setWarning] = useState('')
  const [tutorOpen, setTutorOpen] = useState(false)
  const [tutorMode, setTutorMode] = useState<'chat' | 'hint'>('chat')
  const [sessionActive, setSessionActive] = useState(true)

  // ── Live AURA mode state ──────────────────────────────────
  const [liveConceptId, setLiveConceptId] = useState<string>(conceptParam || 'arr-memory-indexing')
  const [liveData, setLiveData] = useState<LiveConceptPayload | null>(null)
  const [liveLoading, setLiveLoading] = useState(false)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [liveMastery, setLiveMastery] = useState<MasteryRecord | null>(null)
  const [placeholderPlaying, setPlaceholderPlaying] = useState(false)
  const [placeholderWatched, setPlaceholderWatched] = useState(false)
  const [placeholderProgress, setPlaceholderProgress] = useState(0)

  // ── Legacy static course mode state ───────────────────────
  const [playlist, setPlaylist] = useState<CourseVideo[]>(() =>
    legacyCourse ? [...legacyCourse.mainVideos] : []
  )
  const [currentIndex, setCurrentIndex] = useState(0)
  const [screen, setScreen] = useState<Screen>('video')
  const [showAxonBuddy, setShowAxonBuddy] = useState(false)
  const [axonBuddyData, setAxonBuddyData] = useState<{
    correctAnswer: string
    explanation: string
  } | null>(null)
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([])
  const [quizLoading, setQuizLoading] = useState(false)
  const [currentQIndex, setCurrentQIndex] = useState(0)
  const [selectedOption, setSelectedOption] = useState<number | null>(null)
  const [answered, setAnswered] = useState(false)
  const [correctCount, setCorrectCount] = useState(0)
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium')
  const [streak, setStreak] = useState(0)
  const [newlyInsertedId, setNewlyInsertedId] = useState<string | null>(null)
  const [insertedVideoTitle, setInsertedVideoTitle] = useState('')
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    if (conceptParam) setLiveConceptId(conceptParam)
  }, [conceptParam])

  useEffect(() => {
    if (legacyCourse) {
      setPlaylist([...legacyCourse.mainVideos])
      setCurrentIndex(0)
      setScreen('video')
    }
  }, [legacyCourse])

  const loadLiveConcept = useCallback(async (cid: string) => {
    setLiveLoading(true)
    setLiveError(null)
    try {
      const [cRes, mRes] = await Promise.all([
        fetch(`/api/v1/concepts/${encodeURIComponent(cid)}`, { cache: 'no-store' }),
        fetch(`/api/v1/mastery?conceptId=${encodeURIComponent(cid)}`, { cache: 'no-store' }),
      ])
      const cBody = await cRes.json().catch(() => ({}))
      if (!cRes.ok) {
        throw new Error(cBody.error || `Failed to load concept (${cRes.status}).`)
      }
      setLiveData(cBody as LiveConceptPayload)
      if (mRes.ok) {
        const mBody = await mRes.json().catch(() => ({}))
        const row = Array.isArray(mBody.mastery) ? mBody.mastery[0] : null
        setLiveMastery(row ?? null)
      } else {
        setLiveMastery(null)
      }
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'Unable to load concept.')
    } finally {
      setLiveLoading(false)
    }
  }, [])

  useEffect(() => {
    if (isLiveMode && liveConceptId) {
      setPlaceholderPlaying(false)
      setPlaceholderWatched(false)
      setPlaceholderProgress(0)
      void loadLiveConcept(liveConceptId)
    }
  }, [isLiveMode, liveConceptId, loadLiveConcept])

  useEffect(() => {
    if (!placeholderPlaying) return
    const timer = setInterval(() => {
      setPlaceholderProgress((prev) => {
        if (prev >= 100) {
          setPlaceholderPlaying(false)
          setPlaceholderWatched(true)
          return 100
        }
        return prev + 10
      })
    }, 350)
    return () => clearInterval(timer)
  }, [placeholderPlaying])

  const currentVideo = playlist[currentIndex]
  const isLastVideo = currentIndex >= playlist.length - 1

  const mappedConceptId = isLiveMode
    ? liveConceptId
    : currentVideo
      ? LEGACY_TO_CONCEPT_ID[currentVideo.id] ?? null
      : null

  const activeConceptTitle = isLiveMode
    ? liveData?.concept?.title || liveConceptId
    : currentVideo?.title

  useEffect(() => {
    if (!isLiveMode && videoRef.current) {
      videoRef.current.load()
      videoRef.current.play().catch(() => {})
    }
    setScreen('video')
    setWarning('')
  }, [currentIndex, isLiveMode])

  useEffect(() => {
    if (!newlyInsertedId) return
    const t = setTimeout(() => setNewlyInsertedId(null), 3000)
    return () => clearTimeout(t)
  }, [newlyInsertedId])

  const handleDistraction = useCallback(() => {
    setWarning('Focus nudge: take a moment to re-center on the lesson.')
    videoRef.current?.pause()
  }, [])

  const handleSleep = useCallback(() => {
    setWarning('Fatigue nudge: consider a short break before continuing.')
    videoRef.current?.pause()
  }, [])

  const dismissWarning = () => {
    setWarning('')
    if (!isLiveMode && screen === 'video') {
      videoRef.current?.play().catch(() => {})
    }
  }

  const handleOpenTutor = useCallback((mode: 'chat' | 'hint' = 'chat') => {
    setTutorMode(mode)
    setTutorOpen(true)
  }, [])

  const handleVideoEnd = () => {
    setScreen('quiz_intro')
  }

  const loadQuiz = () => {
    if (!legacyCourse || !currentVideo) return
    setQuizLoading(true)
    setQuizQuestions(legacyCourse.quizzes[currentVideo.id] || [])
    setQuizLoading(false)
  }

  const handleStartQuiz = () => {
    setScreen('quiz')
    setCurrentQIndex(0)
    setCorrectCount(0)
    setSelectedOption(null)
    setAnswered(false)
    loadQuiz()
  }

  const handleOptionSelect = (index: number) => {
    if (answered) return
    setSelectedOption(index)
    setAnswered(true)

    const currentQ = quizQuestions[currentQIndex]
    if (!currentQ) return
    const isCorrect = index === currentQ.correctIndex
    if (isCorrect) {
      setCorrectCount((c) => c + 1)
    } else {
      setAxonBuddyData({
        correctAnswer: currentQ.options[currentQ.correctIndex],
        explanation:
          currentQ.explanation || 'Review the lesson content to reinforce this concept.',
      })
      setShowAxonBuddy(true)
    }
  }

  const handleNext = () => {
    if (!legacyCourse || !currentVideo) return
    const isLastQ = currentQIndex >= quizQuestions.length - 1
    if (!isLastQ) {
      setCurrentQIndex((i) => i + 1)
      setSelectedOption(null)
      setAnswered(false)
      return
    }

    const currentCorrect = selectedOption === quizQuestions[currentQIndex]?.correctIndex
    const anyMistake = correctCount < quizQuestions.length - 1 || !currentCorrect

    if (!anyMistake) {
      if (difficulty !== 'hard') {
        setDifficulty(difficulty === 'easy' ? 'medium' : 'hard')
      }
      setStreak((prev) => prev + 1)
      setScreen('kudos')
    } else {
      setStreak(0)
      const fundamentalMap: Record<string, string> = {
        bfs: 'queue',
        dfs: 'stack',
        bst: 'tree',
      }
      const weakKey = fundamentalMap[currentVideo.id]
      const fundVideo = weakKey ? legacyCourse.fundamentals[weakKey] : null

      if (fundVideo) {
        const alreadyInserted = playlist.some((v) => v.id === fundVideo.id)
        if (!alreadyInserted) {
          const nextPlaylist = [...playlist]
          nextPlaylist.splice(currentIndex + 1, 0, {
            ...fundVideo,
            insertedAfter: currentVideo.id,
          })
          setPlaylist(nextPlaylist)
          setNewlyInsertedId(fundVideo.id)
        }
        setInsertedVideoTitle(fundVideo.title)
        setScreen('needs_basics')
      } else {
        setScreen('kudos')
      }
    }
  }

  const goToNextVideo = () => {
    if (!isLastVideo) setCurrentIndex((i) => i + 1)
    else setScreen('video')
  }

  if (!isLiveMode && !legacyCourse) {
    return (
      <div className="min-h-screen bg-[#F5F5F0] flex items-center justify-center p-8">
        <div className="bg-white border-2 border-[#8B3A62] rounded-xl p-8 max-w-md text-center space-y-3">
          <h1 className="text-xl font-bold text-[#8B3A62]">Course Not Found</h1>
          <p className="text-xs text-slate-700">
            The course &quot;{courseParam}&quot; could not be located.
          </p>
          <Link
            href="/dashboard"
            className="inline-block px-4 py-2 rounded-lg bg-[#8B3A62] text-white text-xs font-semibold"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    )
  }

  const approvedVideos = (liveData?.resources ?? []).filter(
    (r) => r.toolCategory === 'video' && r.embedUrl
  )
  const masteryPct = liveMastery ? Math.round(Number(liveMastery.mastery_prob) * 100) : null

  return (
    <>
      <div className="min-h-screen bg-[#F5F5F0] text-[#171717] flex flex-col font-sans">
        {/* ── Top Bar ─────────────────────────────────────────── */}
        <header className="px-4 sm:px-6 py-3 bg-[#8B3A62] text-white shadow-sm flex flex-wrap items-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 text-white hover:opacity-90 transition-opacity"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
            </svg>
            <span className="text-base font-bold tracking-tight">SynaptiQ</span>
          </Link>
          <span className="text-xs text-white/80 font-mono uppercase tracking-wider">
            {isLiveMode ? 'AURA Adaptive Workspace' : 'Adaptive Learning'}
          </span>

          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            {isLiveMode ? (
              <div className="text-xs font-mono bg-white/15 border border-white/25 rounded-full px-3 py-1 flex items-center gap-2">
                <span>
                  Mastery:{' '}
                  <strong>{masteryPct !== null ? `${masteryPct}%` : '--'}</strong>
                </span>
                {liveMastery?.status && (
                  <>
                    <span className="text-white/50">|</span>
                    <span className="capitalize">{liveMastery.status.replace(/_/g, ' ')}</span>
                  </>
                )}
              </div>
            ) : (
              <div className="text-xs font-mono bg-white/15 border border-white/25 rounded-full px-3 py-1 flex items-center gap-2">
                <span>
                  Streak: <strong>{streak}</strong>
                </span>
                <span className="text-white/50">|</span>
                <span className="capitalize">{difficulty}</span>
                <span className="text-white/50">|</span>
                <span>
                  Video {currentIndex + 1} / {playlist.length}
                </span>
              </div>
            )}

            {/* Collapsible opt-in Focus Aid (OFF by default) */}
            <AttentionTracker
              onDistraction={handleDistraction}
              onSleep={handleSleep}
              sessionActive={sessionActive}
            />

            <Link
              href="/dashboard"
              onClick={() => setSessionActive(false)}
              className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/30 text-xs font-semibold transition-colors"
            >
              Dashboard
            </Link>
          </div>
        </header>

        {/* ── Main Grid: Left 60% / Right 40% ─────────────────── */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-5 min-h-0">
          {/* ════════════════ LEFT PANEL ════════════════ */}
          <main className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-[#8B3A62]/15 p-4 sm:p-5 space-y-4 overflow-y-auto">
            {/* Optional Focus / Break Nudge */}
            {warning && (
              <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-amber-900">{warning}</span>
                <button
                  type="button"
                  onClick={dismissWarning}
                  className="px-3 py-1 rounded-md border border-amber-400 bg-white text-amber-900 text-xs font-semibold cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {isLiveMode ? (
              <div className="space-y-4">
                {liveLoading ? (
                  <div className="p-6 bg-white border border-slate-200 rounded-xl text-xs text-slate-600">
                    Loading concept workspace...
                  </div>
                ) : liveError || !liveData?.concept ? (
                  <div className="p-6 bg-white border border-rose-200 rounded-xl space-y-2">
                    <div className="text-sm font-bold text-rose-800">Concept Unavailable</div>
                    <p className="text-xs text-rose-700">{liveError || 'Concept not found.'}</p>
                    <button
                      type="button"
                      onClick={() => void loadLiveConcept(liveConceptId)}
                      className="px-3 py-1.5 rounded-lg bg-[#8B3A62] text-white text-xs font-semibold cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Concept Header & Objectives */}
                    <section className="p-5 bg-white border-2 border-[#8B3A62] rounded-xl space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-[#8B3A62] uppercase tracking-wider">
                          {liveData.concept.courseId} · {liveData.concept.chapterId || 'core'}
                        </span>
                        <span className="text-xs font-mono px-2.5 py-0.5 rounded-full bg-[#FFF5F8] border border-rose-200 text-[#8B3A62]">
                          {masteryPct !== null
                            ? `Mastery ${masteryPct}% (${liveMastery?.evidence_count ?? 0} obs)`
                            : 'Not assessed yet'}
                        </span>
                      </div>
                      <h1 className="text-xl font-bold text-[#171717] tracking-tight">
                        {liveData.concept.title}
                      </h1>
                      {liveData.concept.description && (
                        <p className="text-xs text-slate-700 leading-relaxed">
                          {liveData.concept.description}
                        </p>
                      )}

                      {liveData.objectives.length > 0 && (
                        <div className="pt-2 border-t border-slate-100 space-y-1.5">
                          <div className="text-xs font-mono font-semibold text-slate-500 uppercase tracking-wider">
                            Learning Objectives
                          </div>
                          <ul className="space-y-1">
                            {liveData.objectives.map((obj) => (
                              <li key={obj.id} className="text-xs text-slate-700 flex items-start gap-2">
                                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#8B3A62] shrink-0" />
                                <span>{obj.statement}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {liveData.directPrerequisites.length > 0 && (
                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                          <span className="text-xs font-mono text-slate-500">Prerequisites:</span>
                          {liveData.directPrerequisites.map((p) => (
                            <button
                              key={p.prerequisiteConceptId}
                              type="button"
                              onClick={() => setLiveConceptId(p.prerequisiteConceptId)}
                              className="px-2.5 py-1 rounded-md bg-[#F5F5F0] hover:bg-[#FFF5F8] border border-slate-200 hover:border-[#8B3A62]/40 text-xs font-medium text-slate-800 cursor-pointer"
                            >
                              {p.title}
                            </button>
                          ))}
                        </div>
                      )}
                    </section>

                    {/* Approved Video Player or Honest Pending Slot */}
                    <section className="p-4 bg-white border border-slate-200 rounded-xl space-y-2">
                      <h2 className="text-sm font-bold text-[#8B3A62]">Lesson Video</h2>
                      {approvedVideos.length > 0 ? (
                        <div className="space-y-3">
                          {approvedVideos.map((vid) => (
                            <div key={vid.id} className="space-y-1.5">
                              <div className="text-xs font-semibold text-slate-800">{vid.title}</div>
                              <iframe
                                src={vid.embedUrl!}
                                title={vid.title}
                                className="w-full h-[360px] rounded-lg border border-[#8B3A62]"
                                allow="autoplay; encrypted-media"
                                allowFullScreen
                              />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="rounded-xl overflow-hidden border-2 border-dashed border-[#8B3A62]/45 bg-[#121526] text-white">
                          <div className="px-4 py-2 bg-amber-500/20 border-b border-amber-400/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-mono font-bold text-amber-200 uppercase tracking-wider">
                              Test Placeholder Video — Not Final Course Media
                            </span>
                            <span className="font-mono text-amber-100">
                              Draft slot awaiting upload
                            </span>
                          </div>
                          <div className="p-6 flex flex-col items-center justify-center text-center space-y-3 min-h-[200px]">
                            <button
                              type="button"
                              onClick={() => {
                                if (placeholderProgress >= 100) {
                                  setPlaceholderProgress(0)
                                  setPlaceholderWatched(false)
                                }
                                setPlaceholderPlaying((p) => !p)
                              }}
                              aria-label={placeholderPlaying ? 'Pause placeholder preview' : 'Play placeholder preview'}
                              className="w-14 h-14 rounded-full bg-[#8B3A62] hover:bg-[#A0466E] border border-white/30 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              {placeholderPlaying ? (
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                                  <rect x="6" y="4" width="4" height="16" />
                                  <rect x="14" y="4" width="4" height="16" />
                                </svg>
                              ) : (
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                                  <polygon points="6,4 20,12 6,20" />
                                </svg>
                              )}
                            </button>
                            <div className="space-y-1 max-w-md">
                              <div className="text-sm font-bold text-white">
                                {liveData.concept.title}
                              </div>
                              <p className="text-xs text-slate-300">
                                {placeholderWatched
                                  ? 'Placeholder preview finished (does not record mastery or real video completion).'
                                  : 'Simulated preview for end-to-end UI testing until real Google Drive links are approved.'}
                              </p>
                            </div>
                          </div>
                          <div className="px-4 py-3 bg-[#181C32] border-t border-white/10 space-y-2">
                            <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                              <div
                                className="h-full bg-[#E6A4C4] transition-all duration-300"
                                style={{ width: `${placeholderProgress}%` }}
                              />
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-mono text-slate-300">
                                Preview {placeholderProgress}%
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setPlaceholderPlaying(false)
                                  setPlaceholderProgress(100)
                                  setPlaceholderWatched(true)
                                }}
                                className="px-3 py-1 rounded-md bg-white/15 hover:bg-white/25 text-white font-semibold cursor-pointer"
                              >
                                Mark Placeholder Watched (Test)
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </section>

                    {/* Interactive Tools Panel (10 exact categories + AITE highlight) */}
                    <InteractiveToolsPanel
                      conceptId={liveConceptId}
                      conceptTitle={liveData.concept.title}
                      onOpenTutor={handleOpenTutor}
                      onOpenCodeLab={() => setRightTab('code')}
                    />

                    {/* Live Concept Assessment Runner */}
                    <ConceptAssessmentCard
                      courseId={activeCourseId}
                      conceptId={liveConceptId}
                      onMasteryUpdated={() => void loadLiveConcept(liveConceptId)}
                    />
                  </>
                )}
              </div>
            ) : (
              /* ── Legacy Static Course Flow (Preserved, Emoji-Free) ── */
              currentVideo && (
                <>
                  {screen === 'video' && (
                    <div className="space-y-3">
                      <h2 className="text-lg font-bold text-[#8B3A62]">{currentVideo.title}</h2>
                      {currentVideo.url.includes('youtube.com') ||
                      currentVideo.url.includes('youtu.be') ||
                      currentVideo.url.includes('drive.google.com') ? (
                        <>
                          <iframe
                            src={currentVideo.url.replace('/view', '/preview')}
                            title={currentVideo.title}
                            className="w-full h-[460px] rounded-xl border border-[#8B3A62]"
                            allow="autoplay; encrypted-media"
                            allowFullScreen
                          />
                          <button
                            type="button"
                            onClick={handleVideoEnd}
                            className="px-5 py-2.5 bg-[#8B3A62] hover:bg-[#6E2D4E] text-white rounded-lg text-xs font-semibold cursor-pointer"
                          >
                            Finished Watching — Take Quiz
                          </button>
                        </>
                      ) : (
                        <video
                          ref={videoRef}
                          width="100%"
                          controls
                          onEnded={handleVideoEnd}
                          className="rounded-xl border border-[#8B3A62]/30 bg-black"
                        >
                          <source src={currentVideo.url} type="video/mp4" />
                        </video>
                      )}
                      <p className="text-xs text-slate-600">
                        Watch the full lesson before taking the concept check.
                      </p>

                      <InteractiveToolsPanel
                        conceptId={mappedConceptId}
                        conceptTitle={currentVideo.title}
                        legacySimulatorUrl={currentVideo.simulatorUrl}
                        legacyFlashcardsUrl={currentVideo.flashcardsUrl}
                        onOpenTutor={handleOpenTutor}
                        onOpenCodeLab={() => setRightTab('code')}
                      />
                    </div>
                  )}

                  {screen === 'quiz_intro' && (
                    <div className="bg-white border-2 border-[#8B3A62] rounded-xl p-10 text-center space-y-4">
                      <div className="w-14 h-14 mx-auto rounded-full bg-[#FFF5F8] border border-rose-200 flex items-center justify-center text-[#8B3A62]">
                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                          <path d="M6 12v5c3 3 9 3 12 0v-5" />
                        </svg>
                      </div>
                      <h2 className="text-xl font-bold text-[#8B3A62]">Concept Check Ready</h2>
                      <p className="text-xs text-slate-700 max-w-md mx-auto leading-relaxed">
                        You finished <strong>{currentVideo.title}</strong>. Ready to check your understanding?
                      </p>
                      <button
                        type="button"
                        onClick={handleStartQuiz}
                        className="px-6 py-2.5 bg-[#8B3A62] hover:bg-[#6E2D4E] text-white rounded-lg text-sm font-semibold cursor-pointer"
                      >
                        Start Quiz
                      </button>
                    </div>
                  )}

                  {screen === 'quiz' && (
                    <div className="bg-white border-2 border-[#8B3A62] rounded-xl p-5 space-y-4">
                      <div>
                        <h2 className="text-base font-bold text-[#8B3A62]">
                          Quiz — {currentVideo.title}
                        </h2>
                        <p className="text-xs text-slate-600 font-mono">
                          Question {currentQIndex + 1} of {quizQuestions.length} · Difficulty: {difficulty}
                        </p>
                      </div>

                      {quizLoading ? (
                        <p className="text-xs text-[#8B3A62]">Loading questions...</p>
                      ) : quizQuestions.length === 0 ? (
                        <div className="space-y-2">
                          <p className="text-xs text-[#8B3A62]">Could not load questions.</p>
                          <button
                            type="button"
                            onClick={loadQuiz}
                            className="px-3 py-1.5 rounded-md bg-[#8B3A62] text-white text-xs font-semibold cursor-pointer"
                          >
                            Retry
                          </button>
                        </div>
                      ) : (
                        <>
                          <p className="text-sm font-semibold text-[#171717]">
                            {quizQuestions[currentQIndex].question}
                          </p>
                          <div className="space-y-2">
                            {quizQuestions[currentQIndex].options.map((opt, idx) => {
                              const isCorrect = idx === quizQuestions[currentQIndex].correctIndex
                              const isSelected = idx === selectedOption
                              let cls = 'bg-[#F5F5F0] border-[#8B3A62] text-[#171717]'
                              if (answered && isCorrect) {
                                cls = 'bg-[#8B3A62] border-[#8B3A62] text-white font-semibold'
                              } else if (answered && isSelected) {
                                cls = 'bg-rose-50 border-rose-500 text-rose-900'
                              } else if (isSelected) {
                                cls = 'bg-[#8B3A62] border-[#8B3A62] text-white'
                              }
                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => handleOptionSelect(idx)}
                                  className={`w-full text-left px-4 py-2.5 rounded-lg border-2 text-xs transition-colors flex items-center justify-between gap-2 cursor-pointer ${cls}`}
                                >
                                  <span>
                                    {String.fromCharCode(65 + idx)}. {opt}
                                  </span>
                                  {answered && isCorrect && (
                                    <span className="font-mono text-xs">Correct</span>
                                  )}
                                  {answered && isSelected && !isCorrect && (
                                    <span className="font-mono text-xs">Selected</span>
                                  )}
                                </button>
                              )
                            })}
                          </div>
                          {answered && (
                            <button
                              type="button"
                              onClick={handleNext}
                              className="px-5 py-2 bg-[#8B3A62] hover:bg-[#6E2D4E] text-white rounded-lg text-xs font-semibold cursor-pointer"
                            >
                              {currentQIndex < quizQuestions.length - 1
                                ? 'Next Question'
                                : 'See Result'}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {screen === 'kudos' && (
                    <div className="bg-white border-2 border-[#8B3A62] rounded-xl p-8 text-center space-y-3">
                      <div className="w-12 h-12 mx-auto rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      </div>
                      <h2 className="text-xl font-bold text-[#8B3A62]">Strong Work</h2>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        Good progress on <strong>{currentVideo.title}</strong>.{' '}
                        {!isLastVideo
                          ? 'Continue to the next concept in your sequence.'
                          : 'You reached the end of this track.'}
                      </p>
                      {!isLastVideo && (
                        <button
                          type="button"
                          onClick={goToNextVideo}
                          className="px-5 py-2.5 bg-[#8B3A62] hover:bg-[#6E2D4E] text-white rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          Next Concept
                        </button>
                      )}
                    </div>
                  )}

                  {screen === 'needs_basics' && (
                    <div className="bg-amber-50 border-2 border-amber-400 rounded-xl p-8 text-center space-y-3">
                      <h2 className="text-lg font-bold text-amber-900">
                        Strengthen Your Foundation First
                      </h2>
                      <p className="text-xs text-amber-800 leading-relaxed">
                        A prerequisite review for <strong>{currentVideo.concept}</strong> has been added to your sequence and highlighted in the Knowledge Graph:
                      </p>
                      <div className="inline-block px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-bold text-amber-900">
                        {insertedVideoTitle}
                      </div>
                      <div>
                        <button
                          type="button"
                          onClick={goToNextVideo}
                          className="mt-2 px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          Watch Basics Video
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )
            )}
          </main>

          {/* ════════════════ RIGHT PANEL: Graph / Code Lab ════════════════ */}
          <aside className="lg:col-span-2 p-4 flex flex-col min-h-[520px] gap-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRightTab('graph')}
                className={`flex-1 py-2.5 px-4 rounded-lg border-2 border-[#8B3A62] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  rightTab === 'graph'
                    ? 'bg-[#8B3A62] text-white'
                    : 'bg-white text-[#8B3A62] hover:bg-[#FFF5F8]'
                }`}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <circle cx="12" cy="12" r="9" strokeDasharray="3 3" />
                </svg>
                <span>Knowledge Graph</span>
              </button>
              <button
                type="button"
                onClick={() => setRightTab('code')}
                className={`flex-1 py-2.5 px-4 rounded-lg border-2 border-[#8B3A62] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  rightTab === 'code'
                    ? 'bg-[#8B3A62] text-white'
                    : 'bg-white text-[#8B3A62] hover:bg-[#FFF5F8]'
                }`}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <polyline points="16 18 22 12 16 6" />
                  <polyline points="8 6 2 12 8 18" />
                </svg>
                <span>Code Lab</span>
              </button>
            </div>

            <div className="flex-1 min-h-[420px] bg-white border-2 border-[#8B3A62] rounded-xl overflow-hidden">
              {rightTab === 'graph' ? (
                isLiveMode ? (
                  <div className="w-full h-full bg-[#F5F5F0] p-3 box-border">
                    <PkgSolarGraph
                      courseId={activeCourseId}
                      focusConceptId={liveConceptId}
                      onSelectConcept={(cid) => setLiveConceptId(cid)}
                    />
                  </div>
                ) : (
                  <KnowledgeGraph
                    playlist={playlist}
                    currentIndex={currentIndex}
                    newlyInsertedId={newlyInsertedId}
                  />
                )
              ) : (
                <CodePlayground />
              )}
            </div>
          </aside>
        </div>
      </div>

      {/* Collapsible AI Tutor Drawer */}
      <TutorPanel
        conceptId={mappedConceptId}
        conceptTitle={activeConceptTitle}
        open={tutorOpen}
        mode={tutorMode}
        onToggleOpen={setTutorOpen}
        onModeChange={setTutorMode}
      />

      {/* Legacy wrong-answer AxonBuddy */}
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
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F5F0] flex items-center justify-center text-sm font-medium text-[#8B3A62]">
          Loading workspace...
        </div>
      }
    >
      <LearnContent />
    </Suspense>
  )
}
