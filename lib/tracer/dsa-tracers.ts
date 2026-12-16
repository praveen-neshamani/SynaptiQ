import { TraceResult, TraceStep, VisualState } from './types'

export interface DsaTopicMeta {
  id: string
  label: string
  supportsArrayInput?: boolean
  defaultArray?: number[]
}

export const DSA_TRACER_TOPICS: DsaTopicMeta[] = [
  { id: 'bfs', label: 'Breadth-First Search (BFS)' },
  { id: 'dfs', label: 'Depth-First Search (DFS)' },
  { id: 'bst', label: 'Binary Search Tree (BST)' },
  {
    id: 'insertion_sort',
    label: 'Insertion Sort',
    supportsArrayInput: true,
    defaultArray: [12, 11, 13, 5, 6],
  },
  {
    id: 'max_min_heap',
    label: 'Max Heap (Heapify)',
    supportsArrayInput: true,
    defaultArray: [4, 10, 3, 5, 1],
  },
  { id: 'fund_queue', label: 'Queue (FIFO)' },
  { id: 'fund_stack', label: 'Stack (LIFO)' },
  { id: 'fund_tree', label: 'Tree Structure' },
  {
    id: 'fund_array',
    label: 'Array Indexing',
    supportsArrayInput: true,
    defaultArray: [10, 25, 30, 45, 50],
  },
  {
    id: 'fund_heap',
    label: 'Min Heap Basics',
    supportsArrayInput: true,
    defaultArray: [9, 4, 7, 1, 3],
  },
]

function traceInsertionSort(initialArr: number[]): TraceResult {
  const arr = [...initialArr]
  const code = [
    `arr = [${arr.join(', ')}]`,
    `for i in range(1, len(arr)):`,
    `    key = arr[i]`,
    `    j = i - 1`,
    `    while j >= 0 and arr[j] > key:`,
    `        arr[j + 1] = arr[j]`,
    `        j -= 1`,
    `    arr[j + 1] = key`,
    `print("Sorted:", arr)`,
  ].join('\n')

  const steps: TraceStep[] = []
  const output: string[] = []

  steps.push({
    line: 1,
    explanation: `Create the list arr = [${arr.join(', ')}]. The first element (${arr[0]}) is already considered sorted.`,
    variables: { arr: `[${arr.join(', ')}]` },
    output: [...output],
    visual: { kind: 'array', items: [...arr], sortedUntil: 0, label: 'Initial Array' },
  })

  for (let i = 1; i < arr.length; i++) {
    steps.push({
      line: 2,
      explanation: `Start outer loop pass with i = ${i}. We will insert arr[${i}] (${arr[i]}) into the sorted left portion.`,
      variables: { i: String(i), arr: `[${arr.join(', ')}]` },
      output: [...output],
      visual: { kind: 'array', items: [...arr], pointers: { i }, sortedUntil: i - 1 },
    })

    const key = arr[i]
    steps.push({
      line: 3,
      explanation: `Pick up key = arr[${i}] = ${key} so we can find its right spot on the left.`,
      variables: { i: String(i), key: String(key), arr: `[${arr.join(', ')}]` },
      output: [...output],
      visual: { kind: 'array', items: [...arr], pointers: { i, key: i }, sortedUntil: i - 1 },
    })

    let j = i - 1
    steps.push({
      line: 4,
      explanation: `Set j = ${j} to start comparing key (${key}) with elements to its left.`,
      variables: { i: String(i), key: String(key), j: String(j), arr: `[${arr.join(', ')}]` },
      output: [...output],
      visual: { kind: 'array', items: [...arr], pointers: { i, j }, sortedUntil: i - 1 },
    })

    while (j >= 0 && arr[j] > key) {
      steps.push({
        line: 5,
        explanation: `Compare arr[${j}] (${arr[j]}) > key (${key}): True! Because ${arr[j]} is larger, it must move right.`,
        variables: { i: String(i), key: String(key), j: String(j), [`arr[${j}]`]: String(arr[j]) },
        output: [...output],
        visual: {
          kind: 'array',
          items: [...arr],
          pointers: { i, j },
          comparing: [j, i],
          sortedUntil: i - 1,
        },
      })

      arr[j + 1] = arr[j]
      steps.push({
        line: 6,
        explanation: `Shift arr[${j}] (${arr[j]}) one position right into index ${j + 1}.`,
        variables: { i: String(i), key: String(key), j: String(j), arr: `[${arr.join(', ')}]` },
        output: [...output],
        visual: {
          kind: 'array',
          items: [...arr],
          pointers: { i, j },
          swapped: [j, j + 1],
          sortedUntil: i - 1,
        },
      })

      j -= 1
      steps.push({
        line: 7,
        explanation: `Move j one step left to ${j} to check the next element.`,
        variables: { i: String(i), key: String(key), j: String(j), arr: `[${arr.join(', ')}]` },
        output: [...output],
        visual: { kind: 'array', items: [...arr], pointers: j >= 0 ? { i, j } : { i }, sortedUntil: i - 1 },
      })
    }

    if (j >= 0) {
      steps.push({
        line: 5,
        explanation: `Compare arr[${j}] (${arr[j]}) > key (${key}): False! Stop shifting—we found the insertion spot.`,
        variables: { i: String(i), key: String(key), j: String(j), [`arr[${j}]`]: String(arr[j]) },
        output: [...output],
        visual: { kind: 'array', items: [...arr], pointers: { i, j }, comparing: [j], sortedUntil: i - 1 },
      })
    } else {
      steps.push({
        line: 5,
        explanation: `Check j >= 0: False (j = -1). We reached the very beginning of the list.`,
        variables: { i: String(i), key: String(key), j: String(j) },
        output: [...output],
        visual: { kind: 'array', items: [...arr], pointers: { i }, sortedUntil: i - 1 },
      })
    }

    arr[j + 1] = key
    steps.push({
      line: 8,
      explanation: `Place key (${key}) into index ${j + 1}. Elements 0..${i} are now sorted!`,
      variables: { i: String(i), key: String(key), j: String(j), arr: `[${arr.join(', ')}]` },
      output: [...output],
      visual: {
        kind: 'array',
        items: [...arr],
        pointers: { placed: j + 1 },
        swapped: [j + 1],
        sortedUntil: i,
      },
    })
  }

  output.push(`Sorted: [${arr.join(', ')}]`)
  steps.push({
    line: 9,
    explanation: `All elements are sorted! Print the final sorted array.`,
    variables: { arr: `[${arr.join(', ')}]` },
    output: [...output],
    visual: { kind: 'array', items: [...arr], sortedUntil: arr.length - 1, label: 'Sorted Complete' },
  })

  return { code, steps, hasError: false }
}

