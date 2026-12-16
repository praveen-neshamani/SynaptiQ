export type VisualState =
  | {
      kind: 'array'
      items: Array<number | string>
      pointers?: Record<string, number> // e.g., { i: 1, j: 0, key: 1 }
      comparing?: number[]
      swapped?: number[]
      sortedUntil?: number
      label?: string
    }
  | {
      kind: 'queue'
      items: Array<string | number>
      activeItem?: string | number
      action?: 'enqueue' | 'dequeue' | 'peek'
    }
  | {
      kind: 'stack'
      items: Array<string | number>
      activeItem?: string | number
      action?: 'push' | 'pop' | 'peek'
    }
  | {
      kind: 'graph'
      nodes: Array<{
        id: string
        x: number
        y: number
        state: 'unvisited' | 'queued' | 'current' | 'visited'
      }>
      edges: Array<[string, string]>
      frontierLabel: string
      frontier: string[]
      order: string[]
    }
  | {
      kind: 'tree'
      nodes: Array<{
        id: string
        label: string | number
        x: number
        y: number
        state: 'normal' | 'current' | 'visited'
      }>
      edges: Array<[string, string]>
      traversalOrder?: Array<string | number>
    }

export interface TraceError {
  line: number
  type: string
  message: string
  hint: string
}

export interface TraceStep {
  line: number // 1-based line number
  explanation: string // Plain-English description for beginners
  variables: Record<string, string>
  output: string[]
  visual?: VisualState
  error?: TraceError
}

export interface TraceResult {
  code: string
  steps: TraceStep[]
  hasError: boolean
}
