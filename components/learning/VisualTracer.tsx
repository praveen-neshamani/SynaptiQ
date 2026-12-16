'use client'

import { useState, useEffect, useMemo } from 'react'
import { DSA_TRACER_TOPICS, generateDsaTrace } from '@/lib/tracer/dsa-tracers'
import { traceCustomPython } from '@/lib/tracer/custom-python-tracer'
import { TraceResult, VisualState } from '@/lib/tracer/types'

interface VisualTracerProps {
  activeTopicId?: string
}

const DEFAULT_CUSTOM_CODE = `nums = [10, 20, 30, 40]
total = 0
for i in range(len(nums)):
    total += nums[i]
print("Sum is", total)`

function VisualCanvas({ visual }: { visual: VisualState }) {
  if (visual.kind === 'array') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {visual.label && (
          <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            {visual.label}
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end', paddingTop: 18 }}>
          {visual.items.map((val, idx) => {
            const isComparing = visual.comparing?.includes(idx)
            const isSwapped = visual.swapped?.includes(idx)
            const isSorted = visual.sortedUntil !== undefined && idx <= visual.sortedUntil

            const pointerLabels = Object.entries(visual.pointers || {})
              .filter(([, pIdx]) => pIdx === idx)
              .map(([name]) => name)

            let bg = '#ffffff'
            let border = '#cbd5e1'
            let textColor = '#1e293b'

            if (isSwapped) {
              bg = '#dcfce7'
              border = '#16a34a'
              textColor = '#14532d'
            } else if (isComparing) {
              bg = '#fef3c7'
              border = '#d97706'
              textColor = '#78350f'
            } else if (isSorted) {
              bg = '#fdf2f8'
              border = '#8B3A62'
              textColor = '#8B3A62'
            }

            return (
              <div key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, position: 'relative' }}>
                {pointerLabels.length > 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      top: -20,
                      fontSize: 12,
                      fontWeight: 700,
                      color: '#8B3A62',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {pointerLabels.join(',')}
                  </div>
                )}
                <div
                  style={{
                    minWidth: 42,
                    height: 42,
                    padding: '0 8px',
                    borderRadius: 8,
                    border: `2px solid ${border}`,
                    background: bg,
                    color: textColor,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: 14,
                    fontFamily: 'var(--font-mono), monospace',
                    transition: 'all 0.25s ease',
                  }}
                >
                  {String(val)}
                </div>
                <span style={{ fontSize: 12, color: '#64748b', fontFamily: 'var(--font-mono), monospace' }}>
                  [{idx}]
                </span>
              </div>
            )
          })}
        </div>
      </div>
    )
  }

  if (visual.kind === 'queue') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#64748b', fontWeight: 600 }}>
          <span>FRONT (Dequeue)</span>
          <span>REAR (Enqueue)</span>
        </div>
        <div
          style={{
            display: 'flex',
            gap: 8,
            minHeight: 52,
            padding: 10,
            borderRadius: 8,
            border: '2px dashed #cbd5e1',
            background: '#ffffff',
            alignItems: 'center',
            overflowX: 'auto',
          }}
        >
          {visual.items.length === 0 ? (
            <span style={{ fontSize: 12, color: '#94a3b8' }}>Queue is empty</span>
          ) : (
            visual.items.map((item, idx) => (
              <div
                key={`${item}-${idx}`}
                style={{
                  padding: '8px 12px',
                  borderRadius: 6,
                  background: idx === 0 ? '#8B3A62' : '#f1f5f9',
                  color: idx === 0 ? '#ffffff' : '#1e293b',
                  fontWeight: 600,
                  fontSize: 12,
                  whiteSpace: 'nowrap',
                }}
              >
                {String(item)}
              </div>
            ))
          )}
        </div>
      </div>
    )
  }

  if (visual.kind === 'stack') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>TOP (Push / Pop)</span>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column-reverse',
            gap: 6,
            width: 180,
            minHeight: 90,
            padding: 10,
            borderRadius: 8,
            border: '2px solid #cbd5e1',
            borderTop: 'none',
            background: '#ffffff',
          }}
        >
          {visual.items.length === 0 ? (
            <span style={{ fontSize: 12, color: '#94a3b8', textAlign: 'center' }}>Empty Stack</span>
          ) : (
            visual.items.map((item, idx) => {
              const isTop = idx === visual.items.length - 1
              return (
                <div
                  key={`${item}-${idx}`}
                  style={{
                    padding: '6px 10px',
                    borderRadius: 6,
                    background: isTop ? '#8B3A62' : '#f1f5f9',
                    color: isTop ? '#ffffff' : '#1e293b',
                    fontWeight: 600,
                    fontSize: 12,
                    textAlign: 'center',
                  }}
                >
                  {String(item)} {isTop ? '(Top)' : ''}
                </div>
              )
            })
          )}
        </div>
      </div>
    )
  }

  if (visual.kind === 'graph' || visual.kind === 'tree') {
    const nodeMap = new Map(visual.nodes.map((n) => [n.id, n]))
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <svg viewBox="0 0 360 205" style={{ width: '100%', minHeight: 175, maxHeight: 220, background: '#ffffff', borderRadius: 8, border: '1px solid #e2e8f0' }}>
          {visual.nodes.length === 0 && (
            <text
              x="180"
              y="105"
              textAnchor="middle"
              fontSize="12"
              fontWeight="600"
              fill="#64748b"
            >
              Empty tree (root = None) — click Next or Play
            </text>
          )}
          {visual.edges.map(([from, to], idx) => {
            const a = nodeMap.get(from)
            const b = nodeMap.get(to)
            if (!a || !b) return null
            return (
              <line
                key={idx}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="#cbd5e1"
                strokeWidth="2.2"
              />
            )
          })}
          {visual.nodes.map((node) => {
            let fill = '#f8fafc'
            let stroke = '#94a3b8'
            let text = '#1e293b'

            if (node.state === 'current') {
              fill = '#8B3A62'
              stroke = '#6E2D4E'
              text = '#ffffff'
            } else if (node.state === 'visited') {
              fill = '#dcfce7'
              stroke = '#16a34a'
              text = '#14532d'
            } else if ('state' in node && node.state === 'queued') {
              fill = '#fef3c7'
              stroke = '#d97706'
              text = '#78350f'
            }

            return (
              <g key={node.id}>
                <circle cx={node.x} cy={node.y} r="18" fill={fill} stroke={stroke} strokeWidth="2.5" />
                <text
                  x={node.x}
                  y={node.y + 4}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="700"
                  fill={text}
                >
                  {'label' in node ? String(node.label) : node.id}
                </text>
              </g>
            )
          })}
        </svg>

        {visual.kind === 'graph' && (
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 6, padding: '4px 8px' }}>
              <strong style={{ color: '#8B3A62' }}>{visual.frontierLabel}:</strong>{' '}
              [{visual.frontier.join(', ')}]
            </div>
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 6, padding: '4px 8px' }}>
              <strong style={{ color: '#16a34a' }}>Order:</strong>{' '}
              {visual.order.length > 0 ? visual.order.join(' → ') : '—'}
            </div>
          </div>
        )}
      </div>
    )
  }

  return null
}

