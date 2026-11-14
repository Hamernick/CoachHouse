import { describe, expect, it } from "vitest"
import { serializeTableViewCsv, TableCsvLimitError } from "@/features/workspace-data-views/lib/table-csv"
import type { TableAnalysisSnapshot } from "@/features/workspace-data-views/lib/table-analysis"

const id = (value: number) => `10000000-0000-4000-8000-${String(value).padStart(12, "0")}`
function fixture(): TableAnalysisSnapshot {
  return {
    view: { id: id(1), name: "Saved people", revision: 3, source: "table", tableId: id(2), config: { columns: ["name", "amount", "active"], sort: { column: "amount", direction: "asc" }, filter: null } },
    columns: [
      { key: "name", label: "Name", type: "text", options: [], writable: true },
      { key: "amount", label: "Amount", type: "number", options: [], writable: true },
      { key: "active", label: "Active", type: "boolean", options: [], writable: true },
      { key: "private_note", label: "Hidden", type: "text", options: [], writable: true },
    ],
    rows: [
      { id: id(4), revision: "2", values: { name: "Ada", amount: 10, active: false, private_note: "not selected" } },
      { id: id(3), revision: "1", values: { name: "Jo", amount: -2, active: true } },
      { id: id(5), revision: "1", values: { name: "Empty", amount: null } },
    ], total: 3, complete: true,
  }
}

describe("complete native saved-view CSV", () => {
  it("preserves saved column order, numeric types, nulls and complete sorted rows without mutating the snapshot", () => {
    const source = fixture(), before = structuredClone(source)
    expect(serializeTableViewCsv(source)).toBe('\ufeff"Name","Amount","Active"\r\n"Jo","-2","true"\r\n"Ada","10","false"\r\n"Empty","",""\r\n')
    expect(source).toEqual(before)
  })
  it("exports empty selections with headers and every row beyond the visible 25", () => {
    const source = fixture(); source.rows = []; source.total = 0
    expect(serializeTableViewCsv(source)).toBe('\ufeff"Name","Amount","Active"\r\n')
    source.rows = Array.from({ length: 500 }, (_, index) => ({ id: id(100 + index), revision: "1", values: { name: `Row ${index}`, amount: index } })); source.total = 500
    expect(serializeTableViewCsv(source).split("\r\n")).toHaveLength(502)
    expect(serializeTableViewCsv(source)).toContain('"Row 499","499",""')
  })
  it.each(["=1+1", "+SUM(A1)", "@SUM(A1)", "-2", " \t\r=1", "\u0001+2"])("neutralizes formula text and headers: %j", value => {
    const source = fixture(); source.columns[0].label = value; source.rows[0].values.name = value
    const csv = serializeTableViewCsv(source)
    expect(csv).toContain(`"'${value}"`)
    expect(csv).not.toContain('"\'-2","true"') // Numeric -2 is retained as numeric text.
  })
  it("preserves quoted commas, multiline Unicode and explicit saved visible columns", () => {
    const source = fixture(); source.view.config.columns = ["active", "name"]; source.rows[0].values.name = 'Zoë, "A"\n第二行'
    const csv = serializeTableViewCsv(source)
    expect(csv).toContain('"false","Zoë, ""A""\n第二行"')
    expect(csv).not.toContain("Hidden"); expect(csv).not.toContain("not selected"); expect(csv).not.toContain("Amount")
  })
  it.each(["asc", "desc"] as const)("uses C-collation %s with nulls last and stable ID ties", direction => {
    const source = fixture(); source.view.config.columns = ["name"]; source.view.config.sort = { column: "name", direction }
    const names = ["é", "Z", "a", "\uE000", "𐀀", null, "a"]
    source.rows = names.map((name, index) => ({ id: id(100 + index), revision: "1", values: { name } })); source.total = names.length
    const sorted = direction === "asc" ? ["Z", "a", "a", "é", "\uE000", "𐀀", ""] : ["𐀀", "\uE000", "é", "a", "a", "Z", ""]
    expect(serializeTableViewCsv(source)).toBe('\ufeff"Name"\r\n' + sorted.map(name => `"${name}"\r\n`).join(""))
  })
  it("keeps numeric descending order and nulls last", () => {
    const source = fixture(); source.view.config.sort.direction = "desc"
    expect(serializeTableViewCsv(source).split("\r\n").slice(1, 4)).toEqual(['"Ada","10","false"', '"Jo","-2","true"', '"Empty","",""'])
  })
  it("breaks equal sort values by row identity in both directions", () => {
    const source = fixture(); source.rows[0].values.amount = -2
    for (const direction of ["asc", "desc"] as const) {
      source.view.config.sort.direction = direction
      expect(serializeTableViewCsv(source).split("\r\n").slice(1, 3)).toEqual(['"Jo","-2","true"', '"Ada","-2","false"'])
    }
  })
  it.each(["date", "select"] as const)("preserves valid %s cells and refuses invalid values", type => {
    const source = fixture(); source.columns[0] = { ...source.columns[0], type, options: ["First", "Second"] }
    for (const row of source.rows) row.values.name = type === "date" ? "2026-11-14" : "First"
    expect(serializeTableViewCsv(source)).toContain(type === "date" ? '"2026-11-14"' : '"First"')
    source.rows[0].values.name = type === "date" ? "2026-02-30" : "Unknown"
    expect(() => serializeTableViewCsv(source)).toThrow()
  })
  it.each(["count", "incomplete", "duplicate", "over500", "foreign-source", "missing-column", "duplicate-column", "bad-sort", "bad-filter", "bad-number", "bad-boolean", "unknown-cell"])("fails the entire export for %s", kind => {
    const source = fixture()
    if (kind === "count") source.total++
    if (kind === "incomplete") Object.assign(source, { complete: false })
    if (kind === "duplicate") source.rows[1].id = source.rows[0].id
    if (kind === "over500") { source.rows = Array.from({ length: 501 }, (_, index) => ({ id: id(100 + index), revision: "1", values: {} })); source.total = 501 }
    if (kind === "foreign-source") source.view.source = "sheets"
    if (kind === "missing-column") source.view.config.columns = ["missing"]
    if (kind === "duplicate-column") source.view.config.columns = ["name", "name"]
    if (kind === "bad-sort") source.view.config.sort.column = "missing"
    if (kind === "bad-filter") source.view.config.filter = { column: "missing", value: "x" }
    if (kind === "bad-number") source.rows[0].values.amount = "10"
    if (kind === "bad-boolean") source.rows[0].values.active = "false"
    if (kind === "unknown-cell") source.rows[0].values.unknown = "value"
    expect(() => serializeTableViewCsv(source)).toThrow()
  })
  it("rejects oversized UTF-8 input instead of sampling or truncating", () => {
    const source = fixture(); source.rows = Array.from({ length: 100 }, (_, index) => ({ id: id(100 + index), revision: "1", values: { name: "界".repeat(4000) } })); source.total = 100
    expect(() => serializeTableViewCsv(source)).toThrow(TableCsvLimitError)
  })
  it("rejects more than the supported 12 source columns", () => {
    const source = fixture()
    source.columns.push(...Array.from({ length: 9 }, (_, index) => ({ ...source.columns[0], key: `extra_${index}` })))
    expect(() => serializeTableViewCsv(source)).toThrow()
  })
})
