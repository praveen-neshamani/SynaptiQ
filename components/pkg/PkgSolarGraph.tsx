'use client'

import { useMemo, useState, useEffect } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import type { PkgSnapshot, PkgNode } from '@/lib/pkg/types'

interface PkgSolarGraphProps {
  courseId?: string
  focusConceptId?: string | null
  confirmedGapIds?: string[]
  initialSnapshot?: PkgSnapshot | null
  onSelectConcept?: (conceptId: string) => void
}

interface PositionedNode {
  node: PkgNode
  x: number
  y: number
  ring: number
  radius: number
}

const WIDTH = 680
const HEIGHT = 480
const CX = WIDTH / 2
const CY = HEIGHT / 2

function layoutSolarNodes(snapshot: PkgSnapshot): PositionedNode[] {
  const nodes = snapshot.nodes
  if (nodes.length === 0) return []

  const focusNode = snapshot.focusConceptId
    ? nodes.find((n) => n.id === snapshot.focusConceptId) ?? null
    : null

  const confirmed = nodes.filter((n) => n.isConfirmedGap && n.id !== focusNode?.id)
  const candidates = nodes.filter(
    (n) => n.isCandidatePrereq && !n.isConfirmedGap && n.id !== focusNode?.id
  )
  const others = nodes.filter(
    (n) => n.id !== focusNode?.id && !n.isConfirmedGap && !n.isCandidatePrereq
  )

  const placed: PositionedNode[] = []

  if (focusNode) {
    placed.push({ node: focusNode, x: CX, y: CY, ring: 0, radius: 22 })
  }

  // Confirmed prerequisite gaps sit closest to the center
  confirmed.forEach((node, idx) => {
    const angle = (idx / Math.max(confirmed.length, 1)) * Math.PI * 2 - Math.PI / 2
    const r = focusNode ? 92 : 76
    placed.push({
      node,
      x: CX + Math.cos(angle) * r,
      y: CY + Math.sin(angle) * r * 0.88,
      ring: 1,
      radius: 16,
    })
  })

  // Direct/upstream candidate prerequisites orbit next ring
  candidates.forEach((node, idx) => {
    const angle = (idx / Math.max(candidates.length, 1)) * Math.PI * 2 - Math.PI / 3
    const r = focusNode ? 155 : 138
    placed.push({
      node,
      x: CX + Math.cos(angle) * r,
      y: CY + Math.sin(angle) * r * 0.82,
      ring: 2,
      radius: 13,
    })
  })

  // Remaining floating concept nodes (no invented edges)
  others.forEach((node, idx) => {
    const angle = (idx / Math.max(others.length, 1)) * Math.PI * 2 - Math.PI / 2
    const r = focusNode ? 215 + (idx % 2) * 18 : 178 + (idx % 2) * 26
    placed.push({
      node,
      x: CX + Math.cos(angle) * Math.min(r, 275),
      y: CY + Math.sin(angle) * Math.min(r * 0.72, 195),
      ring: 3,
      radius: 10,
    })
  })

  return placed
}