export default function VisualTracer({ activeTopicId }: VisualTracerProps) {
  const defaultTopic =
    activeTopicId && DSA_TRACER_TOPICS.some((t) => t.id === activeTopicId)
      ? activeTopicId
      : 'bfs'

  const [sourceMode, setSourceMode] = useState<'guided' | 'custom'>('guided')
  const [topicId, setTopicId] = useState<string>(defaultTopic)
  const [arrayInput, setArrayInput] = useState<string>('12, 11, 13, 5, 6')
  const [customCode, setCustomCode] = useState<string>(DEFAULT_CUSTOM_CODE)
  const [submittedCustomCode, setSubmittedCustomCode] = useState<string>(DEFAULT_CUSTOM_CODE)
  const [stepIdx, setStepIdx] = useState<number>(0)
  const [isPlaying, setIsPlaying] = useState<boolean>(false)
  const [speedMs, setSpeedMs] = useState<number>(1100)

  const topicMeta = DSA_TRACER_TOPICS.find((t) => t.id === topicId) || DSA_TRACER_TOPICS[0]

  // Sync when lesson changes
  useEffect(() => {
    if (activeTopicId && DSA_TRACER_TOPICS.some((t) => t.id === activeTopicId)) {
      const meta = DSA_TRACER_TOPICS.find((t) => t.id === activeTopicId)
      setTopicId(activeTopicId)
      if (meta?.defaultArray) {
        setArrayInput(meta.defaultArray.join(', '))
      }
      setStepIdx(0)
      setIsPlaying(false)
    }
  }, [activeTopicId])

  const traceResult: TraceResult = useMemo(() => {
    if (sourceMode === 'custom') {
      return traceCustomPython(submittedCustomCode)
    }
    const parsedArr = arrayInput
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => !Number.isNaN(n))
    return generateDsaTrace(topicId, parsedArr.length >= 2 ? parsedArr : undefined)
  }, [sourceMode, topicId, arrayInput, submittedCustomCode])

  const steps = traceResult.steps
  const safeIdx = Math.min(stepIdx, Math.max(0, steps.length - 1))
  const currentStep = steps[safeIdx]
  const codeLines = traceResult.code.split('\n')

  useEffect(() => {
    if (!isPlaying) return
    if (safeIdx >= steps.length - 1) {
      setIsPlaying(false)
      return
    }
    const timer = setTimeout(() => {
      setStepIdx((prev) => Math.min(prev + 1, steps.length - 1))
    }, speedMs)
    return () => clearTimeout(timer)
  }, [isPlaying, safeIdx, steps.length, speedMs])

  const handleTopicSelect = (nextId: string) => {
    const meta = DSA_TRACER_TOPICS.find((t) => t.id === nextId)
    setTopicId(nextId)
    if (meta?.defaultArray) setArrayInput(meta.defaultArray.join(', '))
    setStepIdx(0)
    setIsPlaying(false)
  }

  const handleRunCustomTrace = () => {
    setSubmittedCustomCode(customCode)
    setStepIdx(0)
    setIsPlaying(false)
  }

  const pythonTutorUrl = `https://pythontutor.com/visualize.html#code=${encodeURIComponent(
    traceResult.code
  )}&cumulative=false&curInstr=0&heapPrimitives=nevernest&mode=display&origin=opt-frontend.js&py=311`

  return (
    <div style={{ display: 'flex', flexDirection: 'column', background: '#F5F5F0' }}>
      {/* Mode & Topic Bar */}
      <div
        style={{
          padding: '8px 12px',
          background: '#ffffff',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            onClick={() => {
              setSourceMode('guided')
              setStepIdx(0)
              setIsPlaying(false)
            }}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              border: '1px solid #8B3A62',
              background: sourceMode === 'guided' ? '#8B3A62' : '#ffffff',
              color: sourceMode === 'guided' ? '#ffffff' : '#8B3A62',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Guided DSA Visuals
          </button>
          <button
            onClick={() => {
              setSourceMode('custom')
              setStepIdx(0)
              setIsPlaying(false)
            }}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              border: '1px solid #8B3A62',
              background: sourceMode === 'custom' ? '#8B3A62' : '#ffffff',
              color: sourceMode === 'custom' ? '#ffffff' : '#8B3A62',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Trace My Own Code
          </button>

          {sourceMode === 'guided' && (
            <select
              value={topicId}
              onChange={(e) => handleTopicSelect(e.target.value)}
              style={{
                fontSize: 12,
                padding: '4px 8px',
                borderRadius: 6,
                border: '1px solid #cbd5e1',
                background: '#f8fafc',
                color: '#1e293b',
                fontWeight: 600,
              }}
            >
              {DSA_TRACER_TOPICS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          )}
        </div>

        <a
          href={pythonTutorUrl}
          target="_blank"
          rel="noopener noreferrer"
          style={{ fontSize: 12, color: '#64748b', textDecoration: 'underline', fontWeight: 500 }}
        >
          Python Tutor (Advanced)
        </a>
      </div>

      {/* Custom Array Input for Sorting/Heap/Array */}
      {sourceMode === 'guided' && topicMeta.supportsArrayInput && (
        <div
          style={{
            padding: '6px 12px',
            background: '#FFF5F8',
            borderBottom: '1px solid #f3d5e2',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 600, color: '#8B3A62' }}>Try your own numbers:</span>
          <input
            type="text"
            value={arrayInput}
            onChange={(e) => {
              setArrayInput(e.target.value)
              setStepIdx(0)
              setIsPlaying(false)
            }}
            placeholder="e.g. 12, 4, 9, 2"
            style={{
              flex: 1,
              fontSize: 12,
              padding: '3px 8px',
              borderRadius: 6,
              border: '1px solid #d8b4c4',
              background: '#ffffff',
              fontFamily: 'var(--font-mono), monospace',
            }}
          />
        </div>
      )}

      {/* Custom Python Editor */}
      {sourceMode === 'custom' && (
        <div style={{ padding: '8px 12px', background: '#1e293b', borderBottom: '1px solid #334155', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: '#e2e8f0', fontWeight: 500 }}>
              Edit Python code below. Errors stop on the exact failing line with a hint.
            </span>
            <button
              onClick={handleRunCustomTrace}
              style={{
                padding: '4px 12px',
                borderRadius: 6,
                border: 'none',
                background: '#8B3A62',
                color: '#ffffff',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Trace This Code
            </button>
          </div>
          <textarea
            value={customCode}
            onChange={(e) => setCustomCode(e.target.value)}
            rows={5}
            spellCheck={false}
            style={{
              width: '100%',
              background: '#0f172a',
              color: '#f8fafc',
              border: '1px solid #475569',
              borderRadius: 6,
              padding: 8,
              fontFamily: 'var(--font-mono), monospace',
              fontSize: 12,
              lineHeight: 1.45,
              resize: 'vertical',
            }}
          />
        </div>
      )}

      {/* Playback Controls */}
      <div
        style={{
          padding: '8px 12px',
          background: '#ffffff',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            onClick={() => {
              setIsPlaying(false)
              setStepIdx((p) => Math.max(0, p - 1))
            }}
            disabled={safeIdx === 0}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: safeIdx === 0 ? '#94a3b8' : '#1e293b',
              fontSize: 12,
              fontWeight: 600,
              cursor: safeIdx === 0 ? 'not-allowed' : 'pointer',
            }}
          >
            Prev
          </button>
          <button
            onClick={() => setIsPlaying((p) => !p)}
            disabled={steps.length <= 1}
            style={{
              padding: '4px 12px',
              borderRadius: 6,
              border: 'none',
              background: '#8B3A62',
              color: '#ffffff',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            onClick={() => {
              setIsPlaying(false)
              setStepIdx((p) => Math.min(steps.length - 1, p + 1))
            }}
            disabled={safeIdx >= steps.length - 1}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: safeIdx >= steps.length - 1 ? '#94a3b8' : '#1e293b',
              fontSize: 12,
              fontWeight: 600,
              cursor: safeIdx >= steps.length - 1 ? 'not-allowed' : 'pointer',
            }}
          >
            Next
          </button>
          <button
            onClick={() => {
              setIsPlaying(false)
              setStepIdx(0)
            }}
            style={{
              padding: '4px 8px',
              borderRadius: 6,
              border: '1px solid #e2e8f0',
              background: '#f8fafc',
              color: '#475569',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Reset
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {traceResult.hasError && (
            <button
              onClick={() => {
                setIsPlaying(false)
                setStepIdx(steps.length - 1)
              }}
              style={{
                padding: '3px 8px',
                borderRadius: 6,
                border: '1px solid #fca5a5',
                background: '#fef2f2',
                color: '#b91c1c',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Jump to Error
            </button>
          )}
          <select
            value={speedMs}
            onChange={(e) => setSpeedMs(Number(e.target.value))}
            style={{ fontSize: 12, padding: '3px 6px', borderRadius: 6, border: '1px solid #cbd5e1' }}
          >
            <option value={1600}>0.7x</option>
            <option value={1100}>1x</option>
            <option value={600}>1.8x</option>
          </select>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>
            Step {steps.length > 0 ? safeIdx + 1 : 0} / {steps.length}
          </span>
        </div>
      </div>

      {/* Main Content */}
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Plain-English Narration or Error Card */}
        {currentStep?.error ? (
          <div style={{ padding: 12, borderRadius: 8, background: '#fef2f2', border: '1.5px solid #ef4444' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#b91c1c', marginBottom: 4 }}>
              Stopped at Line {currentStep.error.line} — {currentStep.error.type}: {currentStep.error.message}
            </div>
            <div style={{ fontSize: 12, color: '#7f1d1d', lineHeight: 1.5 }}>
              <strong>How to fix it:</strong> {currentStep.error.hint}
            </div>
          </div>
        ) : (
          <div style={{ padding: 12, borderRadius: 8, background: '#FFF5F8', border: '1.5px solid #8B3A62' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#8B3A62', marginBottom: 2 }}>
              Line {currentStep?.line ?? 1} — What is happening:
            </div>
            <div style={{ fontSize: 13, color: '#1e293b', lineHeight: 1.5, fontWeight: 500 }}>
              {currentStep?.explanation || 'Click Next or Play to step through the code.'}
            </div>
          </div>
        )}

        {/* Code + Concept Visual Side-by-Side */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: 12,
            alignItems: 'start',
          }}
        >
          {/* Line-by-Line Code View */}
          <div
            style={{
              borderRadius: 8,
              background: '#0f172a',
              border: '1px solid #334155',
              overflowX: 'auto',
              padding: '6px 0',
              fontFamily: 'var(--font-mono), monospace',
              fontSize: 12,
            }}
          >
            {codeLines.map((lineText, idx) => {
              const lineNum = idx + 1
              const isActive = currentStep?.line === lineNum
              const isErrorLine = Boolean(currentStep?.error && currentStep.error.line === lineNum)

              return (
                <div
                  key={lineNum}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    padding: '4px 10px',
                    minWidth: 'max-content',
                    background: isErrorLine
                      ? 'rgba(239, 68, 68, 0.28)'
                      : isActive
                        ? 'rgba(139, 58, 98, 0.42)'
                        : 'transparent',
                    borderLeft: isErrorLine
                      ? '3px solid #ef4444'
                      : isActive
                        ? '3px solid #f472b6'
                        : '3px solid transparent',
                    color: isErrorLine ? '#fecaca' : isActive ? '#ffffff' : '#cbd5e1',
                  }}
                >
                  <span style={{ width: 20, flexShrink: 0, color: isActive ? '#f9a8d4' : '#64748b', userSelect: 'none', fontWeight: 700 }}>
                    {isActive ? '→' : ''}
                  </span>
                  <span style={{ width: 24, flexShrink: 0, color: '#64748b', userSelect: 'none' }}>{lineNum}</span>
                  <span style={{ whiteSpace: 'pre' }}>{lineText || ' '}</span>
                </div>
              )
            })}
          </div>

          {/* Synced Concept Visual */}
          {currentStep?.visual && (
            <div style={{ padding: 12, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <VisualCanvas visual={currentStep.visual} />
            </div>
          )}
        </div>

        {/* Variables & Output */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div style={{ padding: 10, borderRadius: 8, background: '#ffffff', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#8B3A62', marginBottom: 6 }}>Variables</div>
            {currentStep && Object.keys(currentStep.variables).length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {Object.entries(currentStep.variables).map(([k, v]) => (
                  <div key={k} style={{ fontSize: 12, fontFamily: 'var(--font-mono), monospace', color: '#1e293b' }}>
                    <span style={{ color: '#8B3A62', fontWeight: 600 }}>{k}</span> = {v}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: '#94a3b8' }}>No variables yet</div>
            )}
          </div>

          <div style={{ padding: 10, borderRadius: 8, background: '#ffffff', border: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#8B3A62', marginBottom: 6 }}>Console Output</div>
            {currentStep && currentStep.output.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontFamily: 'var(--font-mono), monospace', fontSize: 12, color: '#0f172a' }}>
                {currentStep.output.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: '#94a3b8' }}>No output yet</div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
