import { z } from "zod"
import { googleSheetRangeSchema } from "@/features/google-drive/client"
import { parseDataTableCsv } from "./import"
import { dataViewPageSchema } from "./schema"
import { tableAnalysisParametersSchema, tableAnalysisMaxGroups, tableAnalysisGroupLabelSchema, tableAnalysisRequestSchema, type TableAnalysisRequest } from "@/lib/workspace/table-analysis-schema"

const selectionSchema = z.strictObject({
  view: dataViewPageSchema.shape.view.unwrap(), columns: dataViewPageSchema.shape.columns,
  rows: z.array(dataViewPageSchema.shape.rows.element).max(500),
  total: z.number().int().nonnegative().max(500), complete: z.literal(true),
}).refine(value => value.total === value.rows.length &&
  new Set(value.rows.map(row => row.id)).size === value.rows.length && new Set(value.columns.map(col => col.key)).size === value.columns.length,
"A complete table selection is required")
export const tableAnalysisSnapshotSchema = selectionSchema.safeExtend({sheet:z.never().optional()}).refine(value => value.view.source === "table" && value.view.tableId !== null)
export const sheetAnalysisSnapshotSchema = selectionSchema.safeExtend({
  sheet: z.strictObject({ range: googleSheetRangeSchema, title:z.string().max(1024), sheetTitle:z.string().max(100),
    sourceRevision:z.string().regex(/^[a-f0-9]{64}$/), executionIdentity:z.string().regex(/^[a-f0-9]{64}$/), providerVersion:z.string().regex(/^\d+$/),
    rangeRows:z.int().min(1).max(500), blankRows:z.int().min(0).max(500), filterBasis:z.literal("formatted_values"), hiddenRows:z.literal("included") }),
}).refine(value => value.view.source === "sheets" && value.view.tableId === null && value.sheet.rangeRows === value.sheet.range.rowCount-1)
export const budgetAnalysisSnapshotSchema = z.union([tableAnalysisSnapshotSchema,sheetAnalysisSnapshotSchema])
export type TableAnalysisSnapshot = z.infer<typeof tableAnalysisSnapshotSchema>

function cents(value: unknown): bigint {
  // Canonical JSON numbers only. Reject ambiguous strings, nulls, rounding and
  // exponent/unsafe magnitudes instead of silently coercing financial data.
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1_000_000_000_000) throw Error("Invalid amount")
  return decimalCents(String(value))
}

function decimalCents(value: string): bigint {
  const match = /^(-?)(0|[1-9]\d*)(?:\.(\d{1,2}))?$/.exec(value)
  if (!match) throw Error("Amounts must have at most two decimal places")
  return BigInt(match[1] ? -1 : 1) * (BigInt(match[2]) * BigInt(100) + BigInt((match[3] ?? "").padEnd(2,"0")))
}

function csvAmountCents(value: unknown): bigint {
  if (typeof value !== "string" || value.length > 17) throw Error("Invalid CSV amount")
  const exact = decimalCents(value)
  const limit = BigInt(100_000_000_000_000)
  if (exact < -limit || exact > limit) throw Error("Invalid CSV amount")
  return exact
}

const money = (value: bigint) => `${value < BigInt(0) ? "-" : ""}${(value < BigInt(0) ? -value : value) / BigInt(100)}.${String((value < BigInt(0) ? -value : value) % BigInt(100)).padStart(2,"0")}`

export function calculateTableBudget(snapshot: z.infer<typeof budgetAnalysisSnapshotSchema>, request: TableAnalysisRequest) {
  const { id: _source, ...parameters } = tableAnalysisRequestSchema.parse(request)
  return calculateBudgetSelection(budgetAnalysisSnapshotSchema.parse(snapshot),parameters)
}

export function calculateBudgetSelection(data: Pick<TableAnalysisSnapshot,"columns"|"rows">, request: z.infer<typeof tableAnalysisParametersSchema>) {
  const input = tableAnalysisParametersSchema.parse(request)
  for (const key of [input.budgetColumn,input.actualColumn]) if (data.columns.find(col => col.key === key)?.type !== "number") throw Error("Amount columns must be numeric")
  for (const key of [input.currencyColumn,input.periodColumn,...(input.groupByColumn ? [input.groupByColumn] : [])]) if (!["text","select"].includes(data.columns.find(col => col.key === key)?.type ?? "")) throw Error("Currency, month and grouping columns must be explicit text or selections")
  const current = { budget: BigInt(0), actual: BigInt(0), matchedRows: 0 }
  const groups = new Map<string,typeof current>()
  const previous = { budget: BigInt(0), actual: BigInt(0), matchedRows: 0 }
  for (const row of data.rows) {
    const currency = row.values[input.currencyColumn], period = row.values[input.periodColumn]
    if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency) || typeof period !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw Error("Invalid currency or monthly period")
    const totals = period === input.period ? current : period === input.compareToPeriod ? previous : null
    if (!totals) continue
    // A declared period with mixed currencies needs an explicit separate view,
    // not an implicit exclusion or an exchange-rate guess.
    if (currency !== input.currency) throw Error("Mixed currency in selected period")
    const budget = cents(row.values[input.budgetColumn]), actual = cents(row.values[input.actualColumn])
    if (input.groupByColumn) {
      const label = tableAnalysisGroupLabelSchema.parse(row.values[input.groupByColumn])
      const column = data.columns.find(col => col.key === input.groupByColumn)!
      if (column.type === "select" && !column.options.includes(label)) throw Error("Unknown group selection")
      const group = groups.get(label) ?? { budget: BigInt(0), actual: BigInt(0), matchedRows: 0 }
      group.budget += budget; group.actual += actual; group.matchedRows++
      groups.set(label,group)
      if (groups.size > tableAnalysisMaxGroups) throw Error("Too many groups for a complete calculation")
    }
    totals.budget += budget; totals.actual += actual; totals.matchedRows++
  }
  if (!current.matchedRows || (input.compareToPeriod && !previous.matchedRows)) throw Error("No complete rows for a declared period")
  const totals = (value: typeof current) => ({ matchedRows: value.matchedRows, budget: money(value.budget), actual: money(value.actual), delta: money(value.actual-value.budget), deltaDefinition: "actual_minus_budget" as const })
  return { ...totals(current), ...(input.groupByColumn ? {groups:[...groups].map(([label,value]) => ({label,...totals(value)}))} : {}), ...(input.compareToPeriod ? { comparison: {
    period: input.compareToPeriod, ...totals(previous),
    differences: { budget: money(current.budget-previous.budget), actual: money(current.actual-previous.actual),
      delta: money((current.actual-current.budget)-(previous.actual-previous.budget)), definition: "selected_minus_comparison" as const },
  } } : {}) }
}

