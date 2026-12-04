import { canvasDefaultPreset, canvasPresetDimensions, type PERSON_CANVAS_PRESETS } from "@/lib/workspace-canvas/particle-presets"
import { PERSON_PARTICLE_DIMENSIONS as WORKSPACE_CANVAS_PERSON_NODE_SIZE } from "@/lib/workspace-canvas/particle-projection-size"
import type { CanvasResizeDisplacement } from "@/lib/workspace-canvas/resize-displacement"
import type { Node } from "@xyflow/react"

import type { OrgPersonWithImage } from "@/components/people/supporters-showcase"

export { WORKSPACE_CANVAS_PERSON_NODE_SIZE }

export type WorkspaceCanvasPersonPlacement = {
  personId: string
  size?: (typeof PERSON_CANVAS_PRESETS)[number]
  onSize?: (personId: string, size: (typeof PERSON_CANVAS_PRESETS)[number]) => void
  onSizePreview?: (personId: string, size: (typeof PERSON_CANVAS_PRESETS)[number] | null) => boolean | undefined
  resizeReturn?: CanvasResizeDisplacement
  locked?: boolean
  x: number
  y: number
}

export function buildWorkspacePeopleDropPlacements(
  personIds: string[],
  center: { x: number; y: number }
): WorkspaceCanvasPersonPlacement[] {
  const columns = Math.ceil(Math.sqrt(personIds.length))
  return personIds.map((personId, index) => ({
    personId,
    x: Math.round(
      center.x - WORKSPACE_CANVAS_PERSON_NODE_SIZE.width / 2 +
      (index % columns) * (WORKSPACE_CANVAS_PERSON_NODE_SIZE.width + 24)
    ),
    y: Math.round(
      center.y - WORKSPACE_CANVAS_PERSON_NODE_SIZE.height / 2 +
      Math.floor(index / columns) * (WORKSPACE_CANVAS_PERSON_NODE_SIZE.height + 24)
    ),
  }))
}

/** Relationship layouts are authored in default-size cells. Expand only the occupied
 * axes for a mixed-size selection, keeping each card centered in its cell. */
export function fitWorkspacePersonPlacementSizes(placements: WorkspaceCanvasPersonPlacement[], existing: WorkspaceCanvasPersonPlacement[], center: { x: number; y: number }) {
  const sizes = new Map(existing.map(person => [person.personId, person.size]))
  const base = WORKSPACE_CANVAS_PERSON_NODE_SIZE
  const cards = placements.map(placement => {
    const size = sizes.get(placement.personId) ?? canvasDefaultPreset("person")
    return { placement, size, dimensions: canvasPresetDimensions(size) }
  })
  if (cards.every(card => card.dimensions.width === base.width && card.dimensions.height === base.height)) return placements
  const scaleX = Math.max(...cards.map(card => card.dimensions.width)) / base.width
  const scaleY = Math.max(...cards.map(card => card.dimensions.height)) / base.height
  return cards.map(({ placement, size, dimensions }) => ({
    ...placement, size,
    x: Math.round(center.x + (placement.x + base.width / 2 - center.x) * scaleX - dimensions.width / 2),
    y: Math.round(center.y + (placement.y + base.height / 2 - center.y) * scaleY - dimensions.height / 2),
  }))
}

export type WorkspaceCanvasPersonNodePerson = {
  id: string
  name: string
  title?: string | null
  email?: string | null
  image?: string | null
  category: OrgPersonWithImage["category"]
}

export type WorkspaceCanvasPersonNodeData = {
  kind: "workspace-person"
  size?: (typeof PERSON_CANVAS_PRESETS)[number]
  onSize?: WorkspaceCanvasPersonPlacement["onSize"]
  onSizePreview?: WorkspaceCanvasPersonPlacement["onSizePreview"]
  person: WorkspaceCanvasPersonNodePerson
  canEdit: boolean
  onRemove: (personId: string) => void
}

export type WorkspaceCanvasPersonNode = Node<WorkspaceCanvasPersonNodeData>

export function getWorkspaceCanvasPersonNodeId(personId: string) {
  return `workspace-person:${personId}`
}

export function isWorkspaceCanvasPersonNodeData(
  value: unknown
): value is WorkspaceCanvasPersonNodeData {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    value.kind === "workspace-person"
  )
}

function resolveWorkspaceCanvasPersonImage(person: OrgPersonWithImage) {
  return person.displayImage ?? person.image ?? null
}

export function toWorkspaceCanvasPersonNodePerson(
  person: OrgPersonWithImage
): WorkspaceCanvasPersonNodePerson {
  return {
    id: person.id,
    name: person.name,
    title: person.title ?? null,
    email: person.email ?? null,
    image: resolveWorkspaceCanvasPersonImage(person),
    category: person.category,
  }
}

export function buildWorkspaceCanvasPersonNode({
  placement,
  person,
  canEdit,
  onRemove,
}: {
  placement: WorkspaceCanvasPersonPlacement
  person: OrgPersonWithImage
  canEdit: boolean
  onRemove: (personId: string) => void
}): WorkspaceCanvasPersonNode {
  const size = placement.size ?? canvasDefaultPreset("person")
  const dimensions = canvasPresetDimensions(size)
  return {
    id: getWorkspaceCanvasPersonNodeId(placement.personId),
    type: "workspace-person",
    position: { x: placement.x, y: placement.y },
    zIndex: 8,
    draggable: canEdit && !placement.locked,
    selectable: canEdit,
    dragHandle: ".workspace-person-node-drag-handle",
    ...dimensions,
    style: dimensions,
    data: {
      kind: "workspace-person",
      size,
      onSize: canEdit && !placement.locked ? placement.onSize : undefined,
      onSizePreview: canEdit && !placement.locked ? placement.onSizePreview : undefined,
      person: toWorkspaceCanvasPersonNodePerson(person),
      canEdit,
      onRemove,
    },
  }
}
