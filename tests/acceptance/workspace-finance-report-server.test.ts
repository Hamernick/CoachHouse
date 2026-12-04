import { PDFDocument } from "pdf-lib"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/supabase"

const { canViewWorkspaceFinanceMock, resolveAuthenticatedAppContextMock } = vi.hoisted(() => ({
  canViewWorkspaceFinanceMock: vi.fn(),
  resolveAuthenticatedAppContextMock: vi.fn(),
}))
vi.mock("@/lib/auth/request-context", () => ({ resolveAuthenticatedAppContext: resolveAuthenticatedAppContextMock }))
vi.mock("@/lib/workspace/workspace-finance-access", () => ({ canViewWorkspaceFinance: canViewWorkspaceFinanceMock }))

// Exercise the real readers, mappings, report builder and serializers. Only the
// authenticated context and database transport are doubled; no live DB is used.
import { buildWorkspaceFinanceReportDownload } from "@/features/workspace-finance/server/report-export"
import { loadOrganizationFinanceRecords } from "@/features/workspace-finance/server/records"
import { loadOrganizationFinanceEngagementEvents } from "@/features/workspace-finance/server/engagement-events"

const tables = ["organization_finance_records", "organization_finance_record_evidence", "organization_finance_record_corrections", "organization_finance_engagement_events", "programs"] as const
type Table = typeof tables[number]
type Row = Record<string, unknown>
const orgId = "organization"
const timestamp = "2026-08-13T16:00:00.000Z"
const limitError = { error: "Finance report exceeds the supported limit of 500 rows per source. No file was generated.", status: 409 }
const readError = { error: "Unable to build the Finance report.", status: 500 }

function rows(table: Table, length: number): Row[] {
  return Array.from({ length }, (_, i) => {
    const common = { id: `${table}-${i}`, org_id: orgId, created_at: timestamp }
    switch (table) {
      case "organization_finance_records": return { ...common, id: `record-${i}`, program_id: "program-0", effective_at: timestamp, source_label: "Stripe", record_type: "donation", amount_cents: 5000, currency_code: "USD", direction: "in", status: "reconciled", source_kind: "donations", reconciled_at: timestamp }
      case "organization_finance_record_evidence": return { ...common, record_id: `record-${i}`, external_reference: `receipt-${i}`, file_name: null }
      case "organization_finance_record_corrections": return { ...common, original_record_id: `record-${i}`, replacement_record_id: `replacement-${i}`, reason: "Correction" }
      case "organization_finance_engagement_events": return { ...common, occurred_at: timestamp, event_type: "view", source_label: "Fundraising page" }
      case "programs": return { ...common, id: `program-${i}`, user_id: orgId, title: "Community program" }
    }
  })
}

function createContext() {
  const data = Object.fromEntries(tables.map(table => [table, rows(table, 1)])) as Record<Table, Row[]>
  const overrides: Partial<Record<Table, { count?: number | null; error?: { message: string }; maxRows?: number; nullData?: boolean }>> = {}
  const reads: Array<{ table: Table; exact: boolean; eq: Array<[string, unknown]>; included: Array<[string, readonly unknown[]]> }> = []
  const from = vi.fn((table: Table) => {
    const read = { table, exact: false, eq: [] as Array<[string, unknown]>, included: [] as Array<[string, readonly unknown[]]> }
    reads.push(read)
    let limit = Infinity
    const result = () => {
      const selected = data[table].filter(row => read.eq.every(([key, value]) => row[key] === value) && read.included.every(([key, values]) => values.includes(row[key])))
      const override = overrides[table] ?? {}
      return {
        data: override.nullData ? null : selected.slice(0, Math.min(limit, override.maxRows ?? Infinity)),
        count: "count" in override ? override.count : read.exact ? selected.length : null,
        error: override.error ?? null,
      }
    }
    const query = {
      select: vi.fn(),
      eq: vi.fn(),
      in: vi.fn(),
      order: vi.fn(),
      limit: vi.fn(),
      returns: vi.fn(),
      then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve),
    }
    query.select.mockImplementation((_columns: string, options?: { count: string }) => { read.exact = options?.count === "exact"; return query })
    query.eq.mockImplementation((key: string, value: unknown) => { read.eq.push([key, value]); return query })
    query.in.mockImplementation((key: string, values: readonly unknown[]) => { read.included.push([key, values]); return query })
    query.order.mockReturnValue(query)
    query.limit.mockImplementation((value: number) => { limit = value; return query })
    query.returns.mockReturnValue(query)
    return query
  })
  return { data, overrides, reads, activeOrg: { orgId, role: "board" }, supabase: { from } as unknown as SupabaseClient<Database>, from, user: { id: "member" } }
}

let context: ReturnType<typeof createContext>
function fill(table: Table, length: number) {
  context.data[table] = rows(table, length)
  // Evidence predicates must see the actual selected record IDs. A 501st
  // evidence row is attached to an included record, not excluded by the query.
  if (table === "organization_finance_record_evidence") {
    context.data.organization_finance_records = rows("organization_finance_records", 500)
    context.data[table].forEach((row, i) => { row.record_id = `record-${i % 500}` })
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  context = createContext()
  resolveAuthenticatedAppContextMock.mockResolvedValue(context)
  canViewWorkspaceFinanceMock.mockResolvedValue(true)
})