/** CSV has no intrinsic numeric types. Only the two explicitly declared amount
 * columns are converted, after a lossless decimal grammar check. Never import. */
export function parseBudgetCsv(text: string) {
  const parsed = parseDataTableCsv(text)
  if (!parsed.rows.length || parsed.columns.length < 4 ||
      new Set(parsed.columns.map(col => col.label.toLowerCase())).size !== parsed.columns.length)
    throw Error("CSV requires data and distinct column headers")
  return parsed
}
export function calculateCsvBudget(text: string, request: TableAnalysisRequest) {
  const input = tableAnalysisRequestSchema.parse(request), parsed = parseBudgetCsv(text)
  if (!input.id.startsWith("file:")) throw Error("CSV requires a file reference")
  const amounts = new Set([input.budgetColumn,input.actualColumn])
  const columns = parsed.columns.map(col => ({...col,type:amounts.has(col.key) ? "number" as const : col.type}))
  const rows = parsed.rows.map(values => {
    const typed = {...values}
    for (const key of amounts) {
      // Convert only after applying the existing decimal precision and magnitude limits.
      typed[key] = Number(csvAmountCents(values[key])) / 100
    }
    return {id:"",revision:"",values:typed}
  })
  const { id: _source, ...parameters } = input
  return {...calculateBudgetSelection({columns,rows},parameters),dataRows:rows.length,columns:parsed.columns.map(({key,label})=>({key,label}))}
}

function categoryAmounts(text: string) {
  const ranges: { start: number; end: number }[] = []
  const parsed = parseDataTableCsv(text, (start, end) => ranges.push({ start, end }))
  const columns = new Map(parsed.columns.map(column => [column.label.toLowerCase(), column.key]))
  const categoryColumn = columns.get("category")
  const amountColumn = columns.get("usd")
  if (columns.size !== parsed.columns.length || !categoryColumn || !amountColumn || !parsed.rows.length) {
    throw Error("Use a CSV with distinct Category and USD columns and at least one data row.")
  }

  return parsed.rows.map((record, index) => ({
    category: tableAnalysisGroupLabelSchema.parse(record[categoryColumn]),
    cents: csvAmountCents(record[amountColumn]),
    rowNumber: index + 2,
    ...ranges[index + 1],
  }))
}

/** Sum exact amounts before formatting. Preserve CSV record numbers even for quoted line breaks. */
export function calculateCsvCategorySummary(text: string) {
  const rows = categoryAmounts(text)
  const groups = new Map<string, { cents: bigint; rowNumbers: number[] }>()
  let total = BigInt(0)
  for (const row of rows) {
    const group = groups.get(row.category) ?? { cents: BigInt(0), rowNumbers: [] }
    group.cents += row.cents
    group.rowNumbers.push(row.rowNumber)
    groups.set(row.category, group)
    total += row.cents
  }
  if (groups.size > tableAnalysisMaxGroups) throw Error("Too many CSV categories")
  return {
    groups: Array.from(groups, ([category, group]) => ({ category, amount: money(group.cents), rowNumbers: group.rowNumbers })),
    total: money(total),
    rows: rows.map(row => [row.rowNumber, row.start, row.end] as [number, number, number]),
  }
}

export function calculateCsvCategoryTotal(text: string, category: string) {
  const requested = tableAnalysisGroupLabelSchema.parse(category).toLowerCase()
  const matching = categoryAmounts(text).filter(row => row.category.toLowerCase() === requested)
  const labels = new Set(matching.map(row => row.category))
  if (labels.size > 1) throw Error("More than one CSV category matches this name.")
  const [matchedCategory] = labels
  if (!matchedCategory) throw Error("No CSV rows match this category.")
  const total = matching.reduce((sum, row) => sum + row.cents, BigInt(0))
  const rows = matching.map(({ rowNumber, start, end, cents }) => ({ rowNumber, start, end, amount: money(cents) }))
  return { category: matchedCategory, currency: "USD" as const, total: money(total), rows }
}
