import { starterCards } from "@/features/workspace-particles/dashboard-widgets"
import { describe, expect, it, vi } from "vitest"
import {
  applyParticleBatch,
  readParticleGraph,
  type ParticleGraph,
} from "@/features/workspace-particles"
import {
  ParticleMutationError,
  prepareAuthorizedParticleMutation,
} from "@/features/workspace-particles"
import {
  buildDefaultBoardState,
  normalizeWorkspaceBoardState,
} from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-layout"
import { commitWorkspaceBoardState } from "@/app/(dashboard)/my-organization/_lib/workspace-board-state-write"
import { applyParticleBoardMoves, readParticleBoardPlacements } from "@/app/(dashboard)/my-organization/_lib/workspace-particle-board-moves"
import type { ParticleBatch } from "@/features/workspace-particles/types"
import { reconcileWorkspaceBoardSaveResult } from "@/app/(dashboard)/my-organization/_lib/workspace-board-state-persistence"
import {
  batch,
  graph,
  ID,
  NOW,
  particle,
  WORKSPACE,
} from "./fixtures/particle-fixtures"

function note(id: number, title: string) {
  const item = particle(id)
  if (item.type !== "activity") throw new Error("Expected a widget record.")
  return { ...item, title, data: { ...item.data, widget: {
    kind: "notes" as const, source: { kind: "workspace" as const, content: "" },
  } } }
}

const create = batch(100, [
  { kind: "put_particle", particle: note(3, "Resource"), expectedRevision: null },
])

