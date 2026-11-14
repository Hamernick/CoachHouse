import { beforeEach, describe, expect, it, vi } from "vitest"
import { serializeTableViewCsv, TableCsvLimitError } from "@/features/workspace-data-views/lib/table-csv"
import type { TableAnalysisSnapshot } from "@/features/workspace-data-views/lib/table-analysis"
import { exportNativeTableCsv } from "@/features/workspace-data-views/server/table-export"

const mocks = vi.hoisted(() => ({ user: vi.fn(), rpc: vi.fn(), snapshot: vi.fn() }))
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: mocks.user }, rpc: mocks.rpc }) }))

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
beforeEach(() => {
  vi.resetAllMocks()
  mocks.user.mockResolvedValue({ data: { user: { id: id(10) } }, error: null })
  mocks.rpc.mockReturnValue({ abortSignal: mocks.snapshot })
  mocks.snapshot.mockResolvedValue({ data: fixture(), error: null })
})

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

describe("named native export service", () => {
  const selection = { organizationId: id(10), viewId: id(1), tableId: id(2), viewRevision: 3 }
  it.each([id(10), id(11)])("uses the verified session and named gate, never caller role or general read: %s", async actor => {
    mocks.user.mockResolvedValue({ data: { user: { id: actor } }, error: null })
    const source = fixture(); source.rows = Array.from({ length: 30 }, (_, index) => ({ id: id(100 + index), revision: "1", values: { name: `Row ${index}`, amount: index } })); source.total = 30
    mocks.snapshot.mockResolvedValue({ data: source, error: null })
    const result = await exportNativeTableCsv(selection)
    expect(result).toMatchObject({ ok: true, rowCount: 30, viewId: id(1), tableId: id(2), viewRevision: 3, filename: `table-${id(2)}-view-${id(1)}.csv` })
    if (result.ok) expect(result.csv).toContain('"Row 29","29",""')
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("export_workspace_table_snapshot", { p_org: id(10), p_view: id(1), p_table: id(2), p_view_revision: 3 })
    expect(mocks.snapshot.mock.calls[0][0]).toBeInstanceOf(AbortSignal)
  })
  it.each([null, { ...selection, actorId: id(10) }, { ...selection, role: "admin" }, { ...selection, rows: [] }, { ...selection, viewRevision: 0 }, { ...selection, viewRevision: 2_147_483_648 }])("rejects untrusted authority or invalid selection before auth/RPC", async input => {
    expect(await exportNativeTableCsv(input)).toMatchObject({ ok: false, code: "invalid" })
    expect(mocks.user).not.toHaveBeenCalled(); expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it.each([{ data: { user: null }, error: null }, { data: { user: { id: id(10) } }, error: { message: "secret" } }])("requires an authenticated session before dispatch", async auth => {
    mocks.user.mockResolvedValue(auth)
    expect(await exportNativeTableCsv(selection)).toMatchObject({ ok: false, code: "denied" })
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it.each([["42501", "denied"], ["40001", "conflict"], ["55P03", "conflict"], ["22023", "too_large"], ["54000", "too_large"], ["other", "unavailable"]])("propagates gate refusal %s without source bytes, provider fallback or retries", async (code, expected) => {
    mocks.snapshot.mockResolvedValue({ data: fixture(), error: { code, message: "private values and roles" } })
    const result = await exportNativeTableCsv(selection)
    expect(result).toMatchObject({ ok: false, code: expected })
    expect(result).not.toHaveProperty("csv"); expect(JSON.stringify(result)).not.toContain("private values")
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc.mock.calls[0][0]).toBe("export_workspace_table_snapshot")
  })
  it.each(["view", "table", "revision", "partial", "duplicate", "sheets"])("rejects an unconfirmed %s snapshot", async kind => {
    const source = fixture()
    if (kind === "view") source.view.id = id(99)
    if (kind === "table") source.view.tableId = id(99)
    if (kind === "revision") source.view.revision++
    if (kind === "partial") source.total++
    if (kind === "duplicate") source.rows[0].id = source.rows[1].id
    if (kind === "sheets") source.view.source = "sheets"
    mocks.snapshot.mockResolvedValue({ data: source, error: null })
    expect(await exportNativeTableCsv(selection)).toMatchObject({ ok: false, code: "unavailable" })
  })
  it("rejects oversized native replies before returning any file", async () => {
    const source = fixture(); source.rows = Array.from({ length: 100 }, (_, index) => ({ id: id(100 + index), revision: "1", values: { name: "界".repeat(4000) } })); source.total = 100
    mocks.snapshot.mockResolvedValue({ data: source, error: null })
    expect(await exportNativeTableCsv(selection)).toMatchObject({ ok: false, code: "too_large" })
  })
  it("returns a private retryable failure after transport loss without internal replay", async () => {
    mocks.snapshot.mockRejectedValue(new Error("private connection details"))
    expect(await exportNativeTableCsv(selection)).toMatchObject({ ok: false, code: "unavailable" })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })
})
