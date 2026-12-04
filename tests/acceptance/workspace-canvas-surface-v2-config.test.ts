import { CANVAS_PARTICLE_KINDS, canvasParticleBodiesForKind } from "@/features/workspace-particles/lib/canvas-particle-kinds"
import { starterCards } from "@/features/workspace-particles/dashboard-widgets"
import { workspaceToolIdSchema } from "@/features/workspace-particles/lib/workspace-tool-contract"
import { projectCanvasParticle, particleBodyOf } from "@/lib/workspace-canvas/particle-placement"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { beforeEach, describe, expect, it, vi } from "vitest"

const ROOT = process.cwd()

const { logWorkspaceCanvasErrorMock } = vi.hoisted(() => ({
  logWorkspaceCanvasErrorMock: vi.fn(),
}))

vi.mock(
  "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/runtime/workspace-canvas-logger",
  () => ({
    logWorkspaceCanvasError: logWorkspaceCanvasErrorMock,
  })
)

const particleBodies = vi.hoisted(() => {
  const body = (name: string) => vi.fn((_props: { data: { source: unknown } }) => name)
  return {
    "workspace-particle": body("Native particle"),
    workspace: body("Board tool"),
    "workspace-person": body("Person"),
    dashboardDocument: body("Files viewer"),
    workspaceDashboard: body("Dashboard particle"),
  }
})

vi.mock("@/features/workspace-particles/client", () => ({
  ParticleNode: particleBodies["workspace-particle"],
  ParticleEdge: vi.fn(),
}))

vi.mock("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-node", () => ({
  WorkspaceBoardNode: particleBodies.workspace,
}))

vi.mock("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-person-node", () => ({
  WorkspaceCanvasPersonNode: particleBodies["workspace-person"],
}))

vi.mock("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-dashboard-document-node", () => ({
  WorkspaceDashboardDocumentNode: particleBodies.dashboardDocument,
}))

vi.mock("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-dashboard-particle", () => ({
  WorkspaceDashboardParticle: particleBodies.workspaceDashboard,
}))

vi.mock("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-person-relationship-edges", () => ({
  WORKSPACE_CANVAS_PERSON_RELATIONSHIP_EDGE_TYPE: "person-relationship",
  WorkspaceCanvasPersonRelationshipEdge: vi.fn(),
}))

