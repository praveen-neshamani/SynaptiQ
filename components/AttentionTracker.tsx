'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import * as faceapi from 'face-api.js'

interface AttentionTrackerProps {
  onDistraction: () => void
  onSleep: () => void
  sessionActive?: boolean
}

type TrackerState = 'off' | 'loading' | 'active' | 'paused' | 'error'

const MODEL_URL = '/models'
const DETECT_INTERVAL_MS = 200
const EAR_THRESHOLD = 0.2
const CLOSED_FRAMES = 6 // ~1.2s at 5fps
const NO_FACE_THRESHOLD = 15 // ~3s at 5fps

export default function AttentionTracker({
  onDistraction,
  onSleep,
  sessionActive = true,
}: AttentionTrackerProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const inFlightRef = useRef(false)
  const isMountedRef = useRef(true)
  const modelsLoadedRef = useRef(false)
  const pausedRef = useRef(false)
  const onDistractionRef = useRef(onDistraction)
  const onSleepRef = useRef(onSleep)

  const [expanded, setExpanded] = useState(false)
  const [consented, setConsented] = useState(false)
  const [status, setStatus] = useState<TrackerState>('off')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [attentionScore, setAttentionScore] = useState<number | null>(null)
  const [earLabel, setEarLabel] = useState<string>('--')

  useEffect(() => {
    onDistractionRef.current = onDistraction
    onSleepRef.current = onSleep
  }, [onDistraction, onSleep])

  const stopTracking = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
    inFlightRef.current = false
    pausedRef.current = false
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    if (isMountedRef.current) {
      setStatus('off')
      setAttentionScore(null)
      setEarLabel('--')
    }
  }, [])

  const startTracking = useCallback(async () => {
    if (!consented) return
    setErrorMsg(null)
    setStatus('loading')
    pausedRef.current = false

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setStatus('error')
      setErrorMsg('Camera API unavailable in this browser. Learning continues normally.')
      return
    }

    try {
      if (!modelsLoadedRef.current) {
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
          faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
        ])
        modelsLoadedRef.current = true
      }

      if (!isMountedRef.current) return

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 320, height: 240, facingMode: 'user' },
        audio: false,
      })

      if (!isMountedRef.current || !videoRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      streamRef.current = stream
      videoRef.current.srcObject = stream
      await videoRef.current.play()
      setStatus('active')

      let noFaceCount = 0
      let closedEyeFrames = 0

      if (intervalRef.current) clearInterval(intervalRef.current)
      intervalRef.current = setInterval(async () => {
        if (
          !isMountedRef.current ||
          !videoRef.current ||
          pausedRef.current ||
          inFlightRef.current ||
          document.visibilityState === 'hidden'
        ) {
          return
        }

        inFlightRef.current = true
        try {
          const detection = await faceapi
            .detectSingleFace(
              videoRef.current,
              new faceapi.TinyFaceDetectorOptions({
                inputSize: 224,
                scoreThreshold: 0.5,
              })
            )
            .withFaceLandmarks(true)

          if (!isMountedRef.current || pausedRef.current) return

          if (!detection) {
            noFaceCount += 1
            setEarLabel('no face')
            setAttentionScore(20)
            if (noFaceCount >= NO_FACE_THRESHOLD) {
              onDistractionRef.current()
              noFaceCount = 0
            }
            return
          }

          noFaceCount = 0
          const landmarks = detection.landmarks
          const leftEAR = calculateEAR(landmarks.getLeftEye())
          const rightEAR = calculateEAR(landmarks.getRightEye())
          const avgEAR = (leftEAR + rightEAR) / 2

          setEarLabel(avgEAR.toFixed(2))

          let score = 85
          if (avgEAR < 0.18) {
            score = 20 + (avgEAR / 0.18) * 15
          } else if (avgEAR < 0.2) {
            score = 35 + ((avgEAR - 0.18) / 0.02) * 20
          } else if (avgEAR < 0.23) {
            score = 55 + ((avgEAR - 0.2) / 0.03) * 25
          } else {
            score = 80 + Math.min(15, ((avgEAR - 0.23) / 0.07) * 15)
          }
          setAttentionScore(Math.round(Math.max(20, Math.min(95, score))))

          if (avgEAR < EAR_THRESHOLD) {
            closedEyeFrames += 1
            if (closedEyeFrames >= CLOSED_FRAMES) {
              onSleepRef.current()
              closedEyeFrames = 0
            }
          } else {
            closedEyeFrames = 0
          }
        } catch {
          // Ignore single-frame decode hiccups; learning continues uninterrupted.
        } finally {
          inFlightRef.current = false
        }
      }, DETECT_INTERVAL_MS)
    } catch (err) {
      stopTracking()
      setStatus('error')
      const message =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Camera permission denied. Learning continues normally without focus tracking.'
          : 'Camera or local model unavailable. Learning continues normally.'
      setErrorMsg(message)
    }
  }, [consented, stopTracking])

  const togglePause = () => {
    if (status === 'active') {
      pausedRef.current = true
      streamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = false
      })
      setStatus('paused')
    } else if (status === 'paused') {
      pausedRef.current = false
      streamRef.current?.getVideoTracks().forEach((t) => {
        t.enabled = true
      })
      setStatus('active')
    }
  }

  // Auto-stop when session ends, page unloads, or component unmounts.
  useEffect(() => {
    if (!sessionActive && status !== 'off') {
      stopTracking()
    }
  }, [sessionActive, status, stopTracking])

  useEffect(() => {
    isMountedRef.current = true
    const handlePageHide = () => stopTracking()
    window.addEventListener('pagehide', handlePageHide)
    return () => {
      isMountedRef.current = false
      window.removeEventListener('pagehide', handlePageHide)
      stopTracking()
    }
  }, [stopTracking])

  const statusDotClass =
    status === 'active'
      ? 'bg-emerald-500'
      : status === 'paused'
        ? 'bg-amber-500'
        : status === 'loading'
          ? 'bg-sky-500'
          : status === 'error'
            ? 'bg-rose-500'
            : 'bg-slate-400'

  const statusText =
    status === 'active'
      ? 'On'
      : status === 'paused'
        ? 'Paused'
        : status === 'loading'
          ? 'Starting'
          : status === 'error'
            ? 'Unavailable'
            : 'Off'

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        aria-label="Toggle optional local focus camera tracker"
        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/30 text-white text-xs font-semibold transition-colors cursor-pointer"
      >
        <span className={`w-2 h-2 rounded-full ${statusDotClass}`} aria-hidden="true" />
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M23 7l-7 5 7 5V7z" />
          <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
        </svg>
        <span>Focus Aid: {statusText}</span>
      </button>

      {expanded && (
        <div
          className="absolute right-0 mt-2 w-80 bg-white text-[#171717] rounded-xl border border-slate-200 shadow-lg p-4 z-50 space-y-3"
          role="dialog"
          aria-label="Optional local focus camera settings"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#8B3A62]">Optional Focus Aid</h3>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Off by default. Processed locally in your browser using local models. No video
                is recorded or uploaded, and it never affects mastery or grades.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Collapse focus aid panel"
              className="p-1 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>

          <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={consented}
              onChange={(e) => {
                setConsented(e.target.checked)
                if (!e.target.checked && status !== 'off') stopTracking()
              }}
              className="mt-0.5 accent-[#8B3A62]"
            />
            <span>
              I opt in to local browser-only camera processing for optional focus nudges.
            </span>
          </label>

          {/* Hidden/compact preview element stays mounted only when expanded or active */}
          <div
            className={`flex items-center gap-3 p-2 rounded-lg bg-[#F5F5F0] border border-slate-200 ${
              status === 'active' || status === 'paused' || status === 'loading' ? '' : 'hidden'
            }`}
          >
            <video
              ref={videoRef}
              muted
              playsInline
              className="w-24 h-18 rounded-md border border-[#8B3A62]/40 bg-slate-900 object-cover -scale-x-100"
            />
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center justify-between text-xs font-semibold text-[#8B3A62]">
                <span>{status === 'paused' ? 'Paused' : status === 'loading' ? 'Starting...' : 'Local Preview'}</span>
                {attentionScore !== null && (
                  <span className="font-mono tabular-nums">{attentionScore}%</span>
                )}
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${attentionScore ?? 0}%`,
                    background:
                      (attentionScore ?? 0) > 70
                        ? '#16a34a'
                        : (attentionScore ?? 0) > 40
                          ? '#d97706'
                          : '#dc2626',
                  }}
                />
              </div>
              <div className="text-xs font-mono text-slate-600">EAR: {earLabel}</div>
            </div>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            {status === 'off' || status === 'error' ? (
              <button
                type="button"
                disabled={!consented}
                onClick={startTracking}
                className="flex-1 py-2 px-3 rounded-lg bg-[#8B3A62] hover:bg-[#6E2D4E] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Enable Camera
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={togglePause}
                  className="flex-1 py-2 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
                >
                  {status === 'paused' ? 'Resume' : 'Pause'}
                </button>
                <button
                  type="button"
                  onClick={stopTracking}
                  className="flex-1 py-2 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Stop
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function calculateEAR(eye: faceapi.Point[]): number {
  if (eye.length !== 6) return 0
  const v1 = distance(eye[1], eye[5])
  const v2 = distance(eye[2], eye[4])
  const h = distance(eye[0], eye[3])
  return h > 0 ? (v1 + v2) / (2.0 * h) : 0
}

function distance(p1: faceapi.Point, p2: faceapi.Point): number {
  return Math.hypot(p1.x - p2.x, p1.y - p2.y)
}
