'use client'

import { useRef, useState } from 'react'

interface TutorMessage {
  role: 'learner' | 'tutor'
  content: string
  meta?: string
}

interface TutorPanelProps {
  conceptId: string | null
  conceptTitle?: string
  open: boolean
  mode: 'chat' | 'hint'
  onToggleOpen: (open: boolean) => void
  onModeChange: (mode: 'chat' | 'hint') => void
}

async function logTutorEvent(conceptId: string, eventType: 'tool_started' | 'tutor_message', payload: Record<string, unknown>) {
  try {
    await fetch('/api/v1/tools/activity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conceptId, eventType, payload }),
    })
  } catch {
    // Non-blocking activity telemetry; never mutates mastery.
  }
}

export default function TutorPanel({
  conceptId,
  conceptTitle,
  open,
  mode,
  onToggleOpen,
  onModeChange,
}: TutorPanelProps) {
  const [messages, setMessages] = useState<TutorMessage[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const startedConceptRef = useRef<string | null>(null)

  const handleSend = async () => {
    const trimmed = input.trim()
    if (!trimmed || !conceptId || streaming) return

    setError(null)
    setStreaming(true)

    const priorHistory = messages.slice(-10).map((m) => ({
      role: m.role,
      content: m.content.slice(0, 1500),
    }))

    setMessages((prev) => [...prev, { role: 'learner', content: trimmed }])
    setInput('')

    if (startedConceptRef.current !== conceptId) {
      startedConceptRef.current = conceptId
      void logTutorEvent(conceptId, 'tool_started', { tool: 'ai_tutor', mode })
    }

    try {
      const res = await fetch('/api/v1/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conceptId,
          message: trimmed,
          mode,
          history: priorHistory,
          stream: true,
        }),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        const message =
          typeof data.error === 'string'
            ? data.error
            : res.status === 503
              ? 'AI Tutor is temporarily unavailable. Your question was preserved; please retry.'
              : res.status === 409
                ? 'AI Tutor is not currently eligible for this concept.'
                : `Tutor request failed (${res.status}).`
        setMessages((prev) => prev.slice(0, -1))
        setInput(trimmed)
        setError(message)
        return
      }

      const contentType = res.headers.get('content-type') || ''
      if (contentType.includes('text/event-stream') && res.body) {
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let assembled = ''
        let addedDraft = false

        const updateTutorDraft = (text: string, meta?: string) => {
          setMessages((prev) => {
            if (!addedDraft) {
              addedDraft = true
              return [...prev, { role: 'tutor', content: text, meta }]
            }
            const next = [...prev]
            next[next.length - 1] = { role: 'tutor', content: text, meta }
            return next
          })
        }

        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const blocks = buffer.split('\n\n')
          buffer = blocks.pop() ?? ''

          for (const block of blocks) {
            let eventName = 'message'
            let dataLine = ''
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim()
              if (line.startsWith('data:')) dataLine += line.slice(5).trim()
            }
            if (!dataLine) continue
            let parsed: Record<string, unknown> = {}
            try {
              parsed = JSON.parse(dataLine)
            } catch {
              continue
            }

            if (eventName === 'delta' && typeof parsed.delta === 'string') {
              assembled += parsed.delta
              updateTutorDraft(assembled)
            } else if (eventName === 'done') {
              const finalReply = typeof parsed.reply === 'string' ? parsed.reply : assembled
              const modelUsed = typeof parsed.model_used === 'string' ? parsed.model_used : undefined
              const fallbackLevel =
                typeof parsed.fallback_level === 'string' ? parsed.fallback_level : undefined
              const meta = modelUsed ? `${modelUsed}${fallbackLevel === 'secondary' ? ' (secondary)' : ''}` : undefined
              updateTutorDraft(finalReply, meta)
              void logTutorEvent(conceptId, 'tutor_message', {
                mode,
                modelUsed: modelUsed ?? null,
                fallbackLevel: fallbackLevel ?? null,
                promptChars: trimmed.length,
              })
            } else if (eventName === 'error') {
              setError(
                typeof parsed.error === 'string'
                  ? parsed.error
                  : 'AI Tutor stream interrupted. Please retry.'
              )
              if (!assembled) {
                setMessages((prev) => prev.slice(0, -1))
                setInput(trimmed)
              }
            }
          }
        }
      } else {
        const data = await res.json()
        const replyText = typeof data.reply === 'string' ? data.reply : ''
        const meta = typeof data.model_used === 'string' ? data.model_used : undefined
        setMessages((prev) => [...prev, { role: 'tutor', content: replyText, meta }])
        void logTutorEvent(conceptId, 'tutor_message', {
          mode,
          modelUsed: meta ?? null,
          fallbackLevel: data.fallback_level ?? null,
          promptChars: trimmed.length,
        })
      }
    } catch {
      setMessages((prev) => prev.slice(0, -1))
      setInput(trimmed)
      setError('Unable to reach AI Tutor right now. Your question is saved in the input box.')
    } finally {
      setStreaming(false)
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => onToggleOpen(true)}
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#8B3A62] hover:bg-[#6E2D4E] text-white text-xs font-semibold shadow-lg transition-colors cursor-pointer"
        aria-label="Open AI Tutor panel"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        <span>AI Tutor</span>
      </button>
    )
  }

  return (
    <section
      aria-label="Collapsible AI Tutor"
      className="fixed bottom-5 right-5 z-40 w-[360px] max-w-[calc(100vw-24px)] h-[460px] max-h-[calc(100vh-100px)] bg-white border-2 border-[#8B3A62] rounded-2xl shadow-xl flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3 bg-[#8B3A62] text-white flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-bold leading-tight">AI Tutor</div>
          <div className="text-xs text-white/85 truncate">
            {conceptTitle ? `Grounded: ${conceptTitle}` : 'Socratic hint-first guide'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onToggleOpen(false)}
          aria-label="Collapse AI Tutor panel"
          className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>
      </div>

      {/* Mode toggle */}
      <div className="px-3 py-2 bg-[#F5F5F0] border-b border-slate-200 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onModeChange('chat')}
          className={`flex-1 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            mode === 'chat'
              ? 'bg-[#8B3A62] text-white'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          Socratic Chat
        </button>
        <button
          type="button"
          onClick={() => onModeChange('hint')}
          className={`flex-1 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            mode === 'hint'
              ? 'bg-[#8B3A62] text-white'
              : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          Progressive Hint
        </button>
      </div>

      {/* Transcript */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-white">
        {!conceptId ? (
          <div className="p-3 rounded-lg bg-[#F5F5F0] border border-slate-200 text-xs text-slate-700 leading-relaxed">
            Select a mapped DSA concept to start a grounded AI Tutor session.
          </div>
        ) : messages.length === 0 ? (
          <div className="p-3 rounded-lg bg-[#F5F5F0] border border-slate-200 text-xs text-slate-700 leading-relaxed">
            Ask a question or request a hint. Responses are grounded in approved course objectives and never alter mastery.
          </div>
        ) : (
          messages.map((msg, idx) => (
            <div
              key={idx}
              className={`rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                msg.role === 'learner'
                  ? 'ml-8 bg-[#8B3A62] text-white'
                  : 'mr-6 bg-[#F5F5F0] border border-slate-200 text-[#171717]'
              }`}
            >
              <div>{msg.content}</div>
              {msg.meta && (
                <div className="mt-1 text-xs font-mono text-slate-500">{msg.meta}</div>
              )}
            </div>
          ))
        )}

        {error && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
            {error}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="p-3 border-t border-slate-200 bg-white space-y-2">
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void handleSend()
              }
            }}
            disabled={!conceptId || streaming}
            maxLength={2000}
            placeholder={
              mode === 'hint'
                ? 'Describe where you are stuck...'
                : 'Ask about this concept...'
            }
            className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 text-xs text-[#171717] placeholder:text-slate-400 focus:outline-none focus:border-[#8B3A62] disabled:bg-slate-50"
          />
          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={!conceptId || streaming || !input.trim()}
            className="px-3.5 py-2 rounded-lg bg-[#8B3A62] hover:bg-[#6E2D4E] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            {streaming ? 'Sending' : 'Send'}
          </button>
        </div>
        <div className="text-xs text-slate-500">
          Do not include personal details in tutor messages.
        </div>
      </div>
    </section>
  )
}