function traceMaxHeap(initialArr: number[]): TraceResult {
  const arr = [...initialArr]
  const code = [
    `arr = [${arr.join(', ')}]`,
    `def heapify(arr, n, i):`,
    `    largest = i`,
    `    left, right = 2*i + 1, 2*i + 2`,
    `    if left < n and arr[left] > arr[largest]: largest = left`,
    `    if right < n and arr[right] > arr[largest]: largest = right`,
    `    if largest != i:`,
    `        arr[i], arr[largest] = arr[largest], arr[i]`,
    `        heapify(arr, n, largest)`,
    `for i in range(len(arr)//2 - 1, -1, -1):`,
    `    heapify(arr, len(arr), i)`,
    `print("Max Heap:", arr)`,
  ].join('\n')

  const steps: TraceStep[] = []
  const output: string[] = []
  const n = arr.length

  steps.push({
    line: 1,
    explanation: `Start with unsorted array [${arr.join(', ')}]. We will turn it into a Max Heap where every parent >= its children.`,
    variables: { arr: `[${arr.join(', ')}]`, n: String(n) },
    output: [...output],
    visual: { kind: 'array', items: [...arr], label: 'Input Array' },
  })

  steps.push({
    line: 2,
    explanation: `Define heapify(arr, n, i) to fix a subtree rooted at index i. Python registers the function without running it yet.`,
    variables: { arr: `[${arr.join(', ')}]`, n: String(n) },
    output: [...output],
    visual: { kind: 'array', items: [...arr], label: 'Input Array' },
  })

  const heapify = (idx: number) => {
    let largest = idx
    const left = 2 * idx + 1
    const right = 2 * idx + 2

    steps.push({
      line: 3,
      explanation: `Heapify at parent index ${idx} (value ${arr[idx]}). Assume largest = ${idx}.`,
      variables: { i: String(idx), largest: String(largest), arr: `[${arr.join(', ')}]` },
      output: [...output],
      visual: { kind: 'array', items: [...arr], pointers: { i: idx, largest } },
    })

    steps.push({
      line: 4,
      explanation: `Compute child indices: left = 2×${idx}+1 = ${left}, right = 2×${idx}+2 = ${right}.`,
      variables: { i: String(idx), left: String(left), right: String(right) },
      output: [...output],
      visual: {
        kind: 'array',
        items: [...arr],
        pointers: {
          i: idx,
          ...(left < n ? { left } : {}),
          ...(right < n ? { right } : {}),
        },
      },
    })

    if (left < n && arr[left] > arr[largest]) {
      largest = left
      steps.push({
        line: 5,
        explanation: `Left child arr[${left}] (${arr[left]}) > arr[${idx}] (${arr[idx]}), so largest becomes ${left}.`,
        variables: { i: String(idx), left: String(left), largest: String(largest) },
        output: [...output],
        visual: { kind: 'array', items: [...arr], pointers: { i: idx, largest }, comparing: [idx, left] },
      })
    }

    if (right < n && arr[right] > arr[largest]) {
      largest = right
      steps.push({
        line: 6,
        explanation: `Right child arr[${right}] (${arr[right]}) > arr[${largest === right ? idx : largest}], so largest becomes ${right}.`,
        variables: { i: String(idx), right: String(right), largest: String(largest) },
        output: [...output],
        visual: { kind: 'array', items: [...arr], pointers: { i: idx, largest }, comparing: [idx, right] },
      })
    }

    if (largest !== idx) {
      steps.push({
        line: 7,
        explanation: `largest (${largest}) != i (${idx}). Swap parent ${arr[idx]} with larger child ${arr[largest]}.`,
        variables: { i: String(idx), largest: String(largest) },
        output: [...output],
        visual: { kind: 'array', items: [...arr], pointers: { i: idx, largest }, comparing: [idx, largest] },
      })

      const tmp = arr[idx]
      arr[idx] = arr[largest]
      arr[largest] = tmp

      steps.push({
        line: 8,
        explanation: `Swapped! Now arr[${idx}] = ${arr[idx]} and arr[${largest}] = ${arr[largest]}.`,
        variables: { arr: `[${arr.join(', ')}]` },
        output: [...output],
        visual: { kind: 'array', items: [...arr], swapped: [idx, largest], pointers: { largest } },
      })

      steps.push({
        line: 9,
        explanation: `Recursively call heapify at index ${largest} to make sure the subtree below stays a valid heap.`,
        variables: { next_i: String(largest) },
        output: [...output],
        visual: { kind: 'array', items: [...arr], pointers: { i: largest } },
      })

      heapify(largest)
    } else {
      steps.push({
        line: 7,
        explanation: `Parent at index ${idx} (${arr[idx]}) is already >= its children. No swap needed!`,
        variables: { i: String(idx), largest: String(largest) },
        output: [...output],
        visual: { kind: 'array', items: [...arr], pointers: { i: idx } },
      })
    }
  }

  for (let i = Math.floor(n / 2) - 1; i >= 0; i--) {
    steps.push({
      line: 10,
      explanation: `Loop header: set non-leaf index i = ${i} (counting down from len(arr)//2 - 1 to 0).`,
      variables: { i: String(i), arr: `[${arr.join(', ')}]` },
      output: [...output],
      visual: { kind: 'array', items: [...arr], pointers: { i } },
    })
    steps.push({
      line: 11,
      explanation: `Call heapify starting from non-leaf node index i = ${i} (value ${arr[i]}).`,
      variables: { i: String(i), arr: `[${arr.join(', ')}]` },
      output: [...output],
      visual: { kind: 'array', items: [...arr], pointers: { i } },
    })
    heapify(i)
  }

  output.push(`Max Heap: [${arr.join(', ')}]`)
  steps.push({
    line: 12,
    explanation: `Done! The root arr[0] (${arr[0]}) is now the maximum element in the heap.`,
    variables: { arr: `[${arr.join(', ')}]` },
    output: [...output],
    visual: { kind: 'array', items: [...arr], pointers: { root: 0 }, sortedUntil: 0, label: 'Valid Max Heap' },
  })

  return { code, steps, hasError: false }
}