describe("workspace Finance report server boundary", () => {
  it("rejects signed-out and unauthorized requests before any data or count query", async () => {
    resolveAuthenticatedAppContextMock.mockRejectedValueOnce(new Error("Not authenticated"))
    expect(await buildWorkspaceFinanceReportDownload({ format: "csv" })).toEqual({ error: "Unauthorized", status: 401 })
    canViewWorkspaceFinanceMock.mockResolvedValueOnce(false)
    expect(await buildWorkspaceFinanceReportDownload({ format: "pdf" })).toEqual({ error: "Forbidden", status: 403 })
    expect(context.from).not.toHaveBeenCalled()
  })

  it("exports scoped records with labels, corrections and verification; counts use the same predicates", async () => {
    for (const table of tables) {
      context.data[table].push(...rows(table, 501).map(row => ({ ...row, org_id: "foreign", user_id: "foreign" })))
    }
    context.data.organization_finance_record_evidence.push(...rows("organization_finance_record_evidence", 501).map(row => ({ ...row, record_id: "unselected" })))
    const result = await buildWorkspaceFinanceReportDownload({ format: "csv", generatedAt: new Date("2026-08-13T18:00:00.000Z") })
    expect(result).toMatchObject({ contentType: "text/csv; charset=utf-8", fileName: "coach-house-finance-2026-08-13.csv" })
    if ("error" in result) throw new Error(result.error)
    expect(result.body).toContain("record-0,2026-08-13T16:00:00.000Z,Stripe,Donation,Community program,in,50.00,5000,USD,reconciled,Corrected,receipt-0")
    expect(result.body).toContain("Fundraising page,View")
    expect(context.reads).toHaveLength(5)
    for (const read of context.reads) {
      expect(read.exact).toBe(true)
      expect(read.eq).toEqual([[read.table === "programs" ? "user_id" : "org_id", orgId]])
    }
    expect(context.reads.find(read => read.table === "organization_finance_record_evidence")?.included).toEqual([["record_id", ["record-0"]]])
    expect(canViewWorkspaceFinanceMock).toHaveBeenCalledWith(expect.objectContaining({ userId: "member" }))
  })

  describe.each(["csv", "pdf"] as const)("%s completeness", format => {
    it.each(tables)("exports every row at the 500-row bound for %s", async table => {
      fill(table, 500)
      const result = await buildWorkspaceFinanceReportDownload({ format })
      if ("error" in result) throw new Error(result.error)
      const expected = context.data.organization_finance_records.length + context.data.organization_finance_engagement_events.length
      if (typeof result.body === "string") expect(result.body.split("\r\n")).toHaveLength(expected + 1)
      else expect((await PDFDocument.load(result.body)).getSubject()).toBe(`${expected} Finance history records`)
    })
    it.each(tables)("refuses 501 rows in %s without returning any partial file", async table => {
      fill(table, 501)
      expect(await buildWorkspaceFinanceReportDownload({ format })).toEqual(limitError)
    })
  })

  it.each(tables)("fails closed when %s has no exact count", async table => {
    context.overrides[table] = { count: null }
    expect(await buildWorkspaceFinanceReportDownload({ format: "csv" })).toEqual(readError)
  })
  it.each(tables)("fails closed when %s returns fewer rows than its exact count", async table => {
    context.overrides[table] = { maxRows: 0 }
    expect(await buildWorkspaceFinanceReportDownload({ format: "pdf" })).toEqual(readError)
  })
  it.each(tables)("does not turn a %s read failure into an empty or partial report", async table => {
    context.overrides[table] = { error: { message: "Read denied" } }
    expect(await buildWorkspaceFinanceReportDownload({ format: "csv" })).toEqual(readError)
  })
  it.each(["unknown_event", "invalid_record"])("refuses %s instead of dropping it after counting", async kind => {
    if (kind === "unknown_event") context.data.organization_finance_engagement_events[0].event_type = "unsupported"
    else context.data.organization_finance_records[0].source_label = " "
    expect(await buildWorkspaceFinanceReportDownload({ format: "csv" })).toEqual(readError)
  })
  it("refuses to export a stored bigint that cannot be read in exact cents", async () => {
    context.data.organization_finance_records[0].amount_cents = Number.MAX_SAFE_INTEGER + 1
    expect(await buildWorkspaceFinanceReportDownload({ format: "csv" })).toEqual(readError)
  })
  it("exports genuinely empty sources with an exact zero count", async () => {
    for (const table of tables) context.data[table] = []
    const result = await buildWorkspaceFinanceReportDownload({ format: "csv" })
    if ("error" in result) throw new Error(result.error)
    expect((result.body as string).split("\r\n")).toHaveLength(1)
  })
  it("preserves bounded drawer reads without requesting counts or enforcing export completeness", async () => {
    fill("organization_finance_records", 501)
    fill("organization_finance_engagement_events", 501)
    const input = { orgId, supabase: context.supabase }
    expect(await loadOrganizationFinanceRecords(input)).toHaveLength(500)
    expect(await loadOrganizationFinanceEngagementEvents(input)).toHaveLength(500)
    expect(context.reads.every(read => !read.exact)).toBe(true)
  })
})
