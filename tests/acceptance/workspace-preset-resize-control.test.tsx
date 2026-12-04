import { ReactFlowProvider, type Node, type NodeProps, type ReactFlowInstance } from "@xyflow/react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { useWorkspacePlacementResize } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/use-workspace-placement-resize"
import { canvasResizeChoices, type ParticleSize } from "@/lib/workspace-canvas/particle-presets"
import { resolveGripPreset, resolvePresetDrag } from "@/lib/workspace-canvas/resolve-preset-drag"
import { WorkspaceBoardNode, type WorkspaceBoardNodeData } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-node"
import { WorkspaceDashboardParticle, type DashboardCardData } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-dashboard-particle"

vi.mock("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-node-card", () => ({ WorkspaceBoardCard: () => null }))
vi.mock("@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-node-connection-handles", () => ({ WorkspaceBoardNodeConnectionHandles: () => null }))
vi.mock("@/features/workspace-objectives/client", () => ({ WorkspaceObjectiveList: () => null }))

const scope = { organizationId: "org", userId: "user" }

describe("canvas resize grips", () => {
  it("snaps on a short first drag in either direction and can still reach a distant preset", () => {
    const choices = canvasResizeChoices("dashboard-team")
    const [small, medium, large, extraLarge] = choices
    expect(resolvePresetDrag(choices, medium, 0, 18)).toBe(large)
    expect(resolvePresetDrag(choices, large, 0, -18)).toBe(medium)
    expect(resolvePresetDrag(choices, small, -18, 0)).toBe(small)
    expect(resolvePresetDrag(choices, small, 470, 142)).toBe(extraLarge)
  })

  it("holds the current preset across jitter and clamps to the supported extremes", () => {
    const choices = canvasResizeChoices("dashboard-team")
    const [small, medium, large, extraLarge] = choices
    expect(resolveGripPreset(choices, medium, medium, 0, 12, 0.5)).toBe(large)
    expect(resolveGripPreset(choices, medium, large, 0, 8, 0.5)).toBe(large)
    expect(resolveGripPreset(choices, medium, large, 0, 2, 0.5)).toBe(medium)
    expect(resolveGripPreset(choices, medium, medium, -900, -300, 2)).toBe(small)
    expect(resolveGripPreset(choices, medium, medium, 900, 100, 2)).toBe(extraLarge)
  })

  it("resizes and returns peers through their own writer, keeping other owners fixed", () => {
    const owner = { x: 0, y: 0, size: "small" as ParticleSize }
    const neighbor = { x: 180, y: 0, size: "small" as ParticleSize }
    const nodes = [owner, neighbor].map((point, i) => ({
      id: String(i), position: point, width: 158, height: 158, data: {},
    }))
    const flow = { current: { getNodes: () => nodes, getInternalNode: () => undefined } as unknown as ReactFlowInstance }
    function arrange(placements: Parameters<typeof useWorkspacePlacementResize>[1], size: ParticleSize) {
      let output: ReturnType<ReturnType<typeof useWorkspacePlacementResize>["plan"]> = null
      function Harness() {
        output = useWorkspacePlacementResize(flow, placements).plan("0", size)
        return null
      }
      renderToStaticMarkup(<Harness />)
      return output as ReturnType<ReturnType<typeof useWorkspacePlacementResize>["plan"]>
    }
    expect(arrange(new Map([["0", owner]]), "medium")).toBeNull()
    const grown = arrange(new Map([["0", owner], ["1", neighbor]]), "medium")!.positions.get("1")!
    expect(grown).toMatchObject({ x: 360, y: 0, resizeReturn: { sourceId: "0" } })
    const shrunk = arrange(new Map([["0", { ...owner, size: "medium" }], ["1", { ...neighbor, ...grown }]]), "small")
    expect(shrunk?.positions.get("1")).toEqual({ x: 180, y: 0, resizeReturn: undefined })
  })

  it.each<DashboardCardData>([
    { title: "Team", members: [], scope },
    { title: "Objectives", scope },
    { title: "Activity", events: [], scope },
  ])("renders a grip for editable $title placements only", data => {
    const render = (selected?: boolean, onSize?: DashboardCardData["onSize"]) =>
      renderToStaticMarkup(<ReactFlowProvider><WorkspaceDashboardParticle data={{ ...data, onSize }} selected={selected} /></ReactFlowProvider>)
    expect(render(false, vi.fn())).toContain(`aria-label="Resize ${data.title}"`)
    expect(render(true)).not.toContain('role="slider"')
    expect(render(undefined, vi.fn())).not.toContain('role="slider"')
  })

  it("renders an Organization grip with its allowed sizes on the editable canvas", () => {
    function render(canEdit: boolean, presentationMode = false, canvasPreset?: WorkspaceBoardNodeData["canvasPreset"]) {
      const props = { id: "organization-overview", selected: true, data: {
        cardId: "organization-overview", size: "md", canEdit, presentationMode, canvasPreset,
      } } as NodeProps<Node<WorkspaceBoardNodeData>>
      return renderToStaticMarkup(<ReactFlowProvider><WorkspaceBoardNode {...props} /></ReactFlowProvider>)
    }
    expect(render(true, false, "large")).toContain('aria-valuemax="3"')
    expect(render(true, false, "large")).toContain('aria-valuetext="Large"')
    expect(render(true)).toContain('aria-valuemax="2"')
    expect(render(false)).not.toContain('role="slider"')
    expect(render(true, true)).not.toContain('role="slider"')
  })
})