function traceBfs(): TraceResult {
  const code = [
    `graph = {'A': ['B','C'], 'B': ['D','E'], 'C': ['F'], 'D': [], 'E': [], 'F': []}`,
    `visited = {'A'}`,
    `queue = ['A']`,
    `order = []`,
    `while queue:`,
    `    node = queue.pop(0)`,
    `    order.append(node)`,
    `    for neighbor in graph[node]:`,
    `        if neighbor not in visited:`,
    `            visited.add(neighbor)`,
    `            queue.append(neighbor)`,
    `print("BFS Order:", order)`,
  ].join('\n')

  const coords: Record<string, { x: number; y: number }> = {
    A: { x: 180, y: 30 },
    B: { x: 100, y: 100 },
    C: { x: 260, y: 100 },
    D: { x: 55, y: 175 },
    E: { x: 145, y: 175 },
    F: { x: 260, y: 175 },
  }
  const edges: Array<[string, string]> = [
    ['A', 'B'],
    ['A', 'C'],
    ['B', 'D'],
    ['B', 'E'],
    ['C', 'F'],
  ]
  const adj: Record<string, string[]> = {
    A: ['B', 'C'],
    B: ['D', 'E'],
    C: ['F'],
    D: [],
    E: [],
    F: [],
  }

  const steps: TraceStep[] = []
  const output: string[] = []
  const visited = new Set<string>(['A'])
  const queue = ['A']
  const order: string[] = []

  const buildGraph = (current?: string): VisualState => ({
    kind: 'graph',
    edges,
    frontierLabel: 'Queue (FIFO)',
    frontier: [...queue],
    order: [...order],
    nodes: Object.keys(coords).map((id) => ({
      id,
      x: coords[id].x,
      y: coords[id].y,
      state:
        current === id
          ? 'current'
          : order.includes(id)
            ? 'visited'
            : queue.includes(id)
              ? 'queued'
              : 'unvisited',
    })),
  })

  steps.push({
    line: 1,
    explanation: `Define the graph as an adjacency list mapping each node to its connected neighbors.`,
    variables: { graph: '{A, B, C, D, E, F}' },
    output: [...output],
    visual: {
      kind: 'graph',
      edges,
      frontierLabel: 'Queue (FIFO)',
      frontier: [],
      order: [],
      nodes: Object.keys(coords).map((id) => ({
        id,
        x: coords[id].x,
        y: coords[id].y,
        state: 'unvisited',
      })),
    },
  })

  steps.push({
    line: 2,
    explanation: `Create visited set with starting node 'A' so we never process the same node twice.`,
    variables: { visited: "{'A'}" },
    output: [...output],
    visual: buildGraph(),
  })

  steps.push({
    line: 3,
    explanation: `Initialize queue = ['A']. BFS explores nodes level-by-level using a FIFO queue.`,
    variables: { visited: "{'A'}", queue: "['A']" },
    output: [...output],
    visual: buildGraph(),
  })

  steps.push({
    line: 4,
    explanation: `Initialize empty order = [] to record the exact sequence in which nodes are visited.`,
    variables: { visited: "{'A'}", queue: "['A']", order: '[]' },
    output: [...output],
    visual: buildGraph(),
  })

  while (queue.length > 0) {
    steps.push({
      line: 5,
      explanation: `Check while queue: True (${queue.length} node${queue.length === 1 ? '' : 's'} waiting in queue).`,
      variables: { queue: `[${queue.join(', ')}]`, order: `[${order.join(', ')}]` },
      output: [...output],
      visual: buildGraph(),
    })
    const node = queue.shift()!
    steps.push({
      line: 6,
      explanation: `Pop '${node}' from the FRONT of the queue to visit it next.`,
      variables: { node: `'${node}'`, queue: `[${queue.join(', ')}]`, order: `[${order.join(', ')}]` },
      output: [...output],
      visual: buildGraph(node),
    })

    order.push(node)
    steps.push({
      line: 7,
      explanation: `Record '${node}' in our BFS traversal order: [${order.join(' -> ')}].`,
      variables: { node: `'${node}'`, order: `[${order.join(', ')}]` },
      output: [...output],
      visual: buildGraph(node),
    })

    for (const neighbor of adj[node]) {
      if (!visited.has(neighbor)) {
        visited.add(neighbor)
        queue.push(neighbor)
        steps.push({
          line: 11,
          explanation: `Neighbor '${neighbor}' of '${node}' hasn't been visited yet. Mark visited and add '${neighbor}' to the back of the queue.`,
          variables: {
            node: `'${node}'`,
            neighbor: `'${neighbor}'`,
            queue: `[${queue.join(', ')}]`,
          },
          output: [...output],
          visual: buildGraph(node),
        })
      }
    }
  }

  output.push(`BFS Order: [${order.join(', ')}]`)
  steps.push({
    line: 12,
    explanation: `Queue is empty! BFS finished visiting all reachable nodes level by level.`,
    variables: { order: `[${order.join(', ')}]` },
    output: [...output],
    visual: buildGraph(),
  })

  return { code, steps, hasError: false }
}

