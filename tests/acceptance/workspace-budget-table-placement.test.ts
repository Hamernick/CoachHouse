import { beforeEach, describe, expect, it, vi } from "vitest"
import { applyParticleBatch, emptyParticleGraph } from "@/features/workspace-particles"
import type { DataViewCommand } from "@/features/workspace-data-views"
import { worksheetFromMarkdownBlock } from "@/features/workspace-ai/lib/managed-chat-worksheet"
import { editBlankBudgetSlot } from "@/features/workspace-ai/lib/managed-budget-draft-grid"
import { managedBudgetTablePlacementInputSchema, type ManagedBudgetTablePlacementInput } from "@/features/workspace-ai/lib/managed-budget-table-placement"
import { placeManagedBudgetTable } from "../../src/app/(dashboard)/my-organization/_lib/workspace-budget-table-actions"

const boundary = vi.hoisted(() => ({
  actor: vi.fn(), board: vi.fn(), section: vi.fn(), readRun: vi.fn(), dataView: vi.fn(), write: vi.fn(), enabled: vi.fn(),
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth/request-context", () => ({ resolveAuthenticatedAppContext: boundary.actor }))
vi.mock("@/lib/organization/particle-board-read", () => ({ readWorkspaceBoardForProjection: boundary.board }))
vi.mock("@/lib/organization/workspace-canvas-access", () => ({ assertWorkspaceCanvasAccess: boundary.section }))
vi.mock("@/features/workspace-ai/server/research-run", () => ({ readResearchRun: boundary.readRun }))
vi.mock("@/features/workspace-ai/server/research-output-config", () => ({ researchDataViewOutputsEnabled: boundary.enabled }))
vi.mock("@/features/workspace-ai/server", async () => ({
  ...await import("@/features/workspace-ai/lib/managed-budget-table-placement"),
  readAuthorizedManagedBudgetTable: (await import("@/features/workspace-ai/server/managed-budget-table-placement")).readAuthorizedManagedBudgetTable,
}))
vi.mock("@/features/workspace-data-views/server", () => ({ runDataViewCommand: boundary.dataView }))
vi.mock("@/features/workspace-particles/server", () => ({ projectParticleGraphAudience: async (graph: unknown) => graph }))
vi.mock("@/app/(dashboard)/my-organization/_lib/workspace-particle-write", () => ({ writeWorkspaceParticleBatch: boundary.write }))

const organizationId = "10000000-0000-4000-8000-000000000001"
const userId = "10000000-0000-4000-8000-000000000002"
const runId = "10000000-0000-4000-8000-000000000003"
const tableId = "10000000-0000-4000-8000-000000000004"
const now = "2026-11-25T12:00:00.000Z"
const original = { kind: "budget_table" as const, title: "Workshop budget", rows: [{ category: "Space", amount: "500.00" }] }
const edited = { ...original, rows: [{ category: "Space", amount: "520.17" }] }
const request: ManagedBudgetTablePlacementInput = { organizationId, canvasId: null, runId, draft: edited, position: { x: 326.5, y: 90 }, positionMode: "manual", audienceConfirmed: true }
const result = { responseKind: "answer", summary: JSON.stringify(original), sources: [], dependencies: { records: [] } }
let graph = emptyParticleGraph(organizationId)

beforeEach(() => {
  vi.resetAllMocks()
  graph = emptyParticleGraph(organizationId)
  boundary.actor.mockResolvedValue({ activeOrg: { orgId: organizationId, role: "owner" }, user: { id: userId }, supabase: {} })
  boundary.board.mockImplementation(async () => ({ data: { state: { particleGraph: graph } }, error: null }))
  boundary.enabled.mockReturnValue(true)
  boundary.readRun.mockResolvedValue({ status: "succeeded", result })
  boundary.write.mockImplementation(async (batch: unknown) => {
    const commit = await applyParticleBatch(graph, batch, now)
    if (commit.ok) graph = commit.value.graph
    return commit
  })
  const savedViews = new Map<string, Extract<DataViewCommand, { action: "create_view" }>>()
  boundary.dataView.mockImplementation(async (command: DataViewCommand) => {
    if (!("viewId" in command)) return { ok: false, code: "denied" }
    const source = savedViews.get(command.viewId)
    if (command.action === "create_view") {
      if (source && JSON.stringify(command) !== JSON.stringify(source)) return { ok: false, code: "conflict", error: "Request changed." }
      savedViews.set(command.viewId, command)
      return { ok: true, data: { viewId: command.viewId, revision: 1 } }
    }
    if (command.action === "read" && source?.viewId === command.viewId) {
      return { ok: true, data: { view: { id: source.viewId, source: "table", tableId } } }
    }
    return { ok: false, code: "denied", error: "Dataset unavailable." }
  })
})

describe("placing a generated chat budget", () => {
  it("saves the edited rows through the native writer and places its saved view at manual coordinates", async () => {
    const placed = await placeManagedBudgetTable(request)
    if (!placed.ok) throw new Error(placed.error)
    const [particle] = placed.value.graph.particles
    expect(particle).toMatchObject({ id: placed.value.particleId, title: "Workshop budget", position: request.position, positionMode: "manual",
      data: { widget: { kind: "data_view", viewId: expect.any(String) } } })
    if (particle.type !== "activity" || particle.data.widget?.kind !== "data_view") throw new Error("Expected native table particle")
    expect(boundary.dataView).toHaveBeenCalledWith(expect.objectContaining({
      action: "create_view", organizationId, name: original.title, viewId: particle.data.widget.viewId,
      source: expect.objectContaining({ kind: "new_table", audienceConfirmed: true, rows: [{ category: "Space", amount: 520.17 }] }),
    }))
    expect(boundary.readRun).toHaveBeenCalledWith(runId, { mode: "new_objective", revision: 0, organizationId, canvasId: null }, { requireManagedChat: true, standaloneTablePlacement: true })
  })

  it("places edited titles and typed extra cells, and replays the same expanded table", async () => {
    const draft = {
      ...edited,
      columns: [
        { key: "category", type: "text", label: "Expense" },
        { key: "amount", type: "number", label: "Cost" },
        { key: "column_1", type: "number", label: "Quantity" },
        { key: "column_2", type: "text", label: "Vendor" },
      ],
      rows: [
        { category: "Space", amount: "520.17", column_1: "3", column_2: "Venue Co" },
        { category: "Printing", amount: "11.50" },
        {},
      ],
    }
    const expanded = { ...request, draft }
    expect(await placeManagedBudgetTable(expanded)).toMatchObject({ ok: true })
    const { source } = boundary.dataView.mock.calls[0][0]
    expect(source.columns.map(({ key, type, label }: { key: string; type: string; label: string }) => ({ key, type, label }))).toEqual(draft.columns)
    expect(source.rows).toEqual([
      { category: "Space", amount: 520.17, column_1: 3, column_2: "Venue Co" },
      { category: "Printing", amount: 11.5, column_1: null, column_2: "" },
      { category: "", amount: null, column_1: null, column_2: "" },
    ])
    expect(await placeManagedBudgetTable(expanded)).toMatchObject({ ok: true, value: { replayed: true } })
    expect(await placeManagedBudgetTable({ ...request, draft: { ...draft, columns: draft.columns.slice(0, 3) } }))
      .toMatchObject({ ok: false, code: "invalid" })
    expect(await placeManagedBudgetTable({ ...request, draft: { ...draft, rows: [{ column_1: "eleven" }] } }))
      .toMatchObject({ ok: false, code: "invalid" })
    expect(boundary.write).toHaveBeenCalledOnce()
  })

  it("materializes distant grid slots in order and preserves identifiers and inferred numbers on placement", async () => {
    const named = editBlankBudgetSlot(edited, 3, { label: "Grant code" })!
    expect(named.rows).toEqual(edited.rows)
    const withCode = editBlankBudgetSlot(named, 4, { rowIndex: 4, value: "0012" })!
    const withNumber = editBlankBudgetSlot(withCode, 5, { rowIndex: 2, value: "27.50" })!
    const recovered = managedBudgetTablePlacementInputSchema.parse({ ...request, draft: JSON.parse(JSON.stringify(withNumber)) })
    expect(await placeManagedBudgetTable(recovered)).toMatchObject({ ok: true })
    const { source } = boundary.dataView.mock.calls[0][0]
    expect(source.columns.slice(2)).toEqual([
      { key: "column_1", label: "Column C", type: "text", writable: true, options: [] },
      { key: "column_2", label: "Grant code", type: "text", writable: true, options: [] },
      { key: "column_3", label: "Column E", type: "text", writable: true, options: [] },
      { key: "column_4", label: "Column F", type: "number", writable: true, options: [] },
    ])
    expect(source.rows).toHaveLength(5)
    expect(source.rows[0]).toMatchObject({ category: "Space", amount: 520.17 })
    expect(source.rows[1]).toMatchObject({ category: "", amount: null, column_3: "", column_4: null })
    expect(source.rows[2]).toMatchObject({ column_4: 27.5 })
    expect(source.rows[4]).toMatchObject({ column_3: "0012" })
    expect(editBlankBudgetSlot(edited, 2, { rowIndex: 10, value: "" })).toBe(edited)
    expect(editBlankBudgetSlot(edited, 2, { rowIndex: 500, value: "x" })).toBeNull()
    expect(editBlankBudgetSlot(edited, 12, { label: "Outside" })).toBeNull()
    expect(editBlankBudgetSlot(edited, 1, { rowIndex: 3, value: "book" })).toBeNull()
  })

  it("rejects an oversized editable draft before transport and accepts the shortened draft", async () => {
    const oversized = { ...request, draft: { ...edited, rows: Array.from({ length: 100 }, () => ({
      category: "裏".repeat(4000), amount: "5",
    })) } }
    expect(managedBudgetTablePlacementInputSchema.safeParse(oversized).success).toBe(false)
    expect(await placeManagedBudgetTable(oversized)).toMatchObject({ ok: false, code: "invalid", draftEditable: true, error: expect.stringContaining("1 MB") })
    expect(boundary.actor).not.toHaveBeenCalled()
    expect(boundary.dataView).not.toHaveBeenCalled()
    expect(await placeManagedBudgetTable(request)).toMatchObject({ ok: true })
  })

  it("unlocks edits only when validation rejected the table before its native create receipt", async () => {
    boundary.dataView.mockResolvedValueOnce({ ok: false, code: "invalid", error: "Invalid cell." })
    expect(await placeManagedBudgetTable(request)).toMatchObject({ ok: false, code: "invalid", draftEditable: true })
    boundary.write.mockResolvedValueOnce({ ok: false, code: "invalid", error: "Bad position." })
    const partial = await placeManagedBudgetTable(request)
    expect(partial).toMatchObject({ ok: false, code: "invalid" })
    expect(partial).not.toHaveProperty("draftEditable")
    expect(await placeManagedBudgetTable(request)).toMatchObject({ ok: true })
  })

  it("recovers a lost board acknowledgement without rewriting the rows or moving the saved particle", async () => {
    const write = boundary.write.getMockImplementation()!
    boundary.write.mockImplementationOnce(async (batch: unknown) => {
      await write(batch)
      throw new Error("Reply was lost")
    })
    expect(await placeManagedBudgetTable(request)).toMatchObject({ ok: false, code: "unavailable" })
    const first = graph.particles[0]
    expect(await placeManagedBudgetTable({ ...request, draft: original })).toMatchObject({ ok: false, code: "conflict" })
    expect(await placeManagedBudgetTable({ ...request, position: { x: 0, y: 0 }, positionMode: "managed" }))
      .toMatchObject({ ok: true, value: { particleId: first.id, replayed: true, inverse: [], graph: { particles: [first] } } })
    expect(boundary.dataView.mock.calls.map(([command]) => command.action)).toEqual(["create_view", "create_view", "create_view", "read"])
    expect(boundary.write).toHaveBeenCalledOnce()
  })

  it("rejects changed edits after the source was saved but permits the original placement to recover", async () => {
    boundary.write.mockResolvedValueOnce({ ok: false, code: "unavailable", error: "Retry." })
    expect(await placeManagedBudgetTable(request)).toMatchObject({ ok: false, code: "unavailable" })
    expect(await placeManagedBudgetTable({ ...request, draft: original })).toMatchObject({ ok: false, code: "conflict" })
    expect(graph.particles).toHaveLength(0)
    expect(await placeManagedBudgetTable(request)).toMatchObject({ ok: true, value: { graph: { particles: [expect.any(Object)] } } })
    expect(boundary.dataView.mock.calls[2][0]).toEqual(boundary.dataView.mock.calls[0][0])
    expect(boundary.write).toHaveBeenCalledTimes(2)
  })

  it("checks an imported table in the destination canvas before writing a placement", async () => {
    boundary.dataView.mockResolvedValue({ ok: false, code: "denied", error: "Access changed." })
    const placed = await placeManagedBudgetTable({ ...request, draft: { kind: "imported_sheet" } })
    expect(boundary.dataView).toHaveBeenCalledWith({ action: "read", organizationId, viewId: runId, canvasId: "default", budgetGrid: true })
    expect(placed).toMatchObject({ ok: false, code: "scope" })
    expect(boundary.write).not.toHaveBeenCalled()
  })

  it("checks the current chat authority even when a table already exists", async () => {
    expect(await placeManagedBudgetTable(request)).toMatchObject({ ok: true })
    boundary.readRun.mockRejectedValue(new Error("Chat was revoked"))
    expect(await placeManagedBudgetTable(request)).toMatchObject({ ok: false })
    expect(boundary.dataView).toHaveBeenCalledOnce()
    expect(boundary.write).toHaveBeenCalledOnce()
  })

  it("denies copying source-bound results and requires deliberate audience confirmation", async () => {
    expect(await placeManagedBudgetTable({ ...request, audienceConfirmed: false })).toMatchObject({ ok: false, code: "invalid" })
    boundary.readRun.mockResolvedValueOnce({ status: "succeeded", result: { ...result, sources: [{ kind: "workspace" }] } })
    expect(await placeManagedBudgetTable(request)).toMatchObject({ ok: false })
    boundary.readRun.mockResolvedValueOnce({ status: "succeeded", result: { ...result, dependencies: { records: [{ id: "private" }] } } })
    expect(await placeManagedBudgetTable(request)).toMatchObject({ ok: false })
    expect(boundary.dataView).not.toHaveBeenCalled()
  })

  it("saves two tables in one answer with independent placements", async () => {
    const first = "| Team | Seats |\n| --- | --- |\n| Pantry | 4 |"
    const second = "| Team | Hours |\n| --- | --- |\n| Pantry | 12 |"
    const summary = "### Capacity\n" + first + "\n\n### Volunteer hours\n" + second
    boundary.readRun.mockResolvedValue({ status: "succeeded", result: { ...result, summary } })
    const ids = new Set<string>()
    for (const text of [first, second]) {
      const start = summary.indexOf(text), end = start + text.length
      const parsed = worksheetFromMarkdownBlock(runId, summary, start, end)!
      expect(parsed.title).toBe(text === first ? "Capacity" : "Volunteer hours")
      const draft = { kind: "worksheet", block: { start, end }, title: parsed.title, sourceRunIds: [runId],
        columns: [{ key: "column_1", label: "Team", type: "text" }], rows: [{ column_1: "Pantry" }] }
      const placed = await placeManagedBudgetTable({ ...request, draft })
      expect(placed.ok).toBe(true)
      if (placed.ok) ids.add(placed.value.particleId)
    }
    expect(ids.size).toBe(2)
  })

  it("checks every worksheet revision before copying any cells to the workspace", async () => {
    const later = "10000000-0000-4000-8000-000000000015"
    const draft = { kind: "worksheet", title: "Roster", sourceRunIds: [runId, later],
      columns: [{ key: "column_1", type: "text", label: "Name" }], rows: [{ column_1: "Volunteer" }] }
    const answer = { ...result, summary: "| Name | City |\n| --- | --- |\n| Volunteer | Chicago |" }
    boundary.readRun.mockResolvedValueOnce({ status: "succeeded", result: answer })
      .mockResolvedValueOnce({ status: "succeeded", result: { ...answer, dependencies: { records: [], personalMemory: {} } } })
    expect(await placeManagedBudgetTable({ ...request, draft })).toMatchObject({ ok: false })
    expect(boundary.readRun.mock.calls.map(call => call[0])).toEqual([runId, later])
    expect(boundary.dataView).not.toHaveBeenCalled()
    expect(boundary.write).not.toHaveBeenCalled()
  })

  it("does not read or save a draft for another organization or a read-only member", async () => {
    expect(await placeManagedBudgetTable({ ...request, organizationId: tableId })).toMatchObject({ ok: false, code: "scope" })
    boundary.actor.mockResolvedValue({ activeOrg: { orgId: organizationId, role: "member" }, user: { id: userId } })
    expect(await placeManagedBudgetTable(request)).toMatchObject({ ok: false, code: "scope" })
    expect(boundary.readRun).not.toHaveBeenCalled()
    expect(boundary.dataView).not.toHaveBeenCalled()
  })
})
