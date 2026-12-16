'use client'

import { useState, useRef, useEffect, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import AttentionTracker from '@/components/learning/AttentionTracker'
import KnowledgeGraph from '@/components/learning/KnowledgeGraph'
import CodePlayground from '@/components/learning/CodePlayground'
import VisualTracer from '@/components/learning/VisualTracer'
import AxonBuddy from '@/components/learning/AxonBuddy'
import { getCourse } from '@/lib/courses/registry'
import { CourseVideo, QuizQuestion } from '@/lib/courses/types'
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

type Screen = 'video' | 'quiz_intro' | 'quiz' | 'kudos' | 'needs_basics'

function LearnContent() {
  const { user } = useAuth()
  const searchParams = useSearchParams()
  const courseId = searchParams.get('course') || 'tree-graph-traversals'
  const course = getCourse(courseId)

  if (!course) {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: '#ef4444' }}>
        <h1>Course not found</h1>
        <p>The course "{courseId}" does not exist.</p>
      </div>
    )
  }

  const [playlist, setPlaylist] = useState<CourseVideo[]>([...course.mainVideos])
  const [currentIndex, setCurrentIndex] = useState(0)

  // ── AxonBuddy State ───────────────────────────────────────
  const [showAxonBuddy, setShowAxonBuddy] = useState(false)
  const [axonBuddyData, setAxonBuddyData] = useState<{
    correctAnswer: string
    explanation: string
  } | null>(null)

  // ── Screen ────────────────────────────────────────────────
  const [screen, setScreen] = useState<Screen>('video')
  const [showVisualTracer, setShowVisualTracer] = useState(false)

  // ── Quiz ──────────────────────────────────────────────────
  const [quizQuestions, setQuizQuestions]   = useState<QuizQuestion[]>([])
  const [quizLoading, setQuizLoading]       = useState(false)
  const [currentQIndex, setCurrentQIndex]   = useState(0)
  const [selectedOption, setSelectedOption] = useState<number | null>(null)
  const [answered, setAnswered]             = useState(false)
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

  // ── Reset when video changes ──────────────────────────────
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.load()
      videoRef.current.play().catch(() => {})
    }
    setScreen('video')
    setWarning('')
  }, [currentIndex])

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
  const handleStartQuiz = async () => {
    setScreen('quiz')
    setCurrentQIndex(0)
    setCorrectCount(0)
    setSelectedOption(null)
    setAnswered(false)
    await loadQuiz()
  }

  // ── Load AI quiz (fallback to static) ─────────────────────
  const loadQuiz = async () => {
    setQuizLoading(true)
    // Always use fallback quizzes with explanations (no AI generation)
    setQuizQuestions(course.quizzes[currentVideo.id] || [])
    setQuizLoading(false)
  }

  // ── Answer selected ───────────────────────────────────────
  const handleOptionSelect = async (index: number) => {
    if (answered) return
    setSelectedOption(index)
    setAnswered(true)
    
    const isCorrect = index === quizQuestions[currentQIndex].correctIndex
    
    if (isCorrect) {
      setCorrectCount((c) => c + 1)
      setExplanation('')
    } else {
      // Wrong answer - show AxonBuddy with explanation
      const currentQ = quizQuestions[currentQIndex]
      const correctAns = currentQ.options[currentQ.correctIndex]
      const exp = currentQ.explanation || 'Review the video content to understand this concept better.'
      
      console.log('AxonBuddy Data:', { correctAns, exp, hasExplanation: !!currentQ.explanation })
      
      setAxonBuddyData({
        correctAnswer: correctAns,
        explanation: exp,
      })
      setShowAxonBuddy(true)
    }
  }

  // ── Next question / end of quiz ───────────────────────────
  const handleNext = async () => {
    const isLastQ = currentQIndex >= quizQuestions.length - 1

    if (!isLastQ) {
      setCurrentQIndex((i) => i + 1)
      setSelectedOption(null)
      setAnswered(false)
      setExplanation('')
      return
    }

    // Check if ANY question was answered wrong
    const currentCorrect = selectedOption === quizQuestions[currentQIndex].correctIndex
    const anyMistake = correctCount < quizQuestions.length - 1 || !currentCorrect
    const totalCorrect = correctCount + (currentCorrect ? 1 : 0)
    const scorePct = Math.round((totalCorrect / Math.max(quizQuestions.length, 1)) * 100)

    // Save quiz attempt & module progress to Supabase
    if (user?.id) {
      saveQuizAttempt({
        user_id: user.id,
        course_id: courseId,
        module_id: currentVideo.id,
        questions: quizQuestions.map((q, idx) => ({
          question: q.question,
          options: q.options,
          correctIndex: q.correctIndex,
          selectedIndex: idx === currentQIndex ? (selectedOption ?? 0) : 0,
          isCorrect: idx === currentQIndex ? currentCorrect : true,
        })),
        score: scorePct,
        total_questions: quizQuestions.length,
        weak_concepts: anyMistake ? [currentVideo.concept] : [],
      }).catch((err) => console.warn('Could not save quiz attempt:', err))

      updateModuleProgress({
        user_id: user.id,
        course_id: courseId,
        module_id: currentVideo.id,
        status: !anyMistake ? 'completed' : 'in_progress',
        video_watched: true,
        quiz_passed: !anyMistake,
        score: scorePct,
        completed_at: !anyMistake ? new Date().toISOString() : null,
      }).catch((err) => console.warn('Could not save module progress:', err))
    }

    if (!anyMistake) {
      // Perfect score - increase difficulty and streak
      if (difficulty !== 'hard') {
        setDifficulty(difficulty === 'easy' ? 'medium' : 'hard')
      }
      setStreak(prev => prev + 1)
      setScreen('kudos')
    } else {
      // ANY mistake → lower difficulty and reset streak
      setStreak(0)
      
      // Direct mapping: BFS→queue, DFS→stack, BST→tree
      const fundamentalMap: Record<string, string> = {
        'bfs': 'queue',
        'dfs': 'stack',
        'bst': 'tree',
      }
      
      const weakKey = fundamentalMap[currentVideo.id]
      const fundVideo = weakKey ? course.fundamentals[weakKey] : null

      if (fundVideo) {
        const alreadyInserted = playlist.some((v) => v.id === fundVideo.id)
        
        if (!alreadyInserted) {
          const newPlaylist = [...playlist]
          newPlaylist.splice(currentIndex + 1, 0, {
            ...fundVideo,
            insertedAfter: currentVideo.id,
          })
          setPlaylist(newPlaylist)
          setNewlyInsertedId(fundVideo.id)
        }
        setInsertedVideoTitle(fundVideo.title)
        setScreen('needs_basics')
      } else {
        // No fundamental found, just continue
        setScreen('kudos')
      }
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
                  Quiz — {currentVideo.title}
                </h2>
                <p style={{ margin: '0 0 16px', fontSize: 12, color: '#2d2d2d' }}>
                  Question {currentQIndex + 1} of {quizQuestions.length}
                  &nbsp;·&nbsp;Difficulty: {difficulty}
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
                      onClick={loadQuiz}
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
                        const isCorrect = idx === quizQuestions[currentQIndex].correctIndex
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
                    {answered && selectedOption !== null && selectedOption !== quizQuestions[currentQIndex].correctIndex && (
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
                        style={{
                          marginTop: 16,
                          padding: '10px 22px',
                          background: '#8B3A62',
                          color: '#fff',
                          border: 'none',
                          borderRadius: 8,
                          cursor: 'pointer',
                          fontWeight: 600,
                          fontSize: 14,
                        }}
                      >
                        {currentQIndex < quizQuestions.length - 1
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
                SCREEN 5 — NEEDS BASICS (fundamentals inserted)
            ════════════════════════════════════════════════════ */}
            {screen === 'needs_basics' && (
              <div style={{
                background: 'rgba(69,26,3,0.4)',
                border: '1px solid rgba(245,158,11,0.4)',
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
                  background: 'rgba(245,158,11,0.15)',
                  color: '#f59e0b',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginBottom: 8,
                }}>
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                  </svg>
                </div>
                <h2 style={{ color: '#fbbf24', fontSize: 20, margin: '6px 0' }}>
                  Reinforcing Foundational Concept
                </h2>
                <p style={{ color: '#fde68a', fontSize: 14, lineHeight: 1.6 }}>
                  Diagnostic assessment identified an opportunity to reinforce <b>{currentVideo.concept}</b>.<br />
                  A prerequisite module has been attached to your learning pathway:
                </p>
                <p style={{
                  margin: '8px 0 0',
                  fontSize: 15,
                  fontWeight: 700,
                  color: '#f59e0b',
                  background: 'rgba(245,158,11,0.1)',
                  borderRadius: 8,
                  padding: '8px 12px',
                  display: 'inline-block',
                }}>
                  {insertedVideoTitle}
                </p>
                <p style={{ color: '#fbbf24', fontSize: 12, marginTop: 8 }}>
                  Complete the fundamental module, then re-attempt this assessment.
                </p>
                <p style={{ color: '#9ca3af', fontSize: 12, marginBottom: 12 }}>
                  Check the knowledge graph on the right to view the newly linked node.
                </p>
                <button
                  onClick={goToNextVideo}
                  style={{
                    padding: '10px 22px',
                    background: '#d97706',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 8,
                    cursor: 'pointer',
                    fontWeight: 600,
                    fontSize: 14,
                  }}
                >
                  Watch Basics Video →
                </button>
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