function traceDfs(): TraceResult {
  const code = [
    `graph = {'A': ['B','C'], 'B': ['D','E'], 'C': ['F'], 'D': [], 'E': [], 'F': []}`,
    `visited = set()`,
    `order = []`,
    `def dfs(node):`,
    `    visited.add(node)`,
    `    order.append(node)`,
    `    for neighbor in graph[node]:`,
    `        if neighbor not in visited:`,
    `            dfs(neighbor)`,
    `dfs('A')`,
    `print("DFS Order:", order)`,
  ].join('\n')

  const coords: Record<string, { x: number; y: number }> = {
    A: { x: 180, y: 30 },
    B: { x: 100, y: 100 },
    C: { x: 260, y: 100 },
    D: { x: 55, y: 175 },
    E: { x: 145, y: 175 },
    F: { x: 260, y: 175 },
  }
  const edges: Array<[string, string]> = [
    ['A', 'B'],
    ['A', 'C'],
    ['B', 'D'],
    ['B', 'E'],
    ['C', 'F'],
  ]
  const adj: Record<string, string[]> = {
    A: ['B', 'C'],
    B: ['D', 'E'],
    C: ['F'],
    D: [],
    E: [],
    F: [],
  }

  const steps: TraceStep[] = []
  const output: string[] = []
  const visited = new Set<string>()
  const callStack: string[] = []
  const order: string[] = []

  const buildGraph = (current?: string): VisualState => ({
    kind: 'graph',
    edges,
    frontierLabel: 'Call Stack (LIFO)',
    frontier: [...callStack],
    order: [...order],
    nodes: Object.keys(coords).map((id) => ({
      id,
      x: coords[id].x,
      y: coords[id].y,
      state:
        current === id
          ? 'current'
          : order.includes(id)
            ? 'visited'
            : callStack.includes(id)
              ? 'queued'
              : 'unvisited',
    })),
  })

  steps.push({
    line: 1,
    explanation: `Define the graph as an adjacency list mapping each node to its connected neighbors.`,
    variables: { graph: '{A, B, C, D, E, F}' },
    output: [...output],
    visual: buildGraph(),
  })

  steps.push({
    line: 2,
    explanation: `Initialize visited = set() to keep track of every node we have already explored.`,
    variables: { visited: '{}' },
    output: [...output],
    visual: buildGraph(),
  })

  steps.push({
    line: 3,
    explanation: `Initialize order = [] to store the depth-first traversal sequence.`,
    variables: { visited: '{}', order: '[]' },
    output: [...output],
    visual: buildGraph(),
  })

  steps.push({
    line: 4,
    explanation: `Define the recursive function dfs(node). Python registers it now without running its body yet.`,
    variables: { visited: '{}', order: '[]' },
    output: [...output],
    visual: buildGraph(),
  })

  steps.push({
    line: 10,
    explanation: `Call dfs('A') to start Depth-First Search at root node 'A'.`,
    variables: { visited: '{}', order: '[]' },
    output: [...output],
    visual: buildGraph(),
  })

  const runDfs = (node: string) => {
    callStack.push(node)
    visited.add(node)
    order.push(node)

    steps.push({
      line: 6,
      explanation: `Enter dfs('${node}'): mark '${node}' as visited and add to DFS order [${order.join(' -> ')}].`,
      variables: { node: `'${node}'`, stack: `[${callStack.join(', ')}]`, order: `[${order.join(', ')}]` },
      output: [...output],
      visual: buildGraph(node),
    })

    for (const neighbor of adj[node]) {
      if (!visited.has(neighbor)) {
        steps.push({
          line: 9,
          explanation: `From '${node}', dive deeper into unvisited child '${neighbor}' via recursive call dfs('${neighbor}').`,
          variables: { node: `'${node}'`, neighbor: `'${neighbor}'`, stack: `[${callStack.join(', ')}]` },
          output: [...output],
          visual: buildGraph(node),
        })
        runDfs(neighbor)
      }
    }

    callStack.pop()
    steps.push({
      line: 7,
      explanation: `Finished all neighbors of '${node}'. Return (backtrack) up the call stack.`,
      variables: { returning_from: `'${node}'`, stack: `[${callStack.join(', ')}]` },
      output: [...output],
      visual: buildGraph(callStack[callStack.length - 1]),
    })
  }

  runDfs('A')

  output.push(`DFS Order: [${order.join(', ')}]`)
  steps.push({
    line: 11,
    explanation: `DFS complete! All nodes visited depth-first: [${order.join(' -> ')}].`,
    variables: { order: `[${order.join(', ')}]` },
    output: [...output],
    visual: buildGraph(),
  })

  return { code, steps, hasError: false }
}

