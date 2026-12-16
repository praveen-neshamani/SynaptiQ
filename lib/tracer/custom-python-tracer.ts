import { TraceError, TraceResult, TraceStep, VisualState } from './types'

type PyVal = number | string | boolean | PyVal[] | null

interface ParsedLine {
  lineNum: number
  indent: number
  raw: string
  trimmed: string
}

class PyTraceRuntimeError extends Error {
  errorType: string
  hint: string
  constructor(errorType: string, message: string, hint: string) {
    super(message)
    this.errorType = errorType
    this.hint = hint
  }
}

function formatVal(val: PyVal): string {
  if (val === null) return 'None'
  if (typeof val === 'boolean') return val ? 'True' : 'False'
  if (typeof val === 'string') return `'${val}'`
  if (Array.isArray(val)) return `[${val.map(formatVal).join(', ')}]`
  return String(val)
}

function serializeEnv(env: Record<string, PyVal>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) {
    out[k] = formatVal(v)
  }
  return out
}

function buildArrayVisual(env: Record<string, PyVal>): VisualState | undefined {
  const listEntry = Object.entries(env).find(([, v]) => Array.isArray(v))
  if (!listEntry) return undefined
  const [name, listVal] = listEntry
  const items = (listVal as PyVal[]).map((item) =>
    typeof item === 'number' || typeof item === 'string' ? item : formatVal(item)
  )

  const pointers: Record<string, number> = {}
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < items.length) {
      if (['i', 'j', 'k', 'idx', 'index', 'low', 'high', 'mid'].includes(k)) {
        pointers[k] = v
      }
    }
  }

  return {
    kind: 'array',
    items,
    pointers: Object.keys(pointers).length > 0 ? pointers : undefined,
    label: `List: ${name}`,
  }
}

