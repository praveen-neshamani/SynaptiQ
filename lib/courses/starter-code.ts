export type PlaygroundLanguage = 'python' | 'java' | 'c' | 'cpp'

export interface StarterTemplate {
  id: string
  label: string
  code: Record<PlaygroundLanguage, string>
}

const DEFAULT_TEMPLATES: Record<PlaygroundLanguage, string> = {
  python: `# Write or paste any Python code to trace line-by-line
def binary_search(arr, target):
    low, high = 0, len(arr) - 1
    while low <= high:
        mid = (low + high) // 2
        if arr[mid] == target:
            return mid
        elif arr[mid] < target:
            low = mid + 1
        else:
            high = mid - 1
    return -1

nums = [2, 5, 8, 12, 16, 23, 38]
print("Index:", binary_search(nums, 16))
`,
  java: `public class Main {
  public static int binarySearch(int[] arr, int target) {
    int low = 0, high = arr.length - 1;
    while (low <= high) {
      int mid = (low + high) / 2;
      if (arr[mid] == target) return mid;
      if (arr[mid] < target) low = mid + 1;
      else high = mid - 1;
    }
    return -1;
  }

  public static void main(String[] args) {
    int[] nums = {2, 5, 8, 12, 16, 23};
    System.out.println(binarySearch(nums, 16));
  }
}`,
  c: `#include <stdio.h>

int main() {
  int arr[] = {2, 5, 8, 12, 16};
  int n = 5, target = 12;
  for (int i = 0; i < n; i++) {
    if (arr[i] == target) {
      printf("Found at %d\\n", i);
      break;
    }
  }
  return 0;
}`,
  cpp: `#include <iostream>
#include <vector>
using namespace std;

int main() {
  vector<int> nums = {2, 5, 8, 12, 16};
  int sum = 0;
  for (int x : nums) {
    sum += x;
  }
  cout << "Sum: " << sum << endl;
  return 0;
}`,
}

export const DSA_STARTER_TEMPLATES: Record<string, StarterTemplate> = {
  bfs: {
    id: 'bfs',
    label: 'Breadth-First Search (BFS)',
    code: {
      ...DEFAULT_TEMPLATES,
      python: `from collections import deque

def bfs(graph, start):
    visited = set([start])
    queue = deque([start])
    order = []

    while queue:
        node = queue.popleft()
        order.append(node)
        for neighbor in graph[node]:
            if neighbor not in visited:
                visited.add(neighbor)
                queue.append(neighbor)
    return order

graph = {
    'A': ['B', 'C'],
    'B': ['D', 'E'],
    'C': ['F'],
    'D': [], 'E': [], 'F': []
}
print("BFS:", bfs(graph, 'A'))
`,
    },
  },
  dfs: {
    id: 'dfs',
    label: 'Depth-First Search (DFS)',
    code: {
      ...DEFAULT_TEMPLATES,
      python: `def dfs(graph, node, visited=None, order=None):
    if visited is None:
        visited = set()
        order = []
    visited.add(node)
    order.append(node)

    for neighbor in graph[node]:
        if neighbor not in visited:
            dfs(graph, neighbor, visited, order)
    return order

graph = {
    'A': ['B', 'C'],
    'B': ['D', 'E'],
    'C': ['F'],
    'D': [], 'E': [], 'F': []
}
print("DFS:", dfs(graph, 'A'))
`,
    },
  },
  bst: {
    id: 'bst',
    label: 'Binary Search Tree (BST)',
    code: {
      ...DEFAULT_TEMPLATES,
      python: `class Node:
    def __init__(self, val):
        self.val = val
        self.left = None
        self.right = None

def insert(root, val):
    if root is None:
        return Node(val)
    if val < root.val:
        root.left = insert(root.left, val)
    else:
        root.right = insert(root.right, val)
    return root

def inorder(root, res):
    if root:
        inorder(root.left, res)
        res.append(root.val)
        inorder(root.right, res)

root = None
for v in [10, 5, 15, 3, 7]:
    root = insert(root, v)

out = []
inorder(root, out)
print("Inorder:", out)
`,
    },
  },
  insertion_sort: {
    id: 'insertion_sort',
    label: 'Insertion Sort',
    code: {
      ...DEFAULT_TEMPLATES,
      python: `def insertion_sort(arr):
    for i in range(1, len(arr)):
        key = arr[i]
        j = i - 1
        while j >= 0 and arr[j] > key:
            arr[j + 1] = arr[j]
            j -= 1
        arr[j + 1] = key
    return arr

data = [12, 11, 13, 5, 6]
print("Sorted:", insertion_sort(data))
`,
    },
  },
  max_min_heap: {
    id: 'max_min_heap',
    label: 'Min / Max Heap (Heapify)',
    code: {
      ...DEFAULT_TEMPLATES,
      python: `def heapify_max(arr, n, i):
    largest = i
    left = 2 * i + 1
    right = 2 * i + 2

    if left < n and arr[left] > arr[largest]:
        largest = left
    if right < n and arr[right] > arr[largest]:
        largest = right

    if largest != i:
        arr[i], arr[largest] = arr[largest], arr[i]
        heapify_max(arr, n, largest)

arr = [4, 10, 3, 5, 1]
n = len(arr)
for i in range(n // 2 - 1, -1, -1):
    heapify_max(arr, n, i)

print("Max Heap:", arr)
`,
    },
  },
  fund_queue: {
    id: 'fund_queue',
    label: 'Queue (FIFO)',
    code: {
      ...DEFAULT_TEMPLATES,
      python: `queue = []
queue.append('Task 1')
queue.append('Task 2')
queue.append('Task 3')

first = queue.pop(0)
print("Dequeued:", first)
print("Remaining:", queue)
`,
    },
  },
  fund_stack: {
    id: 'fund_stack',
    label: 'Stack (LIFO)',
    code: {
      ...DEFAULT_TEMPLATES,
      python: `stack = []
stack.append(10)
stack.append(20)
stack.append(30)

top = stack.pop()
print("Popped:", top)
print("Remaining:", stack)
`,
    },
  },
  fund_tree: {
    id: 'fund_tree',
    label: 'Tree Structure',
    code: {
      ...DEFAULT_TEMPLATES,
      python: `class TreeNode:
    def __init__(self, val):
        self.val = val
        self.children = []

root = TreeNode('Root')
child1 = TreeNode('Left')
child2 = TreeNode('Right')
root.children.extend([child1, child2])
print(root.val, "->", [c.val for c in root.children])
`,
    },
  },
  fund_array: {
    id: 'fund_array',
    label: 'Array Indexing',
    code: {
      ...DEFAULT_TEMPLATES,
      python: `arr = [10, 25, 30, 45, 50]
arr[2] = 99
for idx, val in enumerate(arr):
    print(f"index {idx}: {val}")
`,
    },
  },
  fund_heap: {
    id: 'fund_heap',
    label: 'Heap Fundamentals',
    code: {
      ...DEFAULT_TEMPLATES,
      python: `import heapq

nums = [9, 4, 7, 1, 3]
heapq.heapify(nums)
print("Min Heap:", nums)
print("Smallest:", heapq.heappop(nums))
`,
    },
  },
}

export function getStarterCode(topicId: string | undefined, language: PlaygroundLanguage): string {
  if (topicId && DSA_STARTER_TEMPLATES[topicId]) {
    return DSA_STARTER_TEMPLATES[topicId].code[language]
  }
  return DEFAULT_TEMPLATES[language]
}