function traceBst(): TraceResult {
  const values = [10, 5, 15, 3, 7]
  const code = [
    `def insert(root, val):`,
    `    if root is None: return Node(val)`,
    `    if val < root.val: root.left = insert(root.left, val)`,
    `    else: root.right = insert(root.right, val)`,
    `    return root`,
    `root = None`,
    `for v in [10, 5, 15, 3, 7]:`,
    `    root = insert(root, v)`,
  ].join('\n')

  const positions: Record<number, { x: number; y: number; parent?: number }> = {
    10: { x: 180, y: 30 },
    5: { x: 105, y: 95, parent: 10 },
    15: { x: 255, y: 95, parent: 10 },
    3: { x: 65, y: 165, parent: 5 },
    7: { x: 145, y: 165, parent: 5 },
  }

  const inserted: number[] = []
  const steps: TraceStep[] = []

  const buildTree = (current?: number): VisualState => ({
    kind: 'tree',
    nodes: inserted.map((v) => ({
      id: String(v),
      label: v,
      x: positions[v].x,
      y: positions[v].y,
      state: current === v ? 'current' : 'visited',
    })),
    edges: inserted
      .filter((v) => positions[v].parent !== undefined)
      .map((v) => [String(positions[v].parent!), String(v)]),
    traversalOrder: [...inserted],
  })

  steps.push({
    line: 1,
    explanation: `Define insert(root, val) to place a new value into the Binary Search Tree. Python registers the function first.`,
    variables: {},
    output: [],
    visual: buildTree(),
  })

  steps.push({
    line: 6,
    explanation: `Start with an empty Binary Search Tree (root = None). Rule: smaller values go LEFT, larger values go RIGHT.`,
    variables: { root: 'None' },
    output: [],
    visual: buildTree(),
  })

  for (const v of values) {
    steps.push({
      line: 7,
      explanation: `Loop to next value v = ${v} from [10, 5, 15, 3, 7].`,
      variables: { v: String(v), root: inserted.length ? `Node(${inserted[0]})` : 'None' },
      output: [],
      visual: buildTree(),
    })
    steps.push({
      line: 8,
      explanation: `Call insert(root, ${v}) to find the right spot for ${v} in the BST.`,
      variables: { v: String(v) },
      output: [],
      visual: buildTree(),
    })

    if (inserted.length > 0) {
      if (v < 10) {
        steps.push({
          line: 3,
          explanation: `Compare ${v} < 10 (root): True! Go LEFT.`,
          variables: { val: String(v), 'root.val': '10' },
          output: [],
          visual: buildTree(10),
        })
        if (v < 5 && inserted.includes(5)) {
          steps.push({
            line: 3,
            explanation: `Compare ${v} < 5: True! Go LEFT under node 5.`,
            variables: { val: String(v), 'node.val': '5' },
            output: [],
            visual: buildTree(5),
          })
        } else if (v > 5 && inserted.includes(5)) {
          steps.push({
            line: 4,
            explanation: `Compare ${v} < 5: False! Go RIGHT under node 5.`,
            variables: { val: String(v), 'node.val': '5' },
            output: [],
            visual: buildTree(5),
          })
        }
      } else {
        steps.push({
          line: 4,
          explanation: `Compare ${v} < 10 (root): False! Go RIGHT.`,
          variables: { val: String(v), 'root.val': '10' },
          output: [],
          visual: buildTree(10),
        })
      }
    }

    inserted.push(v)
    steps.push({
      line: 2,
      explanation: `Found an empty spot (None)! Create and attach Node(${v}) here.`,
      variables: { inserted: String(v), tree_nodes: `[${inserted.join(', ')}]` },
      output: [],
      visual: buildTree(v),
    })
  }

  return { code, steps, hasError: false }
}

