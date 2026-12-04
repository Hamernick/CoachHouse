import { applyConfirmedGroupPlacements } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-confirmed-group-placements"
import { buildDefaultBoardState } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-layout"
import { dashboardLayoutSchema, type DashboardLayout } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-dashboard-layout"
import * as React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { ReactFlowInstance } from "@xyflow/react"
import type { ParticleBatch } from "@/features/workspace-particles/types"
import { emptyParticleGraph } from "@/features/workspace-particles/lib/graph-validation"
import { createWorkspaceGroupArrangementBridge, useWorkspaceGroupArrangement } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/use-workspace-group-arrangement"
import { useWorkspaceMagneticDrag } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/use-workspace-magnetic-drag"
import { DashboardContext } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-dashboard-context"
import { canvasPresetDimensions } from "@/lib/workspace-canvas/particle-presets"
import { canvasMoveSlot, resolveCanvasMoveArrangement } from "@/lib/workspace-canvas/canvas-move-arrangement"
import { resolveCanvasResizeArrangement } from "@/lib/workspace-canvas/canvas-resize-arrangement"
import { resizeGroupFrame, workspaceGroupFrameBounds } from "@/lib/workspace-canvas/group-frame"
import { describe, expect, it, vi } from "vitest"
import { groupArrangementSlot, resolveGroupArrangement, type GroupArrangementMember } from "@/lib/workspace-canvas/group-arrangement"
import { groupInsertion } from "@/lib/workspace-canvas/group-insertion"
import { magneticNodeRect, resolveMagneticDrag, snapCanvasDrag } from "@/lib/workspace-canvas/magnetic-drag"
import { magneticPlacement } from "@/lib/workspace-canvas/magnetic-placement"
import { Position, type InternalNode, type Node } from "@xyflow/react"
import { createParticleGeometrySelector } from "@/features/workspace-particles/lib/particle-geometry-observer"

vi.mock("react", async original => {
  const react = await original<typeof import("react")>()
  return { ...react, useLayoutEffect: vi.fn(react.useLayoutEffect) }
})

function measured(id: string): InternalNode {
  const node: Node = { id, data: {}, position: { x: 0, y: 0 } }
  return {
    ...node,
    measured: { width: 280, height: 200 },
    internals: {
      positionAbsolute: { x: 0, y: 0 },
      z: 0,
      userNode: node,
      handleBounds: {
        target: null,
        source: [
          {
            id: "out",
            position: Position.Right,
            x: 280,
            y: 100,
            width: 12,
            height: 12,
            nodeId: id,
            type: "source",
          },
        ],
      },
    },
  }
}