describe("Particle persistence through existing board writer", () => {
  it("preserves the older placement/image payload without converting or overwriting it", async () => {
    const legacy = {
      version: 1,
      items: [
        {
          id: "saved-placement",
          source: { kind: "image", id: "image-id" },
          x: 12,
          y: 24,
        },
      ],
      images: [{ id: "image-id", path: "private/fixture.png" }],
      connections: [],
    }
    const persisted = normalizeWorkspaceBoardState({
      ...buildDefaultBoardState(),
      particles: legacy,
    })
    expect(persisted.particles).toEqual(legacy)
    await commitWorkspaceBoardState({
      readSnapshot: async () => ({
        snapshot: { exists: true, revision: "1", state: persisted },
      }),
      buildState: () => ({
        ...buildDefaultBoardState(),
        particles: { items: [] },
      }),
      updateParticleGraph: () => graph(),
      writeSnapshot: async (_, next) => {
        expect(next.particles).toEqual(legacy)
        expect(next.particleGraph).toEqual(graph())
        return { status: "written" }
      },
    })
  })
  it.each([
    graph(),
    { schemaVersion: 99, privateFutureData: ["preserve"] },
    { invalid: true },
    null,
  ])(
    "preserves graph JSON during normalization and ordinary board writes: %j",
    async (stored) => {
      const persisted = normalizeWorkspaceBoardState({
        ...buildDefaultBoardState(),
        particleGraph: stored,
      })
      expect(persisted.particleGraph).toEqual(stored)
      const result = await commitWorkspaceBoardState({
        readSnapshot: async () => ({
          snapshot: { exists: true, revision: "1", state: persisted },
        }),
        buildState: () => ({
          ...buildDefaultBoardState(),
          particleGraph: graph([]),
        }),
        writeSnapshot: async (_, next) => {
          expect(next.particleGraph).toEqual(stored)
          return { status: "written" }
        },
      })
      expect(result).toMatchObject({ ok: true })
    }
  )
  it("does not permit whole-board graph injection into a board without one", async () => {
    await commitWorkspaceBoardState({
      readSnapshot: async () => ({
        snapshot: { exists: false, revision: null, state: null },
      }),
      buildState: () => ({
        ...buildDefaultBoardState(),
        particleGraph: graph(),
      }),
      writeSnapshot: async (_, next) => {
        expect(next).not.toHaveProperty("particleGraph")
        return { status: "written" }
      },
    })
  })
  it("reconciles the server-owned graph after an ordinary save", () => {
    const current = buildDefaultBoardState()
    const saved = { ...current, particleGraph: graph() }
    expect(
      reconcileWorkspaceBoardSaveResult({ current, persisted: saved })
        .particleGraph
    ).toEqual(saved.particleGraph)
  })
  it("requires edit permission and rejects an explicitly different organization", async () => {
    expect(
      await prepareAuthorizedParticleMutation({
        input: create,
        workspaceId: WORKSPACE,
        canEdit: false,
        now: NOW,
      })
    ).toMatchObject({ ok: false, code: "scope" })
    expect(
      await prepareAuthorizedParticleMutation({
        input: create,
        workspaceId: ID(888),
        canEdit: true,
        now: NOW,
      })
    ).toMatchObject({ ok: false, code: "scope" })
  })
  it("fails closed on future graph versions before any write", async () => {
    const prepared = await prepareAuthorizedParticleMutation({
      input: create,
      workspaceId: WORKSPACE,
      canEdit: true,
      now: NOW,
    })
    if (!prepared.ok) throw new Error(prepared.error)
    expect(() => prepared.value({ schemaVersion: 99 })).toThrow(
      ParticleMutationError
    )
  })
  it("retries against the newest graph and keeps unrelated board content", async () => {
    let storedGraph: ParticleGraph = graph([
      note(1, "Existing note"), note(2, "Second note"),
    ])
    let persisted = { ...buildDefaultBoardState(), particleGraph: storedGraph }
    const originalTracker = persisted.tracker
    const prepared = await prepareAuthorizedParticleMutation({
      input: create,
      workspaceId: WORKSPACE,
      canEdit: true,
      now: NOW,
    })
    if (!prepared.ok) throw new Error(prepared.error)
    let writes = 0
    const result = await commitWorkspaceBoardState({
      readSnapshot: async () => ({
        snapshot: { exists: true, revision: String(writes), state: persisted },
      }),
      buildState: (current) => current ?? buildDefaultBoardState(),
      updateParticleGraph: (stored) => prepared.value(stored).graph,
      writeSnapshot: async (_, next) => {
        if (writes++ === 0) {
          const concurrent = await applyParticleBatch(
            storedGraph,
            batch(101, [
              {
                kind: "put_particle",
                particle: note(2, "Concurrent edit"),
                expectedRevision: 0,
              },
            ]),
            NOW
          )
          if (!concurrent.ok) throw new Error(concurrent.error)
          storedGraph = concurrent.value.graph
          persisted = { ...persisted, particleGraph: storedGraph }
          return { status: "conflict" }
        }
        expect(next.tracker).toBe(originalTracker)
        const graphResult = readParticleGraph(next.particleGraph, WORKSPACE)
        if (!graphResult.ok) throw new Error(graphResult.error)
        expect(graphResult.value.particles.map((item) => item.title)).toEqual([
          "Existing note",
          "Concurrent edit",
          "Resource",
        ])
        return { status: "written" }
      },
    })
    expect(result).toMatchObject({ ok: true })
    expect(writes).toBe(2)
  })
})

it("saves an ungrouped Team resize and Files move together and rejects changed membership", async () => {
  const team = starterCards.find(card => card.id === "dashboard-team")!
  const files = starterCards.find(card => card.id === "dashboard-files")!
  const teamPosition = { x: team.x, y: team.y }
  const filesPosition = { x: team.x, y: team.y + 196 }
  const target = { x: filesPosition.x, y: filesPosition.y + 196 }
  const state = normalizeWorkspaceBoardState({ ...buildDefaultBoardState(), dashboardLayout: {
    memberships: [team, files].map(card => ({ id: card.id, group: null, at: 1 })),
    positions: [{ id: files.id, ...filesPosition, at: 1 }],
    presetLayoutVersion: 1,
  } })
  const request: ParticleBatch = {
    ...batch(131, []), requireExactRevision: true, boardMoves: [
      { id: team.id, groupId: null, from: teamPosition, to: teamPosition, widgetSize: { from: "original", to: "large" } },
      { id: files.id, groupId: null, from: filesPosition, to: target },
    ],
  }
  const compiler = await prepareAuthorizedParticleMutation({
    input: request, workspaceId: WORKSPACE, canEdit: true, now: NOW, allowBoardMoves: true,
  })
  if (!compiler.ok || !compiler.boardMoves) throw new Error("Missing open canvas moves.")
  const saved = applyParticleBoardMoves(state, compiler.boardMoves, 2, [ID(1)])
  expect(readParticleBoardPlacements(saved, compiler.boardMoves)).toEqual([
    { id: team.id, position: teamPosition, at: 0, widgetSize: { value: "large", at: 2 } },
    { id: files.id, position: target, at: 2 },
  ])
  expect(() => applyParticleBoardMoves(saved, compiler.boardMoves!, 3)).toThrow(ParticleMutationError)
  // Without the explicit ungroup, a starter belongs to Home. Without a membership a native particle is ungrouped.
  expect(() => applyParticleBoardMoves({ ...state, dashboardLayout: {
    ...state.dashboardLayout!, memberships: state.dashboardLayout!.memberships.filter(item => item.id !== files.id),
  } }, compiler.boardMoves!, 2)).toThrow(ParticleMutationError)
  expect(() => applyParticleBoardMoves({ ...state, dashboardLayout: {
    ...state.dashboardLayout!, memberships: [...state.dashboardLayout!.memberships, {
      id: ID(1), group: { id: "plans", title: "Plans" }, at: 2,
    }],
  } }, compiler.boardMoves!, 2, [ID(1)])).toThrow(ParticleMutationError)
})