function traceQueue(): TraceResult {
  const code = [
    `queue = []`,
    `queue.append('Task 1')`,
    `queue.append('Task 2')`,
    `queue.append('Task 3')`,
    `first = queue.pop(0)`,
    `print("Dequeued:", first)`,
  ].join('\n')

  const steps: TraceStep[] = [
    {
      line: 1,
      explanation: `Create an empty Queue. A queue follows FIFO (First-In, First-Out), like a line at a ticket counter.`,
      variables: { queue: '[]' },
      output: [],
      visual: { kind: 'queue', items: [] },
    },
    {
      line: 2,
      explanation: `Enqueue 'Task 1' at the rear of the queue.`,
      variables: { queue: "['Task 1']" },
      output: [],
      visual: { kind: 'queue', items: ['Task 1'], activeItem: 'Task 1', action: 'enqueue' },
    },
    {
      line: 3,
      explanation: `Enqueue 'Task 2' behind 'Task 1'.`,
      variables: { queue: "['Task 1', 'Task 2']" },
      output: [],
      visual: { kind: 'queue', items: ['Task 1', 'Task 2'], activeItem: 'Task 2', action: 'enqueue' },
    },
    {
      line: 4,
      explanation: `Enqueue 'Task 3' at the rear of the queue.`,
      variables: { queue: "['Task 1', 'Task 2', 'Task 3']" },
      output: [],
      visual: {
        kind: 'queue',
        items: ['Task 1', 'Task 2', 'Task 3'],
        activeItem: 'Task 3',
        action: 'enqueue',
      },
    },
    {
      line: 5,
      explanation: `Dequeue (pop(0)) removes 'Task 1' from the FRONT because it arrived first!`,
      variables: { first: "'Task 1'", queue: "['Task 2', 'Task 3']" },
      output: [],
      visual: { kind: 'queue', items: ['Task 2', 'Task 3'], activeItem: 'Task 1', action: 'dequeue' },
    },
    {
      line: 6,
      explanation: `Print the dequeued item: 'Task 1'.`,
      variables: { first: "'Task 1'", queue: "['Task 2', 'Task 3']" },
      output: ['Dequeued: Task 1'],
      visual: { kind: 'queue', items: ['Task 2', 'Task 3'] },
    },
  ]

  return { code, steps, hasError: false }
}