describe("Particle geometry notifications", () => {
  it("ignores selection, card content and viewport updates across 250 cards", () => {
    const nodeLookup = new Map(
      Array.from({ length: 250 }, (_, i) => [String(i), measured(String(i))])
    )
    const select = createParticleGeometrySelector()
    const revision = select({ nodeLookup })
    for (let i = 0; i < 100; i++) {
      const node = nodeLookup.get("0")!
      nodeLookup.set("0", {
        ...node,
        selected: i % 2 === 0,
        data: { title: String(i) },
      })
      expect(select({ nodeLookup })).toBe(revision)
    }
  })

  it("reports drag start and finish without notifying for intermediate positions", () => {
    const node = measured("a"),
      nodeLookup = new Map([[node.id, node]])
    const select = createParticleGeometrySelector()
    const idle = select({ nodeLookup })
    node.dragging = true
    const dragging = select({ nodeLookup })
    expect(dragging).not.toBe(idle)
    for (let x = 1; x <= 120; x++) {
      node.internals.positionAbsolute.x = x
      expect(select({ nodeLookup })).toBe(dragging)
    }
    node.dragging = false
    const settled = select({ nodeLookup })
    expect(settled).not.toBe(dragging)
    expect(settled).not.toBe(idle)
    expect(select({ nodeLookup })).toBe(settled)
  })

  it("waits until every selected card finishes dragging", () => {
    const a = measured("a"),
      b = measured("b")
    const nodeLookup = new Map([
      [a.id, a],
      [b.id, b],
    ])
    const select = createParticleGeometrySelector()
    select({ nodeLookup })
    a.dragging = b.dragging = true
    const dragging = select({ nodeLookup })
    a.dragging = false
    expect(select({ nodeLookup })).toBe(dragging)
    b.dragging = false
    expect(select({ nodeLookup })).not.toBe(dragging)
  })

  it.each(["move", "resize", "handle", "hide", "unmeasure"])(
    "detects %s even when React Flow mutates the same lookup",
    (change) => {
      const node = measured("a"),
        nodeLookup = new Map([[node.id, node]])
      const select = createParticleGeometrySelector()
      const before = select({ nodeLookup })
      if (change === "move") node.internals.positionAbsolute.y = 40
      if (change === "resize") node.measured.height = 400
      if (change === "handle") node.internals.handleBounds!.source![0].y = 120
      if (change === "hide") node.hidden = true
      if (change === "unmeasure") node.internals.handleBounds = undefined
      expect(select({ nodeLookup })).not.toBe(before)
    }
  )

  it("handles replacements, removal, empty graphs and independent canvases", () => {
    const nodeLookup = new Map([["a", measured("a")]])
    const select = createParticleGeometrySelector(),
      other = createParticleGeometrySelector()
    const before = select({ nodeLookup })
    const otherBefore = other({ nodeLookup })
    nodeLookup.delete("a")
    nodeLookup.set("b", measured("b"))
    expect(select({ nodeLookup })).not.toBe(before)
    nodeLookup.clear()
    const empty = select({ nodeLookup })
    expect(select({ nodeLookup })).toBe(empty)
    expect(other({ nodeLookup: new Map([["a", measured("a")]]) })).toBe(
      otherBefore
    )
  })

  it("ignores equivalent handle remeasurement and lookup iteration order", () => {
    const a = measured("a"),
      b = measured("b")
    const select = createParticleGeometrySelector()
    const before = select({
      nodeLookup: new Map([
        [a.id, a],
        [b.id, b],
      ]),
    })
    expect(
      select({
        nodeLookup: new Map([
          [b.id, measured(b.id)],
          [a.id, measured(a.id)],
        ]),
      })
    ).toBe(before)
  })
})

describe("Magnetic canvas placement", () => {
  const anchor = { x: 0, y: 0, width: 100, height: 140 }
  const moving = { x: 120, y: 4, width: 64, height: 60 }

  it("aligns leading and trailing edges around all four gutter positions", () => {
    expect(magneticPlacement(moving, [anchor], 1)).toEqual({ x: 122, y: 0 })
    expect(magneticPlacement({ ...moving, x: -84, y: 79 }, [anchor], 1)).toEqual({ x: -86, y: 80 })
    expect(magneticPlacement({ ...moving, x: 38, y: 179 }, [anchor], 1)).toEqual({ x: 36, y: 178 })
    expect(magneticPlacement({ ...moving, x: 3, y: -95 }, [anchor], 1)).toEqual({ x: 0, y: -98 })
  })

  it("uses the same screen distance to acquire and release at different zooms", () => {
    for (const zoom of [0.5, 1, 2]) {
      const raw = { ...moving, y: 38, x: 122 + 7 / zoom }
      expect(magneticPlacement(raw, [anchor], zoom)).toEqual({ x: 122, y: raw.y })
      expect(magneticPlacement({ ...raw, x: 122 + 9 / zoom }, [anchor], zoom)).toBeNull()
    }
  })

  it("ignores distant rows, empty scenes and obstructed destinations", () => {
    expect(magneticPlacement({ ...moving, y: 600 }, [anchor], 1)).toBeNull()
    expect(magneticPlacement(moving, [], 1)).toBeNull()
    expect(magneticPlacement(moving, [anchor, { x: 130, y: 10, width: 30, height: 20 }], 1)).toBeNull()
  })

  it("picks the same alignment regardless of input order", () => {
    const above = { ...anchor, x: 8, y: -263 }
    const below = { ...anchor, x: 0, y: 30 }
    const between = { ...moving, x: 4, y: -82 }
    expect(magneticPlacement(between, [above, below], 1)).toEqual({ x: 0, y: -85 })
    expect(magneticPlacement(between, [below, above], 1)).toEqual({ x: 0, y: -85 })
  })
})

