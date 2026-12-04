import { describe, expect, it } from "vitest"
import { canvasResizeDisplacement, canvasResizeReturns } from "@/lib/workspace-canvas/resize-displacement"
import { canvasDefaultPreset, canvasPresetDimensions } from "@/lib/workspace-canvas/particle-presets"
import { applyConfirmedGroupPlacements } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-confirmed-group-placements"
import { applyParticleBoardMoves, readParticleBoardPlacements } from "@/app/(dashboard)/my-organization/_lib/workspace-particle-board-moves"
import { dashboardWidgetDimensions, filesSizeForGrid, starterCards } from "@/features/workspace-particles/dashboard-widgets"

import {
  buildWorkspaceBoardStateWithPersistedNodePosition,
  mergeNewerPersistedWorkspaceNodeState,
  reconcileWorkspaceBoardSaveResult,
} from "@/app/(dashboard)/my-organization/_lib/workspace-board-state-persistence"
import {
  buildDefaultBoardState,
  normalizeWorkspaceBoardState,
} from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-layout"

describe("workspace board state persistence", () => {
  it("maps original dashboard sizes onto the shared presets and leaves room between starter particles", () => {
    const cards = starterCards.map(card => {
      const size = dashboardWidgetDimensions(card, "original")
      expect(size).toEqual(canvasPresetDimensions(canvasDefaultPreset(card.id)))
      return { ...card, ...size }
    })
    cards.forEach((a, index) => {
      for (const b of cards.slice(index + 1)) {
        expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true)
      }
    })
  })

  it("resizes a managed Board source in place while refusing to displace it as a peer", () => {
    const base = buildDefaultBoardState()
    const saved = normalizeWorkspaceBoardState({ ...base, nodes: base.nodes.map(node => node.id === "organization-overview"
      ? { ...node, x: 180, y: 196, size: "md", positionMode: "managed" } : node) })
    const source = saved.nodes.find(node => node.id === "organization-overview")!
    const from = { x: source.x, y: source.y }
    const resize = { id: source.id, groupId: null, from, to: from, widgetSize: { from: "large", to: "extra_large" } } as const
    const next = applyParticleBoardMoves(saved, [resize], 5)
    const placements = readParticleBoardPlacements(next, [resize])
    expect(placements).toEqual([{ id: source.id, position: from, toolSize: "lg", toolPositionMode: "managed" }])
    const confirmed = applyConfirmedGroupPlacements(saved, placements)
    expect(confirmed.nodes.find(node => node.id === source.id)).toMatchObject({ ...from, size: "lg", positionMode: "managed" })
    expect(() => applyParticleBoardMoves(saved, [{ ...resize, to: { x: 360, y: 196 } }], 6)).toThrow("changed")
    expect(() => applyParticleBoardMoves(saved, [{ id: source.id, groupId: null, from, to: { x: 360, y: 196 } }], 6)).toThrow("changed")
  })

  it("keeps return slots through a Board reload and drops them after a manual move, including away and back", () => {
    const base = buildDefaultBoardState()
    const team = starterCards.find(card => card.id === "dashboard-team")!
    const files = starterCards.find(card => card.id === "dashboard-files")!
    const anchor = { x: team.x, y: team.y }
    const from = { x: files.x, y: files.y }
    const to = { x: files.x, y: files.y + 196 }
    const groupId = "dashboard-home"
    const resizeReturn = canvasResizeDisplacement(team.id, groupId, anchor, from, to)!
    const move = { id: files.id, groupId, from, to, resizeReturn }
    const saved = normalizeWorkspaceBoardState(JSON.parse(JSON.stringify(applyParticleBoardMoves(base, [move], 100))))
    const members = [{ id: files.id, movable: true, bounds: { ...to, width: 338, height: 354 } }]
    const placements = new Map([[files.id, { position: to, resizeReturn: saved.dashboardLayout?.positions[0].resizeReturn }]])
    expect(canvasResizeReturns({ members, sourceId: team.id, groupId, anchor, placements })).toEqual([{ id: files.id, from, to }])
    expect(canvasResizeReturns({ members, sourceId: team.id, groupId: null, anchor, placements })).toEqual([])
    const further = { ...to, y: to.y + 196 }
    const second = canvasResizeDisplacement(team.id, groupId, anchor, to, further, resizeReturn)
    expect(second?.via).toEqual([to])
    expect(canvasResizeDisplacement(team.id, groupId, anchor, further, to, second)).toEqual(resizeReturn)
    expect(canvasResizeDisplacement(team.id, groupId, anchor, to, from, resizeReturn)).toBeUndefined()
    const manual = applyParticleBoardMoves(saved, [{ id: files.id, groupId, from: to, to: further }], 101)
    const back = applyParticleBoardMoves(manual, [{ id: files.id, groupId, from: further, to }], 102)
    expect(back.dashboardLayout?.positions[0].resizeReturn).toBeUndefined()
    expect(() => applyParticleBoardMoves(back, [{ id: files.id, groupId, from: to, to: from,
      expectedResizeReturn: resizeReturn }], 103)).toThrow("changed")
  })

  it("updates former Home slots once, including a group that was moved intact", () => {
    const base = buildDefaultBoardState()
    const oldSlots = [
      { id: "dashboard-team", x: -2600, y: 0 },
      { id: "dashboard-objectives", x: -2332, y: 0 },
      { id: "dashboard-activity", x: -2600, y: 196 },
      { id: "dashboard-files", x: -2252, y: 196 },
    ]
    const positions = oldSlots.map(slot => ({ ...slot, x: slot.x + 200, y: slot.y + 80, at: 3 }))
    const translated = normalizeWorkspaceBoardState({ ...base, dashboardLayout: { memberships: [], positions } }).dashboardLayout!
    expect(translated.positions).toEqual(starterCards.map(card => ({ id: card.id, x: card.x + 200, y: card.y + 80, at: 3 })))
    const custom = { ...oldSlots[0], x: 500, at: 4 }
    const movedOut = { ...oldSlots[2], at: 4 }
    const mixed = normalizeWorkspaceBoardState({ ...base, dashboardLayout: {
      memberships: [{ id: movedOut.id, group: null, at: 3 }],
      positions: [custom, { ...oldSlots[1], at: 4 }, movedOut],
    } }).dashboardLayout!
    expect(mixed.positions).toEqual([custom, { id: starterCards[1].id, x: starterCards[1].x, y: starterCards[1].y, at: 4 }, movedOut])
    const manuallyPlaced = [{ ...oldSlots[1], at: 5 }]
    expect(normalizeWorkspaceBoardState({ ...base, dashboardLayout: { ...mixed, positions: manuallyPlaced } }).dashboardLayout?.positions).toEqual(manuallyPlaced)
  })

  it("reads legacy Files capacity and retains an explicit preset when file density later changes", () => {
    const base = buildDefaultBoardState()
    const legacy = normalizeWorkspaceBoardState({ ...base, dashboardLayout: {
      memberships: [], positions: [], filesSize: { capacity: 4, at: 1 },
    } }).dashboardLayout!
    expect(legacy.filesSize).toEqual({ ...filesSizeForGrid(2, 2), at: 1 })
    expect(legacy.widgetSizes).toMatchObject([{ id: "dashboard-files", at: 1 }])
    const onlyDensity = normalizeWorkspaceBoardState({ ...base, dashboardLayout: {
      presetLayoutVersion: 1, memberships: [], positions: [], filesSize: { ...filesSizeForGrid(1, 1), at: 4 },
    } }).dashboardLayout!
    expect(onlyDensity.widgetSizes).toBeUndefined()
    const updated = normalizeWorkspaceBoardState({ ...base, dashboardLayout: {
      ...legacy, filesSize: { ...filesSizeForGrid(1, 1), at: 3 },
      widgetSizes: starterCards.map(card => ({ id: card.id, size: "large", at: 2 })),
    } }).dashboardLayout!
    expect(updated.widgetSizes).toHaveLength(4)
    expect(updated.widgetSizes?.find(card => card.id === "dashboard-files")?.size).toBe("large")
    const { x, y } = starterCards.find(card => card.id === "dashboard-files")!
    const resized = applyParticleBoardMoves({ ...base, dashboardLayout: updated }, [{
      id: "dashboard-files", groupId: "dashboard-home", from: { x, y }, to: { x, y },
      widgetSize: { from: "large", to: "extra_large" },
    }], 5)
    const reloaded = normalizeWorkspaceBoardState(resized).dashboardLayout!
    expect(reloaded.widgetSizes?.find(card => card.id === "dashboard-files")).toEqual({ id: "dashboard-files", size: "extra_large", at: 5 })
    expect(reloaded.filesSize).toEqual(updated.filesSize)
  })

  it("keeps dashboard group edits and positions across independent and legacy board saves", () => {
    const base = buildDefaultBoardState()
    const removed = { id: "dashboard-team", group: null, at: 2 }
    const position = { id: "dashboard-files", x: 125, y: 240, at: 3 }
    const persisted = normalizeWorkspaceBoardState({ ...base, dashboardLayout: { memberships: [removed], positions: [] } })
    const incoming = normalizeWorkspaceBoardState({ ...base, dashboardLayout: {
      memberships: [{ ...removed, group: { id: "old", title: "Old group" }, at: 1 }], positions: [position],
    } })
    const merged = mergeNewerPersistedWorkspaceNodeState({ incoming, persisted })
    const legacy = mergeNewerPersistedWorkspaceNodeState({ incoming: base, persisted: merged })
    expect(reconcileWorkspaceBoardSaveResult({ current: incoming, persisted: legacy }).dashboardLayout)
      .toEqual({ presetLayoutVersion: 1, memberships: [removed], positions: [position] })
  })

  it("keeps an explicit widget size reset across older Board saves and independent moves", () => {
    const base = buildDefaultBoardState()
    const incoming = normalizeWorkspaceBoardState({ ...base, dashboardLayout: {
      memberships: [],
      positions: [{ id: "dashboard-team", x: 125, y: 240, at: 4 }],
      widgetSizes: [{ id: "dashboard-team", size: "large", at: 1 }],
    } })
    const persisted = normalizeWorkspaceBoardState({ ...base, dashboardLayout: {
      memberships: [], positions: [],
      widgetSizes: [{ id: "dashboard-team", size: "original", at: 3 }],
    } })
    const merged = mergeNewerPersistedWorkspaceNodeState({ incoming, persisted })
    expect(merged.dashboardLayout).toEqual({
      presetLayoutVersion: 1,
      memberships: [],
      positions: [{ id: "dashboard-team", x: 125, y: 240, at: 4 }],
      widgetSizes: [{ id: "dashboard-team", size: "original", at: 3 }],
    })
  })

  it("preserves newer persisted node positions when an older whole-board save arrives", () => {
    const incoming = {
      ...buildDefaultBoardState(),
      updatedAt: "2026-06-04T18:00:00.000Z",
      nodes: buildDefaultBoardState().nodes.map((node) =>
        node.id === "fiscal-sponsorship" ? { ...node, x: 64, y: 720 } : node
      ),
    }
    const persisted = {
      ...incoming,
      updatedAt: "2026-06-04T18:01:00.000Z",
      nodes: incoming.nodes.map((node) =>
        node.id === "fiscal-sponsorship"
          ? {
              ...node,
              x: 420,
              y: 920,
              size: "lg" as const,
              positionMode: "manual" as const,
            }
          : node
      ),
    }

    const merged = mergeNewerPersistedWorkspaceNodeState({
      incoming,
      persisted,
    })

    expect(
      merged.nodes.find((node) => node.id === "fiscal-sponsorship")
    ).toMatchObject({
      x: 420,
      y: 920,
      size: "lg",
    })
  })

  it("keeps incoming node positions when the whole-board save is current", () => {
    const incoming = {
      ...buildDefaultBoardState(),
      updatedAt: "2026-06-04T18:02:00.000Z",
      nodes: buildDefaultBoardState().nodes.map((node) =>
        node.id === "fiscal-sponsorship" ? { ...node, x: 512, y: 968 } : node
      ),
    }
    const persisted = {
      ...incoming,
      updatedAt: "2026-06-04T18:01:00.000Z",
      nodes: incoming.nodes.map((node) =>
        node.id === "fiscal-sponsorship" ? { ...node, x: 64, y: 720 } : node
      ),
    }

    const merged = mergeNewerPersistedWorkspaceNodeState({
      incoming,
      persisted,
    })

    expect(
      merged.nodes.find((node) => node.id === "fiscal-sponsorship")
    ).toMatchObject({
      x: 512,
      y: 968,
    })
  })

  it("preserves saved manual node positions when a newer whole-board save still carries auto-layout coordinates", () => {
    const defaultBoardState = buildDefaultBoardState()
    const fiscalDefaultNode = defaultBoardState.nodes.find(
      (node) => node.id === "fiscal-sponsorship"
    )
    expect(fiscalDefaultNode).toBeTruthy()
    const incoming = {
      ...defaultBoardState,
      updatedAt: "2026-06-04T18:02:00.000Z",
      nodes: defaultBoardState.nodes.map((node) =>
        node.id === "fiscal-sponsorship"
          ? { ...node, x: fiscalDefaultNode!.x, y: fiscalDefaultNode!.y }
          : node
      ),
    }
    const persisted = {
      ...incoming,
      updatedAt: "2026-06-04T18:01:00.000Z",
      nodes: incoming.nodes.map((node) =>
        node.id === "fiscal-sponsorship"
          ? {
              ...node,
              x: 420,
              y: 920,
              size: "lg" as const,
              positionMode: "manual" as const,
            }
          : node
      ),
    }

    const merged = mergeNewerPersistedWorkspaceNodeState({
      incoming,
      persisted,
    })

    expect(
      merged.nodes.find((node) => node.id === "fiscal-sponsorship")
    ).toMatchObject({
      x: 420,
      y: 920,
      size: "lg",
    })
  })

  it("keeps a newer explicit manual node position over an older saved manual position", () => {
    const defaultBoardState = buildDefaultBoardState()
    const incoming = {
      ...defaultBoardState,
      updatedAt: "2026-06-04T18:02:00.000Z",
      nodes: defaultBoardState.nodes.map((node) =>
        node.id === "fiscal-sponsorship"
          ? {
              ...node,
              x: 512,
              y: 968,
              size: "md" as const,
              positionMode: "manual" as const,
            }
          : node
      ),
    }
    const persisted = {
      ...incoming,
      updatedAt: "2026-06-04T18:01:00.000Z",
      nodes: incoming.nodes.map((node) =>
        node.id === "fiscal-sponsorship"
          ? {
              ...node,
              x: 420,
              y: 920,
              size: "lg" as const,
              positionMode: "manual" as const,
            }
          : node
      ),
    }

    const merged = mergeNewerPersistedWorkspaceNodeState({
      incoming,
      persisted,
    })

    expect(
      merged.nodes.find((node) => node.id === "fiscal-sponsorship")
    ).toMatchObject({
      x: 512,
      y: 968,
      size: "md",
      positionMode: "manual",
    })
  })

  it("preserves manual coordinates over newer managed ontology layout coordinates", () => {
    const defaults = buildDefaultBoardState()
    const incoming = {
      ...defaults,
      updatedAt: "2026-06-04T18:02:00.000Z",
      nodes: defaults.nodes.map((node) =>
        node.id === "programs"
          ? {
              ...node,
              x: 900,
              y: 700,
              positionMode: "managed" as const,
            }
          : node
      ),
    }
    const persisted = {
      ...incoming,
      updatedAt: "2026-06-04T18:01:00.000Z",
      nodes: incoming.nodes.map((node) =>
        node.id === "programs"
          ? {
              ...node,
              x: 420,
              y: 520,
              positionMode: "manual" as const,
            }
          : node
      ),
    }

    const merged = mergeNewerPersistedWorkspaceNodeState({
      incoming,
      persisted,
    })

    expect(merged.nodes.find((node) => node.id === "programs")).toMatchObject({
      x: 420,
      y: 520,
      positionMode: "manual",
    })
  })

  it("infers manual ownership for legacy saved coordinates without a mode", () => {
    const defaults = buildDefaultBoardState()
    const persisted = {
      ...defaults,
      updatedAt: "2026-06-04T18:01:00.000Z",
      nodes: defaults.nodes.map((node) => {
        if (node.id !== "programs") return node
        const { positionMode: _positionMode, ...legacyNode } = node
        return { ...legacyNode, x: 420, y: 520 }
      }),
    }

    const merged = mergeNewerPersistedWorkspaceNodeState({
      incoming: {
        ...defaults,
        updatedAt: "2026-06-04T18:02:00.000Z",
      },
      persisted,
    })

    expect(merged.nodes.find((node) => node.id === "programs")).toMatchObject({
      x: 420,
      y: 520,
      positionMode: "manual",
    })
  })

  it("preserves the newest shared ontology revision during whole-board saves", () => {
    const defaults = buildDefaultBoardState()
    const incoming = {
      ...defaults,
      ontology: {
        ...defaults.ontology!,
        updatedAt: "2026-07-19T14:00:00.000Z",
        expandedRootIds: ["organization-overview" as const],
      },
    }
    const persisted = {
      ...defaults,
      ontology: {
        ...defaults.ontology!,
        updatedAt: "2026-07-19T14:01:00.000Z",
        expandedRootIds: ["accelerator" as const],
        pinnedNodeIds: ["ontology:accelerator:module:one"],
        nodePositions: {
          "ontology:accelerator:module:one": { x: 720, y: 440 },
        },
      },
    }

    const merged = mergeNewerPersistedWorkspaceNodeState({
      incoming,
      persisted,
    })

    expect(merged.ontology).toEqual(persisted.ontology)
  })

  it("preserves future layout records across concurrent whole-board saves", () => {
    const defaults = buildDefaultBoardState()
    const incoming = normalizeWorkspaceBoardState({
      ...defaults,
      updatedAt: "2026-08-05T18:20:00.000Z",
      nodes: [...defaults.nodes, { id: "finance", x: 640, y: 720, size: "md" }],
      connections: [
        ...defaults.connections,
        {
          id: "edge-organization-to-finance",
          source: "organization-overview",
          target: "finance",
        },
      ],
      hiddenCardIds: [...defaults.hiddenCardIds, "finance"],
    })
    const persisted = normalizeWorkspaceBoardState({
      ...defaults,
      updatedAt: "2026-08-05T18:21:00.000Z",
      nodes: [
        ...defaults.nodes,
        { id: "finance", x: 920, y: 760, size: "lg" },
        { id: "future-reporting", x: 1120, y: 760, size: "md" },
      ],
      connections: [
        ...defaults.connections,
        {
          id: "edge-organization-to-finance",
          source: "organization-overview",
          target: "finance",
        },
        {
          id: "edge-finance-to-reporting",
          source: "finance",
          target: "future-reporting",
        },
      ],
      hiddenCardIds: [...defaults.hiddenCardIds, "finance", "future-reporting"],
    })

    const merged = mergeNewerPersistedWorkspaceNodeState({
      incoming,
      persisted,
    })

    expect(merged.forwardCompatibility).toEqual({
      nodes: [
        { id: "finance", x: 920, y: 760, size: "lg" },
        { id: "future-reporting", x: 1120, y: 760, size: "md" },
      ],
      connections: [
        {
          id: "edge-organization-to-finance",
          source: "organization-overview",
          target: "finance",
        },
        {
          id: "edge-finance-to-reporting",
          source: "finance",
          target: "future-reporting",
        },
      ],
      hiddenCardIds: ["finance", "future-reporting"],
    })
  })

  it("reconciles server-preserved positions and future layout state into the client after save", () => {
    const defaults = buildDefaultBoardState()
    const current = {
      ...defaults,
      ontology: {
        ...defaults.ontology!,
        expandedRootIds: ["organization-overview" as const],
      },
    }
    const persisted = {
      ...defaults,
      updatedAt: "2026-08-05T19:45:00.000Z",
      nodes: defaults.nodes.map((node) =>
        node.id === "programs"
          ? {
              ...node,
              x: 780,
              y: 640,
              positionMode: "manual" as const,
            }
          : node
      ),
      forwardCompatibility: {
        nodes: [{ id: "finance", x: 960, y: 720, size: "md" }],
        connections: [],
        hiddenCardIds: ["finance"],
      },
    }

    const reconciled = reconcileWorkspaceBoardSaveResult({
      current,
      persisted,
    })

    expect(
      reconciled.nodes.find((node) => node.id === "programs")
    ).toMatchObject({
      x: 780,
      y: 640,
      positionMode: "manual",
    })
    expect(reconciled.forwardCompatibility).toEqual(
      persisted.forwardCompatibility
    )
    expect(reconciled.updatedAt).toBe(persisted.updatedAt)
    expect(reconciled.ontology).toBe(current.ontology)
  })

  it("updates only the targeted node position for dedicated node saves", () => {
    const boardState = buildDefaultBoardState()
    const organizationBefore = boardState.nodes.find(
      (node) => node.id === "organization-overview"
    )

    const next = buildWorkspaceBoardStateWithPersistedNodePosition({
      boardState,
      cardId: "fiscal-sponsorship",
      x: 384,
      y: 944,
    })

    expect(next).not.toBe(boardState)
    expect(
      next.nodes.find((node) => node.id === "fiscal-sponsorship")
    ).toMatchObject({
      x: 384,
      y: 944,
      positionMode: "manual",
    })
    expect(next.nodes.find((node) => node.id === "organization-overview")).toBe(
      organizationBefore
    )
  })
})