function traceStack(): TraceResult {
  const code = [
    `stack = []`,
    `stack.append(10)`,
    `stack.append(20)`,
    `stack.append(30)`,
    `top = stack.pop()`,
    `print("Popped:", top)`,
  ].join('\n')

  const steps: TraceStep[] = [
    {
      line: 1,
      explanation: `Create an empty Stack. A stack follows LIFO (Last-In, First-Out), like a stack of plates.`,
      variables: { stack: '[]' },
      output: [],
      visual: { kind: 'stack', items: [] },
    },
    {
      line: 2,
      explanation: `Push 10 onto the top of the stack.`,
      variables: { stack: '[10]' },
      output: [],
      visual: { kind: 'stack', items: [10], activeItem: 10, action: 'push' },
    },
    {
      line: 3,
      explanation: `Push 20 onto the top of the stack.`,
      variables: { stack: '[10, 20]' },
      output: [],
      visual: { kind: 'stack', items: [10, 20], activeItem: 20, action: 'push' },
    },
    {
      line: 4,
      explanation: `Push 30 onto the top of the stack.`,
      variables: { stack: '[10, 20, 30]' },
      output: [],
      visual: { kind: 'stack', items: [10, 20, 30], activeItem: 30, action: 'push' },
    },
    {
      line: 5,
      explanation: `Pop removes 30 from the TOP because it was pushed last!`,
      variables: { top: '30', stack: '[10, 20]' },
      output: [],
      visual: { kind: 'stack', items: [10, 20], activeItem: 30, action: 'pop' },
    },
    {
      line: 6,
      explanation: `Print the popped value: 30.`,
      variables: { top: '30', stack: '[10, 20]' },
      output: ['Popped: 30'],
      visual: { kind: 'stack', items: [10, 20] },
    },
  ]

  return { code, steps, hasError: false }
}

