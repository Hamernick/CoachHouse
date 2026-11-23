import { beforeEach, expect, it, vi } from "vitest"
import { graph, particle, ID, WORKSPACE, NOW } from "./fixtures/particle-fixtures"
import { selectWorkspaceState } from "@/features/workspace-management"
import { moveWorkObjective } from "@/app/(dashboard)/my-organization/_lib/move-work-objective"

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), read: vi.fn(), projection: vi.fn(), edit: vi.fn() }))
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("@/app/(dashboard)/my-organization/_lib/workspace-actions-support", () => ({
  resolveActor: async () => ({ user: { id: ID(10) }, activeOrg: { orgId: WORKSPACE, role: "owner" }, supabase: {} }),
  canEditWorkspaceLayout: mocks.edit,
}))
vi.mock("@/lib/organization/particle-board-read", () => ({ readWorkspaceBoardForProjection: mocks.projection }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({
  rpc: mocks.rpc, from: () => ({ select: () => ({ eq: () => ({ single: mocks.read }) }) }),
}) }))
vi.mock("@/features/workspace-particles/server", () => ({
  assertParticleAudienceMutation: vi.fn(), assertParticleSourceReferenceAccess: vi.fn(),
}))
const request = { org: WORKSPACE, from: null, to: ID(30), revision: 0, id: ID(1) }
beforeEach(() => {
  vi.resetAllMocks()
  const objective = particle(1, "objective")
  if (objective.type !== "objective") throw new Error()
  objective.data.planning = { proposals: [], plans: [{ id: ID(15), title: "First plan", revision: 0, particleIds: [ID(2)] }] }
  const state = { particleGraph: graph([objective, particle(2)]), workspaceCatalog: { version: 1, defaultName: "Main",
    entries: [{ id: request.to, name: "Second", createdAt: NOW, updatedAt: NOW, state: {} }] } }
  mocks.read.mockResolvedValue({ data: { state, updated_at: NOW } })
  mocks.projection.mockResolvedValue({ data: { state } })
  mocks.edit.mockResolvedValue(true)
  mocks.rpc.mockReturnValue({ setHeader: async () => ({ data: true }) })
})
it("commits the same objective ID into the destination and leaves its child in the source in one write", async () => {
  expect(await moveWorkObjective(request)).toEqual({ ok: true })
  expect(mocks.rpc).toHaveBeenCalledTimes(1)
  const state = mocks.rpc.mock.calls[0][1].p_state
  expect(state.particleGraph.particles.map((item: { id: string }) => item.id)).toEqual([ID(2)])
  expect(selectWorkspaceState(state, request.to)).toMatchObject({ particleGraph: { particles: [{ id: ID(1), type: "objective" }] } })
  expect(state.workspaceCatalog.entries[0].state.particleGraph.particles[0].data.planning).toBeUndefined()
})
it("rejects lost edit access and stale source revisions before any write", async () => {
  mocks.edit.mockResolvedValueOnce(false)
  expect(await moveWorkObjective(request)).toHaveProperty("error")
  expect(await moveWorkObjective({ ...request, revision: 42 })).toHaveProperty("error")
  expect(mocks.rpc).not.toHaveBeenCalled()
})
it("reports a concurrent board write without attempting a second mutation", async () => {
  mocks.rpc.mockReturnValue({ setHeader: async () => ({ data: false }) })
  expect(await moveWorkObjective(request)).toHaveProperty("error")
  expect(mocks.rpc).toHaveBeenCalledTimes(1)
})