function splitTopLevel(str: string, sep = ','): string[] {
  const parts: string[] = []
  let current = ''
  let depth = 0
  let quote: string | null = null

  for (let i = 0; i < str.length; i++) {
    const ch = str[i]
    if (quote) {
      current += ch
      if (ch === quote && str[i - 1] !== '\\') quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      current += ch
      continue
    }
    if (ch === '[' || ch === '(') depth++
    else if (ch === ']' || ch === ')') depth--

    if (ch === sep && depth === 0) {
      parts.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim().length > 0) parts.push(current.trim())
  return parts
}

function evalExpr(exprRaw: string, env: Record<string, PyVal>): PyVal {
  const expr = exprRaw.trim()
  if (!expr) throw new PyTraceRuntimeError('SyntaxError', 'Empty expression', 'Check for a missing value after = or operator.')

  // String literal
  if (
    (expr.startsWith("'") && expr.endsWith("'") && expr.indexOf("'", 1) === expr.length - 1) ||
    (expr.startsWith('"') && expr.endsWith('"') && expr.indexOf('"', 1) === expr.length - 1)
  ) {
    return expr.slice(1, -1)
  }

  // Booleans / None
  if (expr === 'True') return true
  if (expr === 'False') return false
  if (expr === 'None') return null

  // Number literal
  if (/^-?\d+(\.\d+)?$/.test(expr)) {
    return Number(expr)
  }

  // List literal
  if (expr.startsWith('[') && expr.endsWith(']')) {
    const inner = expr.slice(1, -1).trim()
    if (!inner) return []
    return splitTopLevel(inner).map((item) => evalExpr(item, env))
  }

  // Parenthesized expression
  if (expr.startsWith('(') && expr.endsWith(')')) {
    let depth = 0
    let wrapsWhole = true
    for (let i = 0; i < expr.length - 1; i++) {
      if (expr[i] === '(') depth++
      else if (expr[i] === ')') depth--
      if (depth === 0) {
        wrapsWhole = false
        break
      }
    }
    if (wrapsWhole) return evalExpr(expr.slice(1, -1), env)
  }

  // Boolean operators: or / and
  const findTopOp = (ops: string[]): { idx: number; op: string } | null => {
    let depth = 0
    let quote: string | null = null
    for (let i = expr.length - 1; i >= 0; i--) {
      const ch = expr[i]
      if (quote) {
        if (ch === quote) quote = null
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        continue
      }
      if (ch === ']' || ch === ')') depth++
      else if (ch === '[' || ch === '(') depth--
      if (depth !== 0) continue

      for (const op of ops) {
        const start = i - op.length + 1
        if (start >= 0 && expr.slice(start, i + 1) === op) {
          // Ensure keyword ops have spaces around them
          if (/^[a-z]+$/.test(op.trim())) {
            const before = start === 0 ? ' ' : expr[start - 1]
            const after = i + 1 >= expr.length ? ' ' : expr[i + 1]
            if (!/\s/.test(before) || !/\s/.test(after)) continue
          }
          return { idx: start, op }
        }
      }
    }
    return null
  }

  const orMatch = findTopOp(['or'])
  if (orMatch) {
    const left = evalExpr(expr.slice(0, orMatch.idx), env)
    if (Boolean(left)) return left
    return evalExpr(expr.slice(orMatch.idx + 2), env)
  }

  const andMatch = findTopOp(['and'])
  if (andMatch) {
    const left = evalExpr(expr.slice(0, andMatch.idx), env)
    if (!Boolean(left)) return left
    return evalExpr(expr.slice(andMatch.idx + 3), env)
  }

  if (expr.startsWith('not ')) {
    return !Boolean(evalExpr(expr.slice(4), env))
  }

  // Comparisons
  const cmpMatch = findTopOp(['==', '!=', '<=', '>=', '<', '>'])
  if (cmpMatch) {
    const left = evalExpr(expr.slice(0, cmpMatch.idx), env)
    const right = evalExpr(expr.slice(cmpMatch.idx + cmpMatch.op.length), env)
    switch (cmpMatch.op) {
      case '==':
        return left === right
      case '!=':
        return left !== right
      case '<':
        return Number(left) < Number(right)
      case '<=':
        return Number(left) <= Number(right)
      case '>':
        return Number(left) > Number(right)
      case '>=':
        return Number(left) >= Number(right)
    }
  }

  // Addition / Subtraction
  const addMatch = findTopOp(['+', '-'])
  if (addMatch && addMatch.idx > 0) {
    const prevChar = expr[addMatch.idx - 1].trim()
    if (prevChar && !['+', '-', '*', '/', '%', '('].includes(prevChar)) {
      const left = evalExpr(expr.slice(0, addMatch.idx), env)
      const right = evalExpr(expr.slice(addMatch.idx + 1), env)
      if (addMatch.op === '+') {
        if (typeof left === 'string' || typeof right === 'string') {
          return String(left) + String(right)
        }
        return Number(left) + Number(right)
      }
      return Number(left) - Number(right)
    }
  }

  // Multiplication / Division / Modulo
  const mulMatch = findTopOp(['//', '*', '/', '%'])
  if (mulMatch) {
    const left = Number(evalExpr(expr.slice(0, mulMatch.idx), env))
    const right = Number(evalExpr(expr.slice(mulMatch.idx + mulMatch.op.length), env))
    if ((mulMatch.op === '/' || mulMatch.op === '//' || mulMatch.op === '%') && right === 0) {
      throw new PyTraceRuntimeError(
        'ZeroDivisionError',
        'division by zero',
        'The denominator evaluated to 0. Check your divisor variable before dividing.'
      )
    }
    if (mulMatch.op === '*') return left * right
    if (mulMatch.op === '/') return left / right
    if (mulMatch.op === '//') return Math.floor(left / right)
    return left % right
  }

  // Built-in len(...)
  const lenMatch = expr.match(/^len\((.+)\)$/)
  if (lenMatch) {
    const target = evalExpr(lenMatch[1], env)
    if (Array.isArray(target) || typeof target === 'string') return target.length
    throw new PyTraceRuntimeError(
      'TypeError',
      `object has no len()`,
      `len() only works on lists or strings.`
    )
  }

  // List indexing: arr[idx]
  const idxMatch = expr.match(/^([a-zA-Z_]\w*)\[(.+)\]$/)
  if (idxMatch) {
    const varName = idxMatch[1]
    if (!(varName in env)) {
      throw new PyTraceRuntimeError(
        'NameError',
        `name '${varName}' is not defined`,
        `You tried to read '${varName}' before assigning a value to it.`
      )
    }
    const target = env[varName]
    const rawIdx = evalExpr(idxMatch[2], env)
    if (typeof rawIdx !== 'number' || !Number.isInteger(rawIdx)) {
      throw new PyTraceRuntimeError(
        'TypeError',
        'list indices must be integers',
        `Index '${idxMatch[2]}' evaluated to ${formatVal(rawIdx)}, which is not an integer.`
      )
    }
    if (!Array.isArray(target)) {
      throw new PyTraceRuntimeError(
        'TypeError',
        `'${varName}' is not subscriptable`,
        `Only lists can be indexed with [ ].`
      )
    }
    const resolvedIdx = rawIdx < 0 ? target.length + rawIdx : rawIdx
    if (resolvedIdx < 0 || resolvedIdx >= target.length) {
      throw new PyTraceRuntimeError(
        'IndexError',
        `list index ${rawIdx} out of range (length is ${target.length})`,
        `Valid indices for '${varName}' are 0 to ${Math.max(0, target.length - 1)}. Your index was ${rawIdx}.`
      )
    }
    return target[resolvedIdx]
  }

  // Variable lookup
  if (/^[a-zA-Z_]\w*$/.test(expr)) {
    if (!(expr in env)) {
      throw new PyTraceRuntimeError(
        'NameError',
        `name '${expr}' is not defined`,
        `Make sure you define '${expr} = ...' before using it, or check for a typo.`
      )
    }
    return env[expr]
  }

  throw new PyTraceRuntimeError(
    'SyntaxError',
    `Could not parse expression '${expr}'`,
    `Check parentheses, quotes, or operators on this line.`
  )
}

function evalRange(argsRaw: string, env: Record<string, PyVal>): number[] {
  const args = splitTopLevel(argsRaw).map((a) => Number(evalExpr(a, env)))
  let start = 0
  let stop = 0
  let step = 1
  if (args.length === 1) stop = args[0]
  else if (args.length === 2) {
    start = args[0]
    stop = args[1]
  } else if (args.length >= 3) {
    start = args[0]
    stop = args[1]
    step = args[2]
  }
  if (step === 0) {
    throw new PyTraceRuntimeError('ValueError', 'range() step must not be zero', 'Use a non-zero step in range().')
  }
  const res: number[] = []
  if (step > 0) {
    for (let i = start; i < stop; i += step) res.push(i)
  } else {
    for (let i = start; i > stop; i += step) res.push(i)
  }
  return res
}

export function traceCustomPython(code: string): TraceResult {
  const rawLines = code.split(/\r?\n/)
  const parsed: ParsedLine[] = []

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i]
    const trimmed = raw.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const indent = raw.length - raw.trimStart().length
    parsed.push({ lineNum: i + 1, indent, raw, trimmed })
  }

  const steps: TraceStep[] = []
  const env: Record<string, PyVal> = {}
  const output: string[] = []
  const MAX_STEPS = 250

  const pushStep = (line: number, explanation: string, error?: TraceError) => {
    steps.push({
      line,
      explanation,
      variables: serializeEnv(env),
      output: [...output],
      visual: buildArrayVisual(env),
      error,
    })
  }

  const runBlock = (startIdx: number, expectedIndent: number): number => {
    let idx = startIdx
    let prevIfTaken = false

    while (idx < parsed.length) {
      if (steps.length >= MAX_STEPS) {
        const curLine = parsed[idx].lineNum
        const err: TraceError = {
          line: curLine,
          type: 'InfiniteLoopGuard',
          message: 'Stopped after 250 execution steps',
          hint: 'Your loop ran more than 250 steps. Check your loop condition or increment!',
        }
        pushStep(curLine, `Stopped at Line ${curLine}: ${err.message}`, err)
        return parsed.length
      }

      const stmt = parsed[idx]
      if (stmt.indent < expectedIndent) {
        return idx
      }
      if (stmt.indent > expectedIndent) {
        const err: TraceError = {
          line: stmt.lineNum,
          type: 'IndentationError',
          message: 'Unexpected indentation',
          hint: 'Make sure lines inside the same block have matching spaces.',
        }
        pushStep(stmt.lineNum, `Indentation error on Line ${stmt.lineNum}.`, err)
        return parsed.length
      }

      const line = stmt.trimmed

      try {
        // print(...)
        const printMatch = line.match(/^print\((.*)\)$/)
        if (printMatch) {
          const args = printMatch[1].trim() ? splitTopLevel(printMatch[1]).map((a) => evalExpr(a, env)) : []
          const rendered = args
            .map((v) => (typeof v === 'string' ? v : formatVal(v)))
            .join(' ')
          output.push(rendered)
          pushStep(stmt.lineNum, `Print output to console: "${rendered}"`)
          idx++
          prevIfTaken = false
          continue
        }

        // arr.append(val)
        const appendMatch = line.match(/^([a-zA-Z_]\w*)\.append\((.+)\)$/)
        if (appendMatch) {
          const name = appendMatch[1]
          const target = env[name]
          if (!Array.isArray(target)) {
            throw new PyTraceRuntimeError(
              'AttributeError',
              `'${name}' has no method append()`,
              `Make sure '${name}' is initialized as a list, e.g. ${name} = [].`
            )
          }
          const val = evalExpr(appendMatch[2], env)
          target.push(val)
          pushStep(stmt.lineNum, `Append ${formatVal(val)} to the end of list '${name}'.`)
          idx++
          prevIfTaken = false
          continue
        }

        // arr.pop() or arr.pop(0)
        const popMatch = line.match(/^([a-zA-Z_]\w*)\.pop\((.*)\)$/)
        if (popMatch) {
          const name = popMatch[1]
          const target = env[name]
          if (!Array.isArray(target)) {
            throw new PyTraceRuntimeError('AttributeError', `'${name}' is not a list`, `Initialize '${name} = [...]' first.`)
          }
          if (target.length === 0) {
            throw new PyTraceRuntimeError('IndexError', `pop from empty list '${name}'`, `Check 'if ${name}:' before popping!`)
          }
          const arg = popMatch[2].trim()
          const removed = arg === '0' ? target.shift()! : target.pop()!
          pushStep(stmt.lineNum, `Popped ${formatVal(removed)} from '${name}'.`)
          idx++
          prevIfTaken = false
          continue
        }

        // for var in iterable:
        const forMatch = line.match(/^for\s+([a-zA-Z_]\w*)\s+in\s+(.+):$/)
        if (forMatch) {
          const loopVar = forMatch[1]
          const iterExpr = forMatch[2].trim()
          const rangeCall = iterExpr.match(/^range\((.+)\)$/)
          const items: PyVal[] = rangeCall
            ? evalRange(rangeCall[1], env)
            : (() => {
                const v = evalExpr(iterExpr, env)
                if (!Array.isArray(v)) {
                  throw new PyTraceRuntimeError('TypeError', `'${iterExpr}' is not iterable`, `Loop over a list or range(...).`)
                }
                return v
              })()

          const bodyStart = idx + 1
          let bodyEnd = bodyStart
          while (bodyEnd < parsed.length && parsed[bodyEnd].indent > stmt.indent) bodyEnd++

          if (bodyStart >= bodyEnd) {
            throw new PyTraceRuntimeError('IndentationError', 'Expected an indented block after for:', 'Indent the lines inside your loop.')
          }

          const bodyIndent = parsed[bodyStart].indent
          for (const item of items) {
            env[loopVar] = item
            pushStep(stmt.lineNum, `Loop iteration: set ${loopVar} = ${formatVal(item)}.`)
            const res = runBlock(bodyStart, bodyIndent)
            if (res >= parsed.length && steps[steps.length - 1]?.error) return parsed.length
          }
          idx = bodyEnd
          prevIfTaken = false
          continue
        }

        // while cond:
        const whileMatch = line.match(/^while\s+(.+):$/)
        if (whileMatch) {
          const condExpr = whileMatch[1]
          const bodyStart = idx + 1
          let bodyEnd = bodyStart
          while (bodyEnd < parsed.length && parsed[bodyEnd].indent > stmt.indent) bodyEnd++
          if (bodyStart >= bodyEnd) {
            throw new PyTraceRuntimeError('IndentationError', 'Expected an indented block after while:', 'Indent the lines inside your while loop.')
          }
          const bodyIndent = parsed[bodyStart].indent

          while (Boolean(evalExpr(condExpr, env))) {
            pushStep(stmt.lineNum, `Check while condition (${condExpr}): True — enter loop body.`)
            const res = runBlock(bodyStart, bodyIndent)
            if (res >= parsed.length && steps[steps.length - 1]?.error) return parsed.length
            if (steps.length >= MAX_STEPS) break
          }
          if (steps.length < MAX_STEPS) {
            pushStep(stmt.lineNum, `Check while condition (${condExpr}): False — exit loop.`)
          }
          idx = bodyEnd
          prevIfTaken = false
          continue
        }

        // if / elif / else
        const ifMatch = line.match(/^(if|elif)\s+(.+):$/)
        if (ifMatch) {
          const kw = ifMatch[1]
          const condExpr = ifMatch[2]
          const bodyStart = idx + 1
          let bodyEnd = bodyStart
          while (bodyEnd < parsed.length && parsed[bodyEnd].indent > stmt.indent) bodyEnd++

          if (kw === 'if') prevIfTaken = false

          if (!prevIfTaken) {
            const cond = Boolean(evalExpr(condExpr, env))
            pushStep(stmt.lineNum, `Evaluate ${kw} (${condExpr}): ${cond ? 'True — run this block.' : 'False — skip this block.'}`)
            if (cond) {
              prevIfTaken = true
              if (bodyStart < bodyEnd) {
                const res = runBlock(bodyStart, parsed[bodyStart].indent)
                if (res >= parsed.length && steps[steps.length - 1]?.error) return parsed.length
              }
            }
          }
          idx = bodyEnd
          continue
        }

        if (line === 'else:') {
          const bodyStart = idx + 1
          let bodyEnd = bodyStart
          while (bodyEnd < parsed.length && parsed[bodyEnd].indent > stmt.indent) bodyEnd++
          if (!prevIfTaken) {
            pushStep(stmt.lineNum, `Previous conditions were False — enter else block.`)
            if (bodyStart < bodyEnd) {
              const res = runBlock(bodyStart, parsed[bodyStart].indent)
              if (res >= parsed.length && steps[steps.length - 1]?.error) return parsed.length
            }
          }
          prevIfTaken = false
          idx = bodyEnd
          continue
        }

        // Augmented assignment: x += 1, x -= 1
        const augMatch = line.match(/^([a-zA-Z_]\w*)\s*(\+=|-=|\*=)\s*(.+)$/)
        if (augMatch) {
          const [, name, op, rhsRaw] = augMatch
          if (!(name in env)) {
            throw new PyTraceRuntimeError('NameError', `name '${name}' is not defined`, `Initialize '${name}' before using ${op}.`)
          }
          const cur = Number(env[name])
          const rhs = Number(evalExpr(rhsRaw, env))
          env[name] = op === '+=' ? cur + rhs : op === '-=' ? cur - rhs : cur * rhs
          pushStep(stmt.lineNum, `Update ${name} (${op} ${rhs}) -> ${name} is now ${formatVal(env[name])}.`)
          idx++
          prevIfTaken = false
          continue
        }

        // List element assignment: arr[i] = val
        const listAssignMatch = line.match(/^([a-zA-Z_]\w*)\[(.+)\]\s*=\s*(.+)$/)
        if (listAssignMatch) {
          const [, name, idxExpr, valExpr] = listAssignMatch
          const target = env[name]
          if (!Array.isArray(target)) {
            throw new PyTraceRuntimeError('TypeError', `'${name}' is not a list`, `Initialize '${name} = [...]' before assigning by index.`)
          }
          const rawIdx = Number(evalExpr(idxExpr, env))
          if (!Number.isInteger(rawIdx) || rawIdx < 0 || rawIdx >= target.length) {
            throw new PyTraceRuntimeError(
              'IndexError',
              `list assignment index ${rawIdx} out of range (length is ${target.length})`,
              `Valid indices for '${name}' are 0 to ${Math.max(0, target.length - 1)}.`
            )
          }
          const val = evalExpr(valExpr, env)
          target[rawIdx] = val
          pushStep(stmt.lineNum, `Assign ${name}[${rawIdx}] = ${formatVal(val)}.`)
          idx++
          prevIfTaken = false
          continue
        }

        // Standard assignment: x = expr
        const assignMatch = line.match(/^([a-zA-Z_]\w*)\s*=\s*(.+)$/)
        if (assignMatch) {
          const [, name, rhs] = assignMatch
          const val = evalExpr(rhs, env)
          env[name] = val
          pushStep(stmt.lineNum, `Set variable ${name} = ${formatVal(val)}.`)
          idx++
          prevIfTaken = false
          continue
        }

        throw new PyTraceRuntimeError(
          'SyntaxError',
          `Unsupported or invalid statement: '${line}'`,
          `Check your syntax on this line (supported: variables, lists, for/while loops, if/elif/else, print, append/pop).`
        )
      } catch (e: unknown) {
        const errObj: TraceError =
          e instanceof PyTraceRuntimeError
            ? { line: stmt.lineNum, type: e.errorType, message: e.message, hint: e.hint }
            : {
                line: stmt.lineNum,
                type: 'RuntimeError',
                message: e instanceof Error ? e.message : 'Execution failed',
                hint: 'Check the syntax and values on this line.',
              }
        pushStep(
          stmt.lineNum,
          `Error stopped execution at Line ${stmt.lineNum} (${errObj.type}): ${errObj.message}`,
          errObj
        )
        return parsed.length
      }
    }

    return idx
  }

  runBlock(0, parsed[0]?.indent ?? 0)

  const hasError = steps.some((s) => Boolean(s.error))
  return { code, steps, hasError }
}