function traceArray(initialArr: number[]): TraceResult {
  const arr = [...initialArr]
  const targetIdx = Math.min(2, arr.length - 1)
  const code = [
    `arr = [${arr.join(', ')}]`,
    `arr[${targetIdx}] = 99`,
    `total = 0`,
    `for i in range(len(arr)):`,
    `    total += arr[i]`,
    `print("Total:", total)`,
  ].join('\n')

  const steps: TraceStep[] = []
  steps.push({
    line: 1,
    explanation: `Allocate contiguous array with indices 0 to ${arr.length - 1}.`,
    variables: { arr: `[${arr.join(', ')}]` },
    output: [],
    visual: { kind: 'array', items: [...arr], label: 'Contiguous Memory' },
  })

  arr[targetIdx] = 99
  steps.push({
    line: 2,
    explanation: `Direct O(1) index access: overwrite arr[${targetIdx}] with 99.`,
    variables: { arr: `[${arr.join(', ')}]` },
    output: [],
    visual: { kind: 'array', items: [...arr], swapped: [targetIdx], pointers: { idx: targetIdx } },
  })

  let total = 0
  steps.push({
    line: 3,
    explanation: `Initialize accumulator total = 0.`,
    variables: { total: '0', arr: `[${arr.join(', ')}]` },
    output: [],
    visual: { kind: 'array', items: [...arr] },
  })

  for (let i = 0; i < arr.length; i++) {
    total += arr[i]
    steps.push({
      line: 5,
      explanation: `Loop i = ${i}: read arr[${i}] (${arr[i]}) and add to total -> ${total}.`,
      variables: { i: String(i), [`arr[${i}]`]: String(arr[i]), total: String(total) },
      output: [],
      visual: { kind: 'array', items: [...arr], pointers: { i }, sortedUntil: i },
    })
  }

  steps.push({
    line: 6,
    explanation: `Print final sum: ${total}.`,
    variables: { total: String(total) },
    output: [`Total: ${total}`],
    visual: { kind: 'array', items: [...arr], sortedUntil: arr.length - 1 },
  })

  return { code, steps, hasError: false }
}

export function generateDsaTrace(topicId: string, customArray?: number[]): TraceResult {
  switch (topicId) {
    case 'insertion_sort':
      return traceInsertionSort(customArray && customArray.length >= 2 ? customArray : [12, 11, 13, 5, 6])
    case 'max_min_heap':
    case 'fund_heap':
      return traceMaxHeap(customArray && customArray.length >= 2 ? customArray : [4, 10, 3, 5, 1])
    case 'bfs':
      return traceBfs()
    case 'dfs':
      return traceDfs()
    case 'bst':
    case 'fund_tree':
      return traceBst()
    case 'fund_queue':
      return traceQueue()
    case 'fund_stack':
      return traceStack()
    case 'fund_array':
      return traceArray(customArray && customArray.length >= 2 ? customArray : [10, 25, 30, 45, 50])
    default:
      return traceBfs()
  }
}