it("compiles mixed group layout and the native graph in one guarded CAS", async () => {
  const initial = graph([particle(1)])
  const defaults = buildDefaultBoardState()
  const organization = defaults.nodes.find(node => node.id === "organization-overview")!
  const group = { id: "mixed-fixture", title: "Mixed" }
  const position = { x: -2600, y: 0 }
  const activity = starterCards.find(card => card.id === "dashboard-activity")!
  const activityPosition = { x: activity.x, y: activity.y }
  const resize = { id: "dashboard-activity", groupId: group.id, from: activityPosition, to: activityPosition,
    widgetSize: { from: "original", to: "medium" } } as const
  const nativeReturn = { sourceId: resize.id, groupId: group.id, anchor: activityPosition,
    from: initial.particles[0].position, to: { x: 120, y: 160 } }
  const toolReturn = { sourceId: resize.id, groupId: group.id, anchor: activityPosition,
    from: { x: organization.x, y: organization.y }, to: { x: 24, y: 56 } }
  const request: ParticleBatch = {
    ...batch(130, [{ kind: "move_particles", mode: "manual",
      positions: [{ id: ID(1), expectedRevision: 0, position: nativeReturn.to, resizeReturn: nativeReturn }],
    }]),
    requireExactRevision: true,
    boardMoves: [
      { id: "dashboard-team", groupId: group.id, from: position, to: { x: -2500.5, y: 120.25 } },
      { id: organization.id, groupId: group.id, from: toolReturn.from, to: toolReturn.to, resizeReturn: toolReturn },
      resize,
    ],
  }
  let state = normalizeWorkspaceBoardState({
    ...defaults, particleGraph: initial,
    nodes: defaults.nodes.map(node => node.id === organization.id ? { ...node, positionMode: "manual" } : node),
    dashboardLayout: {
      memberships: ["dashboard-team", organization.id, ID(1), resize.id].map(id => ({ id, group, at: 1 })),
      positions: [{ id: "dashboard-team", ...position, at: 5_000 }],
      widgetSizes: [{ id: resize.id, size: "original", at: 7_000 }],
    },
  })
  const compiler = await prepareAuthorizedParticleMutation({
    input: request, workspaceId: WORKSPACE, canEdit: true, now: NOW, allowBoardMoves: true,
  })
  if (!compiler.ok || !compiler.boardMoves) throw new Error("Missing Board compiler.")
  const writes = vi.fn(async (_, updated: typeof state) => {
    state = updated
    return { status: "written" as const }
  })
  const save = () => commitWorkspaceBoardState({
    buildState: persisted => persisted ?? defaults,
    readSnapshot: async () => ({ snapshot: { exists: true, revision: "1", state } }),
    updateParticleGraph: (stored, editBoardLayout) => {
      const commit = compiler.value(stored)
      if (!commit.replayed) editBoardLayout(board => applyParticleBoardMoves(board, compiler.boardMoves!, 4_000, [ID(1)]))
      return commit.graph
    },
    writeSnapshot: writes,
  })

  expect(await applyParticleBatch(initial, { ...request, operations: [] }, NOW)).toMatchObject({ ok: false, code: "unsupported" })
  const stale = { ...state, dashboardLayout: { ...state.dashboardLayout!,
    positions: [{ id: "dashboard-team" as const, x: 900, y: 800, at: 6_000 }],
    widgetSizes: [{ id: resize.id, size: "large" as const, at: 8_000 }],
  } }
  expect(() => applyParticleBoardMoves(stale, request.boardMoves!, 4_000)).toThrow(ParticleMutationError)
  expect(() => applyParticleBoardMoves(stale, [resize], 4_000)).toThrow(ParticleMutationError)
  expect(() => applyParticleBoardMoves(state, [{ ...resize, id: "dashboard-files" }], 4_000)).toThrow(ParticleMutationError)
  const organizationResize = { ...request.boardMoves![1], widgetSize: { from: "large", to: "extra_large" } } as const
  const resizedOrganization = applyParticleBoardMoves(state, [organizationResize], 4_000)
  expect(readParticleBoardPlacements(resizedOrganization, [organizationResize])).toEqual([
    { id: organization.id, position: organizationResize.to, toolSize: "lg", resizeReturn: toolReturn },
  ])
  expect(() => applyParticleBoardMoves(resizedOrganization, [organizationResize], 4_001)).toThrow(ParticleMutationError)
  const withoutSize = { ...state, dashboardLayout: { ...state.dashboardLayout!, widgetSizes: undefined } }
  const resized = applyParticleBoardMoves(withoutSize, [resize], 4_000)
  expect(resized.dashboardLayout?.positions).toBe(withoutSize.dashboardLayout.positions)
  expect(resized.dashboardLayout?.widgetSizes).toEqual([{ id: resize.id, size: "medium", at: 4_000 }])
  expect(() => applyParticleBoardMoves(state, request.boardMoves!, 4_000, [ID(2)])).toThrow(ParticleMutationError)
  expect(await save()).toMatchObject({ ok: true, boardState: { particleGraph: {
    revision: 1, particles: [expect.objectContaining({ position: nativeReturn.to, resizeReturn: nativeReturn })],
    receipts: [expect.objectContaining({ id: request.id })],
  } } })
  expect(writes).toHaveBeenCalledOnce()
  const loaded = normalizeWorkspaceBoardState(JSON.parse(JSON.stringify(state)))
  expect(readParticleGraph(loaded.particleGraph, WORKSPACE)).toMatchObject({ ok: true, value: {
    particles: [expect.objectContaining({ resizeReturn: nativeReturn })],
  } })
  expect(readParticleBoardPlacements(loaded, request.boardMoves!)).toEqual([
    { id: "dashboard-team", position: { x: -2500.5, y: 120.25 }, at: 5_001 },
    { id: organization.id, position: toolReturn.to, resizeReturn: toolReturn },
    { id: resize.id, position: activityPosition, at: 0, widgetSize: { value: "medium", at: 7_001 } },
  ])
  expect(state.dashboardLayout?.positions.some(entry => entry.id === resize.id)).toBe(false)
  const undone = applyParticleBoardMoves(state, [{ ...resize, widgetSize: { from: "medium", to: "original" } }], 4_000)
  expect(undone.dashboardLayout?.widgetSizes).toEqual([{ id: resize.id, size: "original", at: 7_002 }])
  expect(state.nodes.find(node => node.id === organization.id)?.positionMode).toBe("manual")
  expect(state.dashboardLayout?.memberships).toEqual(stale.dashboardLayout.memberships)

  // A replay confirms the original receipt against current storage without
  // restoring a position changed by a different Board writer in the meantime.
  state = { ...state, dashboardLayout: stale.dashboardLayout }
  expect(await save()).toMatchObject({ ok: true, boardState: { particleGraph: { revision: 1 } } })
  expect(state.dashboardLayout?.positions).toEqual(stale.dashboardLayout.positions)
  expect(state.dashboardLayout?.widgetSizes).toEqual(stale.dashboardLayout.widgetSizes)
})