describe("Magnetic group targets", () => {
  const card = (id: string, x: number): Node => ({
    id, position: { x, y: 0 }, data: {}, measured: { width: 40, height: 40 },
  })
  const group = { id: "home", frame: () => ({ x: -10, y: -10, width: 200, height: 80 }) }
  const membership = (id: string) => id.startsWith("member") ? group : undefined

  it("uses the saved external group edge, including empty space", () => {
    const moved = card("outside", 211)
    const result = resolveMagneticDrag([card("member-a", 0), moved], [moved], 1, undefined, membership)
    expect(result?.bounds.x).toBe(212)
    expect(result?.dx).toBe(1)
  })

  it("previews the integer destination persisted by legacy board cards", () => {
    const anchor = card("anchor", 0.25)
    const moved = { ...card("legacy", 59.5), type: "workspace" }
    const result = resolveMagneticDrag([anchor, moved], [moved], 1)
    expect(result?.bounds.x).toBe(62)
    expect(result?.dx).toBe(2.5)
  })

  it("aligns siblings within the moving member's group", () => {
    const moved = card("member-b", 60)
    const result = resolveMagneticDrag([card("member-a", 0), moved], [moved], 1, undefined, membership)
    expect(result?.bounds.x).toBe(62)
  })
})

describe("open canvas grid movement", () => {
  const particle = (id: string, x: number, y = 0, width = 158): GroupArrangementMember =>
    ({ id, bounds: { x, y, width, height: 158 }, movable: true })
  const first = particle("one", 0), second = particle("two", 180), third = particle("three", 360)
  const unrelated = particle("other row", 360, 392)
  const members = [first, second, third, unrelated]

  it("shifts the intersecting chain toward its vacancy, independently of input order", () => {
    const incoming = { ...first, bounds: { ...first.bounds, x: 372, y: -11 } }
    const plan = resolveCanvasMoveArrangement({ members, incoming })
    expect(plan?.slot).toEqual(third.bounds)
    expect(plan?.placements).toEqual([{ id: third.id, bounds: second.bounds }, { id: second.id, bounds: first.bounds }])
    expect(resolveCanvasMoveArrangement({ members: [...members].reverse(), incoming })).toEqual(plan)
    expect(resolveCanvasMoveArrangement({ members, incoming: { ...third, bounds: first.bounds } })?.placements)
      .toEqual([{ id: first.id, bounds: second.bounds }, { id: second.id, bounds: third.bounds }])
  })

  it("preserves wide footprints, negative world cells, locked peers and group frames", () => {
    const wide = particle("wide", 0, 0, 338)
    const source = particle("lifted", 180, 392)
    const incoming = { ...source, bounds: { ...source.bounds, y: -15 } }
    expect(resolveCanvasMoveArrangement({ members: [source, wide], incoming })?.placements)
      .toEqual([{ id: wide.id, bounds: { ...wide.bounds, y: 196 } }])
    expect(resolveCanvasMoveArrangement({ members: [source, { ...wide, movable: false }], incoming })).toBeNull()
    expect(resolveCanvasMoveArrangement({ members: [source], incoming, obstacles: [wide.bounds] })).toBeNull()
    expect(canvasMoveSlot({ ...wide.bounds, x: -346, y: -203 })).toEqual({ ...wide.bounds, x: -360, y: -196 })
  })

  it("translates a selection rigidly and rejects a collision under any member", () => {
    const node = (id: string, x: number, y: number): Node => ({
      id, data: {}, width: 158, height: 158, position: { x, y },
    })
    const selected = [node("a", 172, -7), node("b", 352, 189)]
    expect(snapCanvasDrag(selected, [])).toMatchObject({ dx: 8, dy: 7 })
    expect(snapCanvasDrag(selected, [particle("block", 360, 196).bounds])).toMatchObject({ blocked: true })
    expect(snapCanvasDrag(selected, [particle("in the selection gap", 180, 196).bounds]))
      .toMatchObject({ dx: 8, dy: 7 })
  })
})