export default function PkgSolarGraph({
  courseId = 'dsa-101',
  focusConceptId = null,
  confirmedGapIds = [],
  initialSnapshot = null,
  onSelectConcept,
}: PkgSolarGraphProps) {
  const prefersReducedMotion = useReducedMotion()
  const [snapshot, setSnapshot] = useState<PkgSnapshot | null>(initialSnapshot)
  const [loading, setLoading] = useState(!initialSnapshot)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(focusConceptId)
  const [showCandidateEdges, setShowCandidateEdges] = useState(false)

  const confirmedKey = confirmedGapIds.slice().sort().join(',')

  useEffect(() => {
    setSelectedId(focusConceptId)
  }, [focusConceptId])

  useEffect(() => {
    let active = true
    const fetchPkg = async () => {
      setLoading(true)
      setError(null)
      try {
        const params = new URLSearchParams({ courseId })
        if (focusConceptId) params.set('conceptId', focusConceptId)
        if (confirmedKey) params.set('confirmedGaps', confirmedKey)
        const res = await fetch(`/api/v1/pkg?${params.toString()}`, {
          cache: 'no-store',
        })
        if (!res.ok) {
          const data = await res.json().catch(() => ({}))
          throw new Error(data.error || `Request failed (${res.status})`)
        }
        const data = (await res.json()) as PkgSnapshot
        if (active) setSnapshot(data)
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load knowledge graph.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    fetchPkg()
    return () => {
      active = false
    }
  }, [courseId, focusConceptId, confirmedKey])

  const positioned = useMemo(
    () => (snapshot ? layoutSolarNodes(snapshot) : []),
    [snapshot]
  )
  const posMap = useMemo(
    () => new Map(positioned.map((p) => [p.node.id, p])),
    [positioned]
  )

  // Only render real LPG edges when a prerequisite gap is confirmed or user opts to inspect candidates.
  const visibleEdges = useMemo(() => {
    if (!snapshot) return []
    const confirmedSet = new Set(confirmedGapIds)
    return snapshot.edges.filter((edge) => {
      if (confirmedSet.has(edge.source) || confirmedSet.has(edge.target)) return true
      if (!showCandidateEdges) return false
      if (!selectedId) return true
      return edge.target === selectedId || edge.source === selectedId
    })
  }, [snapshot, confirmedGapIds, showCandidateEdges, selectedId])

  const activeNode = selectedId ? posMap.get(selectedId)?.node ?? null : null

  if (loading) {
    return (
      <div className="w-full h-full min-h-[340px] rounded-xl border border-slate-200 bg-[#141726] text-slate-200 flex items-center justify-center p-6">
        <span className="text-sm font-medium">Loading knowledge graph...</span>
      </div>
    )
  }

  if (error || !snapshot) {
    return (
      <div className="w-full h-full min-h-[340px] rounded-xl border border-rose-200 bg-rose-50 text-rose-800 flex flex-col items-center justify-center p-6 text-center gap-2">
        <p className="text-sm font-semibold">Knowledge graph unavailable</p>
        <p className="text-xs text-rose-700">{error || 'No curriculum graph loaded.'}</p>
      </div>
    )
  }

  if (snapshot.nodes.length === 0) {
    return (
      <div className="w-full h-full min-h-[340px] rounded-xl border border-slate-200 bg-[#F5F5F0] text-slate-600 flex items-center justify-center p-6">
        <p className="text-sm">No concepts are configured for this course yet.</p>
      </div>
    )
  }

  return (
    <div className="w-full h-full flex flex-col rounded-xl overflow-hidden border border-slate-200/80 bg-[#121526] text-slate-100">
      {/* Header bar */}
      <div className="px-4 py-2.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 bg-[#181C32]">
        <div className="flex items-center gap-2">
          <svg
            className="w-4 h-4 text-[#E6A4C4]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="3" />
            <circle cx="12" cy="12" r="9" strokeDasharray="3 3" />
          </svg>
          <span className="text-xs font-semibold tracking-wide uppercase font-mono text-slate-200">
            Knowledge Graph
          </span>
          <span className="text-xs text-slate-400">
            ({snapshot.nodes.length} concepts)
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowCandidateEdges((v) => !v)}
          className="text-xs font-medium px-2.5 py-1 rounded-md border border-white/20 bg-white/5 hover:bg-white/15 text-slate-100 transition-colors cursor-pointer"
        >
          {showCandidateEdges ? 'Hide Candidate Links' : 'Show Candidate Links'}
        </button>
      </div>

      {/* Solar-system canvas */}
      <div className="relative flex-1 min-h-[300px] w-full">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="w-full h-full block"
          role="img"
          aria-label="Concept knowledge graph visualization"
        >
          {/* Subtle orbital guide rings */}
          <ellipse cx={CX} cy={CY} rx={92} ry={81} fill="none" stroke="rgba(255,255,255,0.06)" strokeDasharray="4 6" />
          <ellipse cx={CX} cy={CY} rx={155} ry={127} fill="none" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 7" />
          <ellipse cx={CX} cy={CY} rx={228} ry={166} fill="none" stroke="rgba(255,255,255,0.04)" />

          {/* Real LPG edges only */}
          {visibleEdges.map((edge) => {
            const from = posMap.get(edge.source)
            const to = posMap.get(edge.target)
            if (!from || !to) return null
            const isGapEdge = from.node.isConfirmedGap || to.node.isConfirmedGap
            return (
              <motion.line
                key={`${edge.source}->${edge.target}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={
                  isGapEdge
                    ? '#F59E0B'
                    : edge.isCrossChapter
                      ? '#E6A4C4'
                      : 'rgba(148, 163, 184, 0.55)'
                }
                strokeWidth={isGapEdge ? 2.2 : 1.4}
                strokeDasharray={edge.isCrossChapter && !isGapEdge ? '5 4' : undefined}
                initial={prefersReducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 0.9 }}
                transition={{ duration: 0.25 }}
              />
            )
          })}

          {/* Concept Nodes */}
          {positioned.map(({ node, x, y, radius, ring }, idx) => {
            const isSelected = node.id === selectedId
            const fill = node.isFocus
              ? '#8B3A62'
              : node.isConfirmedGap
                ? '#D97706'
                : node.isCandidatePrereq
                  ? '#3B82F6'
                  : '#334155'
            const stroke = isSelected
              ? '#FFFFFF'
              : node.isFocus
                ? '#F9A8D4'
                : node.isConfirmedGap
                  ? '#FDE68A'
                  : 'rgba(255,255,255,0.35)'

            const shouldShowLabel =
              node.isFocus || node.isConfirmedGap || isSelected || ring <= 2

            return (
              <motion.g
                key={node.id}
                role="button"
                tabIndex={0}
                aria-label={node.label}
                className="cursor-pointer focus:outline-none"
                onClick={() => {
                  setSelectedId(node.id)
                  onSelectConcept?.(node.id)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedId(node.id)
                    onSelectConcept?.(node.id)
                  }
                }}
                initial={prefersReducedMotion ? false : { scale: 0.92, opacity: 0 }}
                animate={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : {
                        opacity: 1,
                        scale: 1,
                        y: [0, idx % 2 === 0 ? -3 : 3, 0],
                      }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0.15 }
                    : {
                        opacity: { duration: 0.25 },
                        scale: { duration: 0.25 },
                        y: {
                          duration: 5 + (idx % 4),
                          repeat: Infinity,
                          ease: 'easeInOut',
                        },
                      }
                }
              >
                <circle
                  cx={x}
                  cy={y}
                  r={radius}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={isSelected ? 2.6 : 1.5}
                />
                {shouldShowLabel && (
                  <text
                    x={x}
                    y={y + radius + 14}
                    textAnchor="middle"
                    fill="#F1F5F9"
                    fontSize="12"
                    fontWeight={node.isFocus || isSelected ? 600 : 400}
                  >
                    {node.label.length > 22
                      ? `${node.label.slice(0, 20)}...`
                      : node.label}
                  </text>
                )}
              </motion.g>
            )
          })}
        </svg>
      </div>

      {/* Clean human-readable footer / legend */}
      <div className="px-4 py-2.5 border-t border-white/10 bg-[#181C32] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
        <div className="truncate">
          {activeNode ? (
            <span>
              <strong className="text-white">{activeNode.label}</strong>
              {activeNode.chapterTitle ? ` — ${activeNode.chapterTitle}` : ''}
            </span>
          ) : (
            <span>Select a concept node to inspect its links.</span>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#8B3A62]" />
            Focus
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" />
            Gap
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6]" />
            Candidate
          </span>
        </div>
      </div>
    </div>
  )
}
