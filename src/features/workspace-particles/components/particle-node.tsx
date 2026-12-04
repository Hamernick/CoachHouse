"use client"

import type { MembershipResponsibility } from "../lib/particle-membership-responsibility"
import type { ParticleResponsibility } from "../lib/particle-responsibility"
import { ParticleAssignmentRail } from "./particle-assignment-rail"
import { particleAssignmentHeight, PARTICLE_CAPTION_HEIGHT } from "../lib/particle-assignment-geometry"
import { particleInspectionProps } from "./particle-surface"

import { WorkspaceParticleCaption } from "@/components/workspace/workspace-node-frame"
import { expandedCanvasPreset } from "../lib/particle-expansion"
import { resolvedParticleSize, type ParticleSize } from "../lib/particle-size"
import { WorkspaceConnectionHandle } from "@/components/workspace/workspace-connection-handle"

import type { Node as ReactFlowNode } from "@xyflow/react"
import { protectWorkspaceControlDrag } from "@/lib/workspace-canvas/control-drag-boundary"
import { memo, useEffect, useMemo, useState } from "react"
import { Position, useUpdateNodeInternals, type NodeProps } from "@xyflow/react"

import { PARTICLE_HANDLE_SIDES } from "../lib/particle-handle-geometry"
import { particleHandleId } from "../lib/particle-handle-ids"
import { getParticleHandles } from "../lib/particle-registry"
import type { Particle } from "../types"
import type { ParticleCardAction } from "../lib/particle-card-actions"
import { ParticleResizeControl } from "./particle-resize-control"
import { ParticleInspectionActions } from "./particle-inspection-actions"
import { ParticleCard } from "./particle-card"
import { ParticleMenuProvider } from "./particle-menu-overlay"

export type ParticleNodeData = {
  objectiveProgress?: import("../lib/particle-progress").ObjectiveProgress
  memberships?: MembershipResponsibility[]
  assignmentContext?: string
  assignment?: { retry?: (id: string, scope: MembershipResponsibility | undefined, value: ParticleResponsibility) => Promise<boolean>; saveMembership?: (id: string, scope: MembershipResponsibility, value: ParticleResponsibility) => Promise<boolean>; save: (particle: Particle) => Promise<boolean>; onDirtyChange: (id: string, dirty: boolean) => void }
  /** Personal animation reservation; never part of the persisted Particle. */
  inspectionTransition?: { width: number; height: number }
  expanded?: boolean
  onExpand?: (id: string) => boolean
  onCollapse?: () => void
  exiting?: boolean
  onUploadImage?: (id: string, files: File[]) => Promise<boolean>
  resize?: {
    begin: (id: string, size: { width: number; height: number }) => boolean
    preview: (id: string, size: { width: number; height: number }) => ParticleSize | null
    finish: (
      id: string,
      size: { width: number; height: number },
      cancel?: boolean
    ) => Promise<void>
  }
  particle: Particle
  menuCanEdit?: boolean
  canRemove?: boolean
  editable: boolean
  onOpen: (id: string, options?: { calendarEntryId?: string; view?: "details" | "share" }) => void
  onEdit: (particle: Particle) => void
  onAction?: (id: string, action: ParticleCardAction) => Promise<boolean>
}
// React Flow owns position/drag props. Keep that high-frequency state outside
// the card contents and handles, which only depend on these three values.
export const ParticleNode = memo(function ParticleNode({
  id,
  data,
  selected,
}: NodeProps<ReactFlowNode<ParticleNodeData>>) {
  return <ParticleNodeContent id={id} data={data} selected={selected} />
})