it("saves the final Files drop after a pending Board save even when the last pointer move never painted", async () => {
  const bridge = createWorkspaceGroupArrangementBridge()
  const team: Node = { id: "dashboard-team", type: "workspaceDashboard", data: {}, position: { x: 0, y: 0 }, ...canvasPresetDimensions("medium") }
  const files: Node = { ...team, id: "dashboard-files", position: { x: 360, y: 0 }, ...canvasPresetDimensions("large") }
  const nodes = [team, files]
  const graph = emptyParticleGraph("00000000-0000-4000-8000-000000000001")
  let confirmBoard = (_ok: boolean) => {}
  const pendingBoard = new Promise<boolean>(done => { confirmBoard = done })
  let editable = false
  const waitForBoardPlacements = vi.fn(() => pendingBoard)
  const commitBatch = vi.fn(async (_batch: ParticleBatch) => ({ graph, inverse: [], replayed: false }))
  const rawWrite = vi.fn()
  const flow = { current: {
    getNodes: () => nodes,
    getInternalNode: (id: string) => ({ measured: nodes.find(item => item.id === id) }),
    screenToFlowPosition: (point: { x: number; y: number }) => point,
  } as unknown as ReactFlowInstance }
  let drag!: ReturnType<typeof useWorkspaceMagneticDrag>
  function Harness() {
    useWorkspaceGroupArrangement({ bridge, nodes, frame: null, enabled: true, particles: {
      editable: true, getCurrentGraph: () => graph, memberships: new Map(), groupResize: { current: null }, flow,
      flushGroupPlacement: async () => true, commitBatch,
    } })
    drag = useWorkspaceMagneticDrag({ flow, nodes, enabled: true, arrangement: bridge,
      onNodesChange: rawWrite, onNodeDragStop: rawWrite, onSelectionDragStop: rawWrite })
    return null
  }
  // Static React rendering skips layout effects. Run the real bridge registration at mount.
  let mount!: React.EffectCallback
  vi.mocked(React.useLayoutEffect).mockImplementationOnce(register => { mount = register })
  vi.stubGlobal("Element", class {})
  vi.stubGlobal("requestAnimationFrame", () => 1)
  vi.stubGlobal("cancelAnimationFrame", () => {})
  try {
    renderToStaticMarkup(React.createElement(DashboardContext.Provider, { value: {
      layout: { positions: [], memberships: nodes.map(item => ({ id: item.id, group: null, at: 1 })) },
      update: rawWrite, canArrangeBoardPlacements: () => true, canCommitBoardPlacements: () => editable, waitForBoardPlacements,
    } }, React.createElement(Harness)))
    const unregister = mount()
    const moving = { ...files, position: { x: 5, y: 12 } }
    const preview = bridge.resolve(moving, "grid")
    expect(preview?.groupId).toBeNull()
    expect(preview?.placements.map(item => [item.id, item.position])).toEqual([[files.id, team.position], [team.id, files.position]])
    const pointer = { target: null, clientX: 5, clientY: 12 } as unknown as MouseEvent
    drag.onNodeDragStart(pointer, files, [files])
    drag.onNodesChange([{ type: "position", id: files.id, dragging: true, position: files.position }])
    drag.onNodeDragStop(pointer, moving, [moving])
    await Promise.resolve()
    expect(waitForBoardPlacements).toHaveBeenCalledOnce()
    expect(commitBatch).not.toHaveBeenCalled()
    editable = true
    confirmBoard(true)
    await vi.waitFor(() => expect(commitBatch).toHaveBeenCalledOnce())
    expect(commitBatch.mock.calls[0][0]).toMatchObject({
      requireExactRevision: true, operations: [], boardMoves: [
        { id: files.id, groupId: null, from: files.position, to: team.position },
        { id: team.id, groupId: null, from: team.position, to: files.position },
      ],
    })
    expect(rawWrite).not.toHaveBeenCalled()
    if (typeof unregister === "function") unregister()
  } finally {
    vi.unstubAllGlobals()
  }
})

