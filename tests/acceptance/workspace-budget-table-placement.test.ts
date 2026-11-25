import { beforeEach, describe, expect, it, vi } from "vitest"
import { applyParticleBatch, emptyParticleGraph } from "@/features/workspace-particles"
import type { DataViewCommand } from "@/features/workspace-data-views"
import type { ManagedBudgetTablePlacementInput } from "@/features/workspace-ai/lib/managed-budget-table-placement"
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
  managedBudgetTablePlacementInputSchema: (await import("@/features/workspace-ai/lib/managed-budget-table-placement")).managedBudgetTablePlacementInputSchema,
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
  let source: Extract<DataViewCommand, { action: "create_view" }> | undefined
  boundary.dataView.mockImplementation(async (command: DataViewCommand) => {
    if (command.action === "create_view") {
      if (source && JSON.stringify(command) !== JSON.stringify(source)) return { ok: false, code: "conflict", error: "Request changed." }
      source = command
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
    expect(boundary.readRun).toHaveBeenCalledWith(runId, { mode: "new_objective", revision: 0, organizationId, canvasId: null }, { requireManagedChat: true })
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

  it("does not read or save a draft for another organization or a read-only member", async () => {
    expect(await placeManagedBudgetTable({ ...request, organizationId: tableId })).toMatchObject({ ok: false, code: "scope" })
    boundary.actor.mockResolvedValue({ activeOrg: { orgId: organizationId, role: "member" }, user: { id: userId } })
    expect(await placeManagedBudgetTable(request)).toMatchObject({ ok: false, code: "scope" })
    expect(boundary.readRun).not.toHaveBeenCalled()
    expect(boundary.dataView).not.toHaveBeenCalled()
  })
})
