import { tableAnalysisSnapshotSchema, type calculateCsvCategorySummary } from "./table-analysis"
import { dataColumnsSchema, type DataColumn } from "./schema"

export const TABLE_CSV_MAX_BYTES = 1_000_000
export class TableCsvLimitError extends Error {}

const encoder = new TextEncoder()
// PostgreSQL's saved-view reader uses COLLATE "C", not locale collation or
// JavaScript UTF-16 ordering. Compare UTF-8 bytes, including supplementary text.
function compareText(a: string, b: string) {
  const left = encoder.encode(a), right = encoder.encode(b)
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    if (left[index] !== right[index]) return left[index] < right[index] ? -1 : 1
  }
  return left.length - right.length
}

function validCell(column: DataColumn, value: unknown) {
  if (value === null || value === undefined) return true
  if (column.type === "number") return typeof value === "number" && Number.isFinite(value)
  if (column.type === "boolean") return typeof value === "boolean"
  if (typeof value !== "string") return false
  if (column.type === "select") return column.options.includes(value)
  if (column.type === "date") return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
  return true
}

export function csvCell(value: string | number | boolean | null | undefined) {
  const text = value == null ? "" : String(value)
  // Quoting alone does not neutralize spreadsheet formulas. Preserve genuine
  // numeric negatives while escaping text and headers, even after whitespace.
  const safe = typeof value === "string" && /^[\s\u0000-\u001f]*[=+@-]/u.test(text) ? `'${text}` : text
  return `"${safe.replaceAll('"', '""')}"`
}

export function serializeCsvCategorySummary(summary: ReturnType<typeof calculateCsvCategorySummary>) {
  const header = ["Category", "USD", "Source rows"].map(csvCell).join(",")
  // The calculator returns exact decimal strings, including signed refunds.
  const rows = summary.groups.map(group => [csvCell(group.category), group.amount, csvCell(group.rowNumbers.join(", "))].join(","))
  return "\ufeff" + [header, ...rows, `"Total",${summary.total},""`].join("\r\n") + "\r\n"
}

/** Complete saved native selection, never the current page or a page walk.
 * Export saved visible columns and sort; the authorized SQL snapshot applies
 * the saved filter atomically. No mutation, formula evaluation or provider use. */
export function serializeTableViewCsv(input: unknown): string {
  if (encoder.encode(JSON.stringify(input)).byteLength > TABLE_CSV_MAX_BYTES)
    throw new TableCsvLimitError("The complete saved view exceeds the 1 MB export limit.")
  const snapshot = tableAnalysisSnapshotSchema.parse(input)
  const config = snapshot.view.config
  const columns = new Map(dataColumnsSchema.parse(snapshot.columns).map(column => [column.key, column]))
  const selected = config.columns.map(key => columns.get(key))
  const sort = columns.get(config.sort.column)
  if (!sort || selected.some(column => !column) || new Set(config.columns).size !== selected.length ||
    (config.filter && !columns.has(config.filter.column))) throw new Error("Invalid saved view columns")
  for (const row of snapshot.rows) {
    if (Object.keys(row.values).some(key => !columns.has(key)) ||
      snapshot.columns.some(column => !validCell(column, row.values[column.key]))) throw new Error("Invalid saved table value")
  }
  const rows = [...snapshot.rows].sort((a, b) => {
    const left = a.values[sort.key], right = b.values[sort.key]
    // NULLS LAST in both directions; stable row identity breaks all ties.
    if (left == null || right == null) return left == null && right == null ? compareText(a.id, b.id) : left == null ? 1 : -1
    const order = sort.type === "number" && typeof left === "number" && typeof right === "number"
      ? (left < right ? -1 : left > right ? 1 : 0) : compareText(String(left), String(right))
    return order === 0 ? compareText(a.id, b.id) : config.sort.direction === "asc" ? order : -order
  })
  const chunks = ["\ufeff"]
  let bytes = 3
  function append(values: Parameters<typeof csvCell>[0][]) {
    const line = `${values.map(csvCell).join(",")}\r\n`
    bytes += encoder.encode(line).byteLength
    if (bytes > TABLE_CSV_MAX_BYTES) throw new TableCsvLimitError("The complete CSV exceeds the 1 MB export limit.")
    chunks.push(line)
  }
  append(selected.map(column => column!.label))
  for (const row of rows) append(config.columns.map(key => row.values[key]))
  return chunks.join("")
}