it("saves the first ungrouped Team resize release and restores Files after reloading its displacement", async () => {
  const team = "dashboard-team", files = "dashboard-files"
  const origin = { x: 0, y: 0 }, before = { x: 0, y: 196 }, displaced = { x: 0, y: 392 }
  const graph = emptyParticleGraph("00000000-0000-4000-8000-000000000001")
  let previousSaveComplete = false
  let finishPreviousSave = (_ok: boolean) => {}
  const previousSave = new Promise<boolean>(resolve => { finishPreviousSave = resolve })
  const waitForBoardPlacements = vi.fn(() => previousSave)
  const commitBatch = vi.fn(async (_batch: ParticleBatch) => ({ graph, inverse: [], replayed: false }))
  const initial: DashboardLayout = {
    memberships: [team, files].map(id => ({ id, group: null, at: 1 })),
    positions: [{ id: team, ...origin, at: 1 }, { id: files, ...before, at: 1 }],
  }
  function mount(layout: DashboardLayout) {
    const bridge = createWorkspaceGroupArrangementBridge()
    const nodes = layout.positions.map(({ id, x, y }) => {
      const size = layout.widgetSizes?.find(entry => entry.id === id)?.size
      const fallback = id === team ? "medium" : "large"
      return { id, type: "workspaceDashboard", data: {}, position: { x, y },
        ...canvasPresetDimensions(size && size !== "original" ? size : fallback) }
    })
    const flow = { current: { getInternalNode: (id: string) => ({ measured: nodes.find(node => node.id === id) }) } as unknown as ReactFlowInstance }
    function Harness() {
      useWorkspaceGroupArrangement({ bridge, nodes, frame: null, enabled: true, particles: {
        editable: true, getCurrentGraph: () => graph, memberships: new Map(), groupResize: { current: null },
        flow, flushGroupPlacement: async () => true, commitBatch,
      } })
      return null
    }
    let register!: React.EffectCallback
    vi.mocked(React.useLayoutEffect).mockImplementationOnce(effect => { register = effect })
    renderToStaticMarkup(React.createElement(DashboardContext.Provider, { value: {
      layout, update: vi.fn(), canArrangeBoardPlacements: () => true,
      canCommitBoardPlacements: () => previousSaveComplete, waitForBoardPlacements,
    } }, React.createElement(Harness)))
    register()
    return { bridge, teamNode: nodes.find(node => node.id === team)! }
  }
  const first = mount(initial)
  expect(first.bridge.previewWidget(team, "large")).toBe(true)
  const release = first.bridge.resizeWidget(first.teamNode, "large", canvasPresetDimensions("large"))
  await Promise.resolve()
  expect(waitForBoardPlacements).toHaveBeenCalledOnce()
  expect(commitBatch).not.toHaveBeenCalled()
  previousSaveComplete = true
  finishPreviousSave(true)
  await expect(release).resolves.toBe(true)
  expect(commitBatch).toHaveBeenCalledOnce()
  const moves = commitBatch.mock.calls[0][0].boardMoves!
  const receipt = { sourceId: team, groupId: null, anchor: origin, from: before, to: displaced }
  expect(moves).toEqual([
    { id: team, groupId: null, from: origin, to: origin, widgetSize: { from: "original", to: "large" } },
    { id: files, groupId: null, from: before, to: displaced, resizeReturn: receipt },
  ])
  const confirmed = applyConfirmedGroupPlacements({ ...buildDefaultBoardState(), dashboardLayout: initial }, moves.map(move => ({
    id: move.id, position: move.to, at: 2, resizeReturn: move.resizeReturn,
    ...(move.widgetSize && { widgetSize: { value: move.widgetSize.to, at: 2 } }),
  })))
  const reloaded = mount(dashboardLayoutSchema.parse(JSON.parse(JSON.stringify(confirmed.dashboardLayout))))
  expect(reloaded.bridge.previewWidget(team, "medium")).toBe(true)
  await expect(reloaded.bridge.resizeWidget(reloaded.teamNode, "medium", canvasPresetDimensions("medium"))).resolves.toBe(true)
  expect(commitBatch).toHaveBeenCalledTimes(2)
  expect(commitBatch.mock.calls[1][0].boardMoves).toEqual([
    { id: team, groupId: null, from: origin, to: origin, widgetSize: { from: "large", to: "medium" } },
    { id: files, groupId: null, from: displaced, to: before, expectedResizeReturn: receipt },
  ])
})

