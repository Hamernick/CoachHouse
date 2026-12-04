"use client"

import BuildingIcon from "lucide-react/dist/esm/icons/building-2"
import ActivityIcon from "lucide-react/dist/esm/icons/list-checks"
import HeartHandshakeIcon from "lucide-react/dist/esm/icons/heart-handshake"

import { canvasPresetDimensions } from "@/lib/workspace-canvas/particle-presets"
import { isRemovedWorkspaceCard } from "@/lib/workspace-card-policy"
import { workspaceToolIdSchema } from "@/features/workspace-particles/client"
import { WORKSPACE_CARD_META } from "../../workspace-board-copy"
import type {
  ParticleLibraryTool,
  WorkspaceToolId,
} from "@/features/workspace-particles/client"
import { WorkspaceBoardCard } from "../../workspace-board-node-card"
import type { WorkspaceBoardNodeData } from "../../workspace-board-node-types"
import type { PlaceWorkspaceTool } from "../../workspace-board-tool-placement"

const TOOLS = workspaceToolIdSchema.options.filter(id => !isRemovedWorkspaceCard(id)).map(id => ({
  id,
  title: WORKSPACE_CARD_META[id].title,
  subtitle: WORKSPACE_CARD_META[id].subtitle,
}))

export function buildWorkspaceToolLibrary({
  workspaceId,
  cardData,
  hiddenIds,
  onPlace,
}: {
  workspaceId: string
  cardData: Record<WorkspaceToolId, WorkspaceBoardNodeData>
  hiddenIds: readonly string[]
  onPlace: PlaceWorkspaceTool
}): ParticleLibraryTool[] {
  return TOOLS.map((entry) => {
    const data = cardData[entry.id]
    return {
      ...entry,
      icon:
        entry.id === "organization-overview" ? (
          <BuildingIcon />
        ) : entry.id === "fiscal-sponsorship" ? (
          <HeartHandshakeIcon />
        ) : (
          <ActivityIcon />
        ),
      visible: !hiddenIds.includes(entry.id),
      // Same renderer and data as the canvas. The library's inert wrapper owns
      // interaction; never replay a canvas action request in a preview.
      preview: (
        <div style={data.canvasPreset ? canvasPresetDimensions(data.canvasPreset) : undefined}>
          <WorkspaceBoardCard
            data={{
              ...data,
              canEdit: false,
              ontologyActionRequest: null,
              ontologyRootControl: undefined,
              organizationMapButtonCallout: null,
              tutorialStepId: null,
              onReturnToLibrary: undefined,
            }}
          />
        </div>
      ),
      drag: { kind: "tool", workspaceId, id: entry.id },
      onPlace: (visible) => onPlace(entry.id, visible),
    }
  })
}
