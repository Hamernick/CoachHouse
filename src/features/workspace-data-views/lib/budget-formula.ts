// A formula reads the currently displayed page and writes a single, rounded value.
type Fraction = { n: bigint; d: bigint }
const zero = BigInt(0), one = BigInt(1)
const numeric = /^(?:\d+(?:\.\d*)?|\.\d+)$/
const address = /^([A-Z]+)([1-9]\d*)$/
const functions = new Set(["SUM", "AVERAGE", "MIN", "MAX", "COUNT"])

function fraction(n: bigint, d = one): Fraction {
  if (!d) throw new Error("Cannot divide by zero.")
  if (d < zero) return fraction(-n, -d)
  let a = n < zero ? -n : n, b = d
  while (b) [a, b] = [b, a % b]
  return { n: n / a, d: d / a }
}

function decimal(value: string) {
  const [whole, part = ""] = value.split(".")
  if (value.length > 60) throw new Error("Number exceeds formula precision.")
  return fraction(BigInt((whole || "0") + part), BigInt(10) ** BigInt(part.length))
}

function combine(a: Fraction, op: string, b: Fraction) {
  if (op === "*") return fraction(a.n * b.n, a.d * b.d)
  if (op === "/") return fraction(a.n * b.d, a.d * b.n)
  return fraction(a.n * b.d + (op === "-" ? -b.n : b.n) * a.d, a.d * b.d)
}

function summarize(name: string, values: Fraction[]) {
  if (name === "COUNT") return fraction(BigInt(values.length))
  if (!values.length && name === "AVERAGE") throw new Error("Average needs a numeric value.")
  if (name === "MIN" || name === "MAX") return values.reduce((a, b) =>
    (name === "MIN" ? a.n * b.d <= b.n * a.d : a.n * b.d >= b.n * a.d) ? a : b, values[0] ?? fraction(zero))
  const sum = values.reduce((a, b) => combine(a, "+", b), fraction(zero))
  return name === "AVERAGE" ? combine(sum, "/", fraction(BigInt(values.length))) : sum
}

export function budgetColumnAddress(index: number): string {
  let result = ""
  for (let i = index + 1; i > 0; i = Math.floor((i - 1) / 26)) result = String.fromCharCode(65 + (i - 1) % 26) + result
  return result
}

export function calculateBudgetFormula(formula: string, columns: readonly { key: string }[], rows: readonly Record<string, string | undefined>[], rowOffset = 0) {
  if (!formula.startsWith("=") || formula.length > 512) throw new Error("Enter a formula of up to 512 characters beginning with =.")
  const tokens = formula.slice(1).toUpperCase().match(/[A-Z]+[0-9]*|(?:\d+(?:\.\d*)?|\.\d+)|[^\s]/g) ?? []
  let pos = 0
  const peek = () => tokens[pos]
  function consume(expected: string) {
    if (tokens[pos++] !== expected) throw new Error("Check formula syntax.")
  }
  function coordinates(token: string) {
    const match = address.exec(token)
    if (!match) throw new Error("Expected a cell reference such as B2.")
    const col = [...match[1]].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1
    const row = Number(match[2]) - 1 - rowOffset
    if (col >= columns.length || row < 0 || row >= rows.length) throw new Error("Reference is outside the displayed rows or columns.")
    return { row, col }
  }
  function read(row: number, col: number) {
    const value = (rows[row][columns[col].key] ?? "").trim()
    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) ? decimal(value.replace(/^\+/, "")) : null
  }
  function expression(): Fraction {
    let result = term()
    while (peek() === "+" || peek() === "-") result = combine(result, tokens[pos++], term())
    return result
  }
  function term(): Fraction {
    let result = atom()
    while (peek() === "*" || peek() === "/") result = combine(result, tokens[pos++], atom())
    return result
  }
  function argument(): Fraction[] {
    if (address.test(peek()) && tokens[pos + 1] === ":") {
      const a = coordinates(tokens[pos++])
      consume(":")
      const b = coordinates(tokens[pos++])
      const values: Fraction[] = []
      for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++)
        for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++) {
          const value = read(r, c)
          if (value) values.push(value)
        }
      return values
    }
    if (address.test(peek()) && [",", ")"].includes(tokens[pos + 1])) {
      const c = coordinates(tokens[pos++])
      const value = read(c.row, c.col)
      return value ? [value] : []
    }
    return [expression()]
  }
  function atom(): Fraction {
    const token = tokens[pos++]
    if (token === "+" || token === "-") {
      const value = atom()
      return { ...value, n: token === "-" ? -value.n : value.n }
    }
    if (numeric.test(token)) return decimal(token)
    if (address.test(token)) {
      const { row, col } = coordinates(token)
      const value = read(row, col)
      if (!value && rows[row][columns[col].key]?.trim()) throw new Error("Referenced cell contains text.")
      return value ?? fraction(zero)
    }
    if (token === "(") {
      const result = expression()
      consume(")")
      return result
    }
    if (!functions.has(token)) throw new Error("Use arithmetic, SUM, AVERAGE, MIN, MAX or COUNT.")
    consume("(")
    const values = argument()
    while (peek() === ",") {
      pos++
      values.push(...argument())
    }
    consume(")")
    return summarize(token, values)
  }
  const result = expression()
  if (pos !== tokens.length) throw new Error("Check formula syntax.")
  const hundred = BigInt(100), two = BigInt(2)
  const cents = ((result.n < zero ? -result.n : result.n) * hundred * two + result.d) / (result.d * two)
  const digits = (cents % hundred).toString().padStart(2, "0").replace(/0+$/, "")
  return (result.n < zero && cents ? "-" : "") + (cents / hundred).toString() + (digits ? "." + digits : "")
}