describe("group insertion", () => {
  const node = (id: string, x: number, y: number): Node => ({ id, data: {}, position: { x, y }, width: 158, height: 158 })
  const a = node("a", 0, 0), b = node("b", 180, 0), incoming = node("incoming", 450, 0)
  const belongs = (id: string) => id === "a" || id === "b"
  it("wraps at the existing group width and preserves stable member order", () => {
    const plan = groupInsertion(incoming, [b, a], belongs, { x: 2, y: 50 })
    expect(plan?.slot).toMatchObject({ x: 0, y: 0 })
    expect(plan?.placements.map(({ id, position }) => [id, position])).toEqual([
      ["a", { x: 180, y: 0 }], ["b", { x: 0, y: 196 }],
    ])
    expect(groupInsertion(incoming, [a, b], belongs, { x: 260, y: 156 })?.slot).toMatchObject({ x: 180, y: 196 })
  })
  it("rejects an insertion that would move a locked card or cover a neighboring node", () => {
    const point = { x: 2, y: 50 }
    expect(groupInsertion(incoming, [{ ...a, draggable: false }, b], belongs, point)).toBeNull()
    expect(groupInsertion(incoming, [a, b, node("other", 0, 196)], belongs, point)).toBeNull()
  })
})

describe("group frame grid", () => {
  it("caps manual growth at six columns and preserves an existing wider layout", () => {
    const members = { x: 0, y: 0, width: 158, height: 158 }
    const frame = workspaceGroupFrameBounds(members)
    expect(resizeGroupFrame(frame, members, 100, 0).width).toBe(1078)
    const legacy = workspaceGroupFrameBounds(members, { width: 1500, height: 212 })
    expect(resizeGroupFrame(legacy, members, 1, 0)).toEqual(legacy)
    expect(resizeGroupFrame(legacy, members, -1, 0).width).toBe(legacy.width - 180)
  })
})