const ParticleNodeContent = memo(function ParticleNodeContent({
  id,
  data,
  selected,
}: Pick<
  NodeProps<ReactFlowNode<ParticleNodeData>>,
  "id" | "data" | "selected"
>) {
  const { particle } = data
  const displaySize = (data.expanded ? expandedCanvasPreset(particle) : undefined) ?? resolvedParticleSize(particle)
  const compactRail = displaySize === "small"
  const railHeight = particleAssignmentHeight(particle, Boolean(data.memberships))
  const [menuOpen, setMenuOpen] = useState(false)
  const menuState = useMemo(() => ({ open: menuOpen, setOpen: setMenuOpen }), [menuOpen])
  const updateInternals = useUpdateNodeInternals()
  const handles = getParticleHandles(particle)
  // React Flow observes card dimensions. Only changed handle IDs/order need
  // explicit measurement; position saves must not remeasure every card.
  const handleSignature = handles.outputs.join("|")
  useEffect(() => {
    updateInternals(id)
  }, [id, handleSignature, railHeight, updateInternals])
  useEffect(() => {
    if (data.expanded) document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"] [data-particle-collapse]`)?.focus({ preventScroll: true })
  }, [data.expanded, id])
  return (
    <ParticleMenuProvider value={menuState}><div className="group/placement grid h-full min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto]" data-particle-exiting={data.exiting || undefined} inert={data.exiting} aria-hidden={data.exiting || undefined}
      onContextMenu={(event) => {
        const target = event.target
        if (!(target instanceof Element) || !event.currentTarget.contains(target) || event.defaultPrevented) return
        if (target.closest('input:not([readonly]), textarea:not([readonly]), a, [contenteditable="true"], [role="menu"], [role="dialog"], [data-particle-assignment-rail]')) return
        if (target.closest("button") && !(particle.type === "activity" && particle.data.widget?.kind === "data_view")) return
        event.preventDefault()
        event.stopPropagation()
        setMenuOpen(true)
      }}
    ><div
        className="group/particle-node workspace-card-drag-handle relative min-h-0 min-w-0 cursor-grab active:cursor-grabbing motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:zoom-in-95 motion-safe:duration-300 motion-safe:ease-out"
      inert={data.exiting}
      aria-hidden={data.exiting || undefined}
      onMouseDownCapture={protectWorkspaceControlDrag}
      onTouchStartCapture={protectWorkspaceControlDrag}
      onKeyDown={(event) => {
        if (event.key === "Escape" && data.expanded && !event.defaultPrevented && !(event.target instanceof Element && event.target.closest('[role="menu"], [role="dialog"], input, textarea, select'))) {
          event.preventDefault()
          event.stopPropagation()
          data.onCollapse?.()
        }
      }}
      data-assignment-footer={railHeight > 0 || undefined}
      data-particle-expanded={data.expanded || undefined}
      data-particle-size={displaySize}
      {...particleInspectionProps(particle)}

    >
      <ParticleCard canvasCaption data={data.expanded ? { ...data, editable: false, menuCanEdit: false, canRemove: false } : data} selected={selected} headerAction={data.onExpand && <ParticleInspectionActions data={data} />} />
      {!data.expanded && data.editable && !particle.locked && data.resize && <ParticleResizeControl id={id} data={data} selected={selected} />}
      {PARTICLE_HANDLE_SIDES.map((side) => (
        <WorkspaceConnectionHandle
          key={`in-${side}`}
          id={particleHandleId("in", side)}
          type="target"
          position={side}
          isConnectable={data.editable}
          aria-label="Connect to this Particle"
          title="Connect to this Particle"
        />
      ))}
      {PARTICLE_HANDLE_SIDES.flatMap((side) =>
        handles.outputs.map((handle, index) => (
          <WorkspaceConnectionHandle
            key={`${handle}-${side}`}
            id={particleHandleId(handle, side)}
            type="source"
            position={side}
            isConnectable={data.editable}
            aria-label={
              handle.startsWith("outcome:") && particle.type === "decision"
                ? `Connect outcome: ${particle.data.outcomes.find((item) => `outcome:${item.id}` === handle)?.label ?? handle}`
                : "Connect dependency"
            }
            title={
              handle.startsWith("outcome:") && particle.type === "decision"
                ? particle.data.outcomes.find(
                    (item) => `outcome:${item.id}` === handle
                  )?.label
                : "Connect dependency"
            }
            style={{
              [side === Position.Left || side === Position.Right
                ? "top"
                : "left"]:
                `${((index + 1) / (handles.outputs.length + 1)) * 100}%`,
            }}
          />
        ))
      )}
    </div>
      <div className="workspace-card-drag-handle grid min-w-0 cursor-grab items-center" style={{ minHeight: PARTICLE_CAPTION_HEIGHT }}>
        <WorkspaceParticleCaption title={particle.title}
          leadingControl={railHeight > 0 && <ParticleAssignmentRail data={data} selected={selected} compact={compactRail} />} />
      </div>
    </div></ParticleMenuProvider>
  )
})