describe("workspace canvas v2 config", () => {
  beforeEach(() => {
    logWorkspaceCanvasErrorMock.mockReset()
  })

  it("ignores empty React Flow onError calls", async () => {
    const { handleWorkspaceReactFlowError } =
      await import("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-surface-v2-config")

    handleWorkspaceReactFlowError(undefined, undefined)
    handleWorkspaceReactFlowError("", "   ")

    expect(logWorkspaceCanvasErrorMock).not.toHaveBeenCalled()
  })

  it("logs meaningful React Flow errors", async () => {
    const { handleWorkspaceReactFlowError } =
      await import("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-surface-v2-config")

    handleWorkspaceReactFlowError("002", "nodeTypes changed")

    expect(logWorkspaceCanvasErrorMock).toHaveBeenCalledWith(
      "reactflow_error",
      {
        errorCode: "002",
        message: "nodeTypes changed",
      }
    )
  })

  it("keeps board camera moves long enough for the cubic speed ramp", async () => {
    const {
      WORKSPACE_CANVAS_V2_ACCELERATOR_FOCUS_OPTIONS,
      WORKSPACE_CANVAS_V2_CARD_FOCUS_OPTIONS,
      WORKSPACE_CANVAS_V2_LAYOUT_FIT_OPTIONS,
      WORKSPACE_CANVAS_V2_TUTORIAL_SCENE_FIT_OPTIONS,
      WORKSPACE_CANVAS_V2_ZOOM_PUNCH_MS,
    } =
      await import("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-surface-v2-config")

    expect(WORKSPACE_CANVAS_V2_ZOOM_PUNCH_MS).toBe(420)
    expect(WORKSPACE_CANVAS_V2_CARD_FOCUS_OPTIONS.duration).toBe(460)
    expect(WORKSPACE_CANVAS_V2_ACCELERATOR_FOCUS_OPTIONS.duration).toBe(480)
    expect(WORKSPACE_CANVAS_V2_LAYOUT_FIT_OPTIONS.duration).toBe(520)
    expect(WORKSPACE_CANVAS_V2_TUTORIAL_SCENE_FIT_OPTIONS.duration).toBe(520)
  })

  it("uses one stable Particle renderer without changing placement props or feature bodies", async () => {
    const { WORKSPACE_CANVAS_V2_NODE_TYPES: nodeTypes } =
      await import("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-node-types")

    expect(Object.keys(nodeTypes)).toEqual(["particle"])

    const source = { id: "saved-source" }
    for (const [type, body] of Object.entries(particleBodies)) {
      const placement = {
        type,
        id: type === "workspaceDashboard" ? "dashboard-team" : "saved-placement",
        position: { x: 12, y: 34 },
        data: { source, particle: { type: "activity", data: { widget: { kind: "form" } } }, item: { fileType: "pdf" }, cardId: "programs" },
      }
      const node = projectCanvasParticle(placement)
      expect(node).toBeTruthy()
      if (!node) throw new Error("Expected registered placement")
      expect(node.type).toBe("particle")
      expect(node.id).toBe(placement.id)
      expect(projectCanvasParticle(placement)).toBe(node)
      expect(projectCanvasParticle(node)).toBe(node)
      expect(particleBodyOf(node)).toBe(type)
      const props = {
        type: node.type!,
        id: node.id,
        data: node.data,
        selected: true,
        selectable: true,
        draggable: true,
        dragging: true,
        deletable: false,
        dragHandle: ".placement-drag",
        isConnectable: true,
        positionAbsoluteX: 12,
        positionAbsoluteY: 34,
        width: 400,
        height: 192,
        zIndex: 3,
      }
      const output = renderToStaticMarkup(createElement(nodeTypes.particle, props))
      expect(body).toHaveBeenCalledTimes(1)
      expect(output).toBe(body.mock.results[0]?.value)
      expect(body.mock.calls[0]?.[0]).toEqual({ ...props, type })
      expect(body.mock.calls[0]?.[0].data.source).toBe(source)
    }
  })

  it("renders images from the shared graph and excludes former personal Files image viewers", () => {
    const position = { x: 0, y: 0 }
    const placements = [
      { type: "workspace-particle", data: { particle: { type: "activity", data: { widget: { kind: "image" } } } } },
      { type: "workspace-particle", data: { particle: { type: "activity", data: { widget: { kind: "document", format: "image" } } } } },
    ]
    for (const [index, placement] of placements.entries()) {
      const node = projectCanvasParticle({ ...placement, id: String(index), position })
      expect(node?.data.particleKind).toBe("image")
      expect(node?.type).toBe("particle")
    }
  })

  it("only renders kinds registered for the source body, including when a caller supplies its own React Flow type", () => {
    const base = { id: "saved", position: { x: 0, y: 0 } }
    expect(projectCanvasParticle({ ...base, type: "default", data: {} })).toBeNull()
    expect(projectCanvasParticle({ ...base, type: "particle", data: { particleBody: "default", particleKind: "image" } })).toBeNull()
    expect(projectCanvasParticle({ ...base, type: "workspace", data: { cardId: "image" } })).toBeNull()
    expect(projectCanvasParticle({ ...base, type: "workspace", data: { cardId: "calendar" } })).toBeNull()
    expect(projectCanvasParticle({ ...base, type: "workspace-particle", data: { particle: { type: "calendar", data: {} } } })).toBeNull()
    expect(projectCanvasParticle({ ...base, type: "workspace-particle", data: { particle: { type: "activity", data: { widget: { kind: "made-up" } } } } })).toBeNull()
    expect(projectCanvasParticle({ ...base, type: "workspaceDashboard", data: {} })).toBeNull()
  })

  it.each(["accelerator-step", "onboarding-guide", "workspace-ontology", "objectivePlanStep"])("rejects deleted %s placements", type => {
    const node = { id: "old", position: { x: 0, y: 0 }, type, data: {} }
    expect(projectCanvasParticle(node)).toBeNull()
  })

  it("projects every registered kind through all matching placement bodies", () => {
    const base = { id: "saved", position: { x: 0, y: 0 } }
    const seen = new Set<string>()
    function match(type: string, data: Record<string, unknown>, kind: string, id = base.id) {
      const node = projectCanvasParticle({ ...base, type, id, data })
      expect(node?.data.particleKind).toBe(kind)
      seen.add(kind + "/" + type)
    }
    function graph(type: string, data: Record<string, unknown>, kind = type) {
      match("workspace-particle", { particle: { type, data } }, kind)
    }
    graph("people", { presentation: "person" }, "person")
    for (const kind of ["data_view", "form", "notes", "document", "image"]) {
      graph("activity", { widget: { kind } }, kind)
    }
    graph("activity", { widget: { kind: "image_placeholder" } }, "image")
    for (const kind of ["module_note", "workspace_note"]) {
      graph("activity", { widget: { kind: "document", format: "md", source: { kind } } }, "notes")
    }
    for (const id of workspaceToolIdSchema.options) match("workspace", { cardId: id }, id)
    for (const { id } of starterCards) match("workspaceDashboard", {}, id, id)
    expect(projectCanvasParticle({ ...base, type: "dashboardDocument", data: { item: { fileType: "image" } } })).toBeNull()
    match("dashboardDocument", { item: { note: {} } }, "notes")
    match("dashboardDocument", { item: { fileType: "pdf" } }, "document")
    match("workspace-person", {}, "person")
    expect([...seen].sort()).toEqual(CANVAS_PARTICLE_KINDS.flatMap(kind =>
      canvasParticleBodiesForKind(kind).map(body => kind + "/" + body)
    ).sort())
  })

  it("keeps the sidebar action menu registered while its permissions change", async () => {
    const { createCanvasActionMenuRegistry } =
      await import("@/components/workspace/canvas-action-menu-registry")
    const registry = createCanvasActionMenuRegistry()
    const id = "saved-placement"
    const installed = { content: "Edit", onOpen: vi.fn() }
    const limited = { content: "View details", onOpen: vi.fn() }
    const mountedLater = { content: "Open", onOpen: vi.fn() }
    const observed: ReturnType<typeof registry.get>[] = []
    const stop = registry.subscribe(id, () => observed.push(registry.get(id)))
    const unrelated = vi.fn()
    const stopUnrelated = registry.subscribe("other-placement", unrelated)

    const first = registry.register(id, installed)
    first.update(limited)
    first.update(limited)
    expect(observed).toEqual([installed, limited])
    expect(registry.get(id)).toBe(limited)

    const second = registry.register(id, mountedLater)
    first.release()
    first.update(installed)
    expect(registry.get(id)).toBe(mountedLater)
    second.release()
    expect(observed).toEqual([installed, limited, mountedLater, undefined])

    const remounted = registry.register(id, installed)
    second.release()
    expect(registry.get(id)).toBe(installed)
    stop()
    remounted.release()
    expect(observed).toHaveLength(5)
    expect(unrelated).not.toHaveBeenCalled()
    stopUnrelated()
  })

  it("keeps React Flow nodeTypes and edgeTypes as module-level constants", () => {
    const nodeTypesSource = readFileSync(
      join(
        ROOT,
        "src/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-node-types.tsx"
      ),
      "utf8"
    )
    const viewSource = readFileSync(
      join(
        ROOT,
        "src/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-surface-v2-view.tsx"
      ),
      "utf8"
    )
    const bootstrapSource = readFileSync(
      join(
        ROOT,
        "src/components/workspace/workspace-reactflow-error-bootstrap.tsx"
      ),
      "utf8"
    )

    expect(nodeTypesSource).toContain(
      "export const WORKSPACE_CANVAS_V2_NODE_TYPES"
    )
    expect(nodeTypesSource).toContain(
      "export const WORKSPACE_CANVAS_V2_EDGE_TYPES"
    )
    expect(viewSource).toMatch(
      /const nodeTypes = useMemo\([^\n]*WORKSPACE_CANVAS_V2_NODE_TYPES[^\n]*, \[\]\)/
    )
    expect(viewSource).toContain(
      "const edgeTypes = useMemo(() => WORKSPACE_CANVAS_V2_EDGE_TYPES, [])"
    )
    expect(viewSource).toContain("nodeTypes={nodeTypes}")
    expect(viewSource).toContain("edgeTypes={edgeTypes}")
    expect(viewSource).toContain("ReactFlowProvider")
    expect(viewSource).toContain("<WorkspaceReactFlowErrorBootstrap")
    expect(bootstrapSource).toContain(
      "if (errorCode === REACT_FLOW_TYPES_WARNING_CODE) return"
    )
    expect(bootstrapSource).toContain("useLayoutEffect(() => {")
    expect(bootstrapSource).toContain(
      "store.setState({ onError: handleReactFlowError })"
    )
    expect(viewSource).toContain("frame={flowFrameContainer}")
    expect(bootstrapSource).not.toContain(
      "onErrorRef.current = onError\n  const handleReactFlowError"
    )
    expect(viewSource).not.toContain("store.setState")
    expect(viewSource).not.toContain("nodeTypes={{")
    expect(viewSource).not.toContain("edgeTypes={{")
  })
})