describe("fixed-frame group arrangement", () => {
  const member = (id: string, x: number, y: number, width = 158, height = 158, movable = true): GroupArrangementMember =>
    ({ id, movable, bounds: { x, y, width, height } })
  const frame = (columns: number, rows: number) =>
    ({ x: -10, y: -10, width: 180 * columns - 2, height: 196 * rows - 18 })
  const locations = (plan: ReturnType<typeof resolveGroupArrangement>) =>
    plan?.placements.map(({ id, bounds: { x, y } }) => [id, x, y])

  it("pushes a collision chain down one row when Team grows and preserves the adjacent column", () => {
    const team = member("dashboard-team", -2600, 0, 338)
    const files = member("dashboard-files", -2600, 196, 338, 354)
    const activity = member("dashboard-activity", -2600, 588, 338)
    const objectives = member("dashboard-objectives", -2240, 196, 338)
    const members = [activity, team, objectives, files]
    const incoming = member(team.id, team.bounds.x, 0, 338, 354)
    const plan = resolveCanvasResizeArrangement({ members, incoming })
    expect(plan?.slot).toEqual(incoming.bounds)
    expect(locations(plan)).toEqual([[files.id, -2600, 392], [activity.id, -2600, 784]])
    expect(resolveCanvasResizeArrangement({ members: [...members].reverse(), incoming })).toEqual(plan)
    expect(files.bounds.y).toBe(196)
  })

  it("returns a neighbor when Large releases two columns of the shorter Extra Large preset", () => {
    const extra = canvasPresetDimensions("extra_large"), large = canvasPresetDimensions("large")
    const source = member("source", 0, 0, extra.width, extra.height)
    const incoming = member("source", 0, 0, large.width, large.height)
    const peer = member("peer", 720, 0)
    const returns = [{ id: peer.id, from: { x: 360, y: 0 }, to: { x: 720, y: 0 } }]
    expect(locations(resolveCanvasResizeArrangement({ members: [source, peer], incoming, returns }))).toEqual([["peer", 360, 0]])
  })

  it("returns a displaced chain on shrink and skips locked, manually moved and occupied slots", () => {
    const team = member("team", 0, 0, 338, 354)
    const incoming = member("team", 0, 0, 338)
    const files = member("files", 0, 392, 338, 354)
    const activity = member("activity", 0, 784, 338)
    const unrelated = member("other", 720, 588)
    const returns = [{ id: files.id, from: { x: 0, y: 196 }, to: { x: 0, y: 392 } },
      { id: activity.id, from: { x: 0, y: 588 }, to: { x: 0, y: 784 } }]
    const members = [activity, unrelated, files, team]
    expect(locations(resolveCanvasResizeArrangement({ incoming, members, returns })))
      .toEqual([["files", 0, 196], ["activity", 0, 588]])
    for (const changed of [{ ...files, movable: false }, member("files", 0, 393, 338, 354)]) {
      expect(locations(resolveCanvasResizeArrangement({ incoming, members: [activity, unrelated, changed, team], returns }))).toEqual([])
    }
    expect(locations(resolveCanvasResizeArrangement({ incoming, members, returns, obstacles: [member("wall", 0, 196).bounds] }))).toEqual([])
  })

  it("grows right, skips locked cells downstream, and leaves room empty on shrink", () => {
    const a = member("a", 17, 22)
    const b = member("b", 197, 22)
    const wall = member("locked", 377, 22, 158, 158, false)
    const incoming = member("a", 17, 22, 338)
    expect(locations(resolveCanvasResizeArrangement({ members: [a, b, wall], incoming })))
      .toEqual([["b", 557, 22]])
    expect(resolveCanvasResizeArrangement({ members: [a, wall], incoming, obstacles: [b.bounds] })).toBeNull()
    expect(resolveCanvasResizeArrangement({ members: [incoming, wall], incoming: a }))
      .toEqual({ slot: a.bounds, placements: [] })
  })

  it("looks for space inside the group and rejects a truly full group", () => {
    const source = member("a", 0, 0, 338)
    const peer = member("b", 0, 196)
    const incoming = member("a", 0, 0, 338, 354)
    const members = [source, peer]
    expect(locations(resolveCanvasResizeArrangement({ frame: frame(3, 2), members, incoming })))
      .toEqual([["b", 360, 196]])
    expect(resolveCanvasResizeArrangement({ frame: frame(2, 2), members, incoming })).toBeNull()
    expect(resolveCanvasResizeArrangement({ frame: frame(2, 1), members, incoming })).toBeNull()
  })

  it("fits Large in two columns and rows and keeps the iPad XL footprint in four columns", () => {
    expect(groupArrangementSlot(frame(2, 2), member("large", 0, 0, 338, 354).bounds))
      .toEqual({ x: 0, y: 0, width: 338, height: 354 })
    const xl = member("xl", 0, 0, 628, 300).bounds
    expect(groupArrangementSlot(frame(3, 2), xl)).toBeNull()
    expect(groupArrangementSlot(frame(4, 2), xl)).toEqual(xl)
  })

  it("uses the vacated slot and keeps sibling order when moving forward", () => {
    const a = member("a", 0, 0)
    const b = member("b", 180, 0)
    const c = member("c", 360, 0)
    const plan = resolveGroupArrangement({ frame: frame(3, 1), members: [a, c, b], incoming: member("a", 369, 0) })
    expect(plan?.slot).toEqual(c.bounds)
    expect(locations(plan)?.sort()).toEqual([["b", 0, 0], ["c", 180, 0]])
  })

  it("shifts toward the vacated slot when moving backward", () => {
    const a = member("a", 0, 0)
    const b = member("b", 180, 0)
    const c = member("c", 360, 0)
    const plan = resolveGroupArrangement({ frame: frame(3, 1), members: [c, a, b], incoming: member("c", 5, 0) })
    expect(plan?.slot).toEqual(a.bounds)
    expect(locations(plan)).toEqual([["a", 180, 0], ["b", 360, 0]])
  })

  it("keeps a resize anchored and moves only the affected peer", () => {
    const plan = resolveGroupArrangement({
      frame: frame(3, 2),
      members: [member("a", 0, 0), member("b", 180, 0), member("locked", 0, 196, 158, 158, false), member("untouched", 360, 196)],
      incoming: member("a", 0, 0, 338),
      anchor: "fixed",
    })
    expect(plan?.slot).toEqual({ x: 0, y: 0, width: 338, height: 158 })
    expect(locations(plan)).toEqual([["b", 360, 0]])
  })

  it("preserves measured dimensions and reserves full cells for a portrait", () => {
    const incoming = member("photo", 0, 0, 151, 240)
    const members = [member("peer", 0, 196)]
    expect(resolveGroupArrangement({ frame: frame(2, 1), members, incoming })).toBeNull()
    const plan = resolveGroupArrangement({ frame: frame(2, 2), members, incoming })
    expect(plan?.slot).toEqual(incoming.bounds)
    expect(locations(plan)).toEqual([["peer", 180, 196]])
  })

  it("fills openings on both sides when a direction alone cannot fit the affected peers", () => {
    const plan = resolveGroupArrangement({
      frame: frame(4, 1),
      members: [member("c", 360, 0), member("b", 180, 0)],
      incoming: member("incoming", 180, 0, 338),
      anchor: "fixed",
    })
    expect(locations(plan)).toEqual([["b", 0, 0], ["c", 540, 0]])
  })

  it("rejects fits that would move a locked member or an external obstacle", () => {
    const bounds = frame(2, 1)
    const incoming = member("incoming", 0, 0)
    const locked = member("locked", 0, 0, 158, 158, false)
    expect(resolveGroupArrangement({ frame: bounds, members: [locked], incoming })).toBeNull()
    expect(resolveGroupArrangement({ frame: bounds, members: [], incoming, obstacles: [locked.bounds] })).toBeNull()
    expect(resolveGroupArrangement({ frame: bounds, members: [locked], incoming: member("locked", 180, 0) })).toBeNull()
  })

  it("rejects a full frame without changing the input layout", () => {
    const members = [member("a", 0, 0), member("b", 180, 0)]
    expect(resolveGroupArrangement({ frame: frame(2, 1), members, incoming: member("incoming", 0, 0) })).toBeNull()
    expect(members.map(({ bounds }) => bounds.x)).toEqual([0, 180])
  })

  it("keeps unrelated off-grid placements when the target does not collide", () => {
    const incoming = member("new", 405, 9)
    const plan = resolveGroupArrangement({ frame: frame(3, 1), members: [member("older", 5, 0, 150, 145)], incoming })
    expect(plan).toEqual({ slot: { ...incoming.bounds, x: 360, y: 0 }, placements: [] })
  })

  it("stabilizes equal grid destinations and never snaps the anchor of a resize", () => {
    const bounds = frame(3, 2)
    const a = member("a", 232, 20, 158, 158).bounds
    expect(groupArrangementSlot(bounds, a)).toEqual(groupArrangementSlot(bounds, { ...a, x: 240, y: 10 }))
    expect(groupArrangementSlot(bounds, a, "fixed")).toEqual(a)
    expect(groupArrangementSlot(bounds, { ...a, width: 338 }, "fixed")).toBeNull()
  })
})

it("uses the declared footprint before measurement and the actual content height afterward", () => {
  const person: Node = { id: "person", data: {}, position: { x: 10, y: 20 }, style: { width: 244, minHeight: 88 } }
  expect(magneticNodeRect(person)).toEqual({ x: 10, y: 20, width: 244, height: 88 })
  expect(magneticNodeRect({ ...person, measured: { width: 244, height: 105 } })?.height).toBe(105)
  const board: Node = { id: "programs", type: "workspace", data: { cardId: "programs", size: "md" }, position: person.position, style: { width: 440 } }
  expect(magneticNodeRect(board)).toMatchObject({ width: 440, height: 620 })
})
