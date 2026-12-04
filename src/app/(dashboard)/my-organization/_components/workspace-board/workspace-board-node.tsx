"use client"

import type { Node as ReactFlowNode } from "@xyflow/react"
import { memo, useLayoutEffect, useRef, useState, useMemo } from "react"
import { type NodeProps } from "@xyflow/react"

import { useWorkspaceNodeInternalsSync } from "@/lib/workspace-canvas/node-internals-sync"
import { WorkspacePresetResizeControl } from "@/components/workspace/workspace-preset-resize-control"
import { boardCanvasPreset, boardCanvasResizeChoices } from "@/lib/workspace-canvas/particle-presets"
import { BOARD_ALLOWED_SIZES, BOARD_PARTICLE_SIZE_NAMES, resolveCardDimensions } from "@/lib/workspace-canvas/board-particle-size"
import { WorkspaceParticleCaption } from "@/components/workspace/workspace-node-frame"
import { WorkspaceBoardCanvasChrome } from "./workspace-board-canvas-header"
import { cn } from "@/lib/utils"
import { protectWorkspaceControlDrag } from "@/lib/workspace-canvas/control-drag-boundary"
import { WorkspaceOntologyBranchToggle } from "@/features/workspace-ontology"

import { resolveWorkspaceCardHeightModeClassName } from "./workspace-board-layout-config"
import { WORKSPACE_CARD_META } from "./workspace-board-copy"
import { WorkspaceBoardCard } from "./workspace-board-node-card"
import { WorkspaceBoardNodeConnectionHandles as ConnectionHandles } from "./workspace-board-node-connection-handles"

export { WorkspaceBoardCard } from "./workspace-board-node-card"
export type {
  WorkspaceBoardNodeData,
} from "./workspace-board-node-types"
import type { WorkspaceBoardNodeData } from "./workspace-board-node-types"

export const WorkspaceBoardNode = memo(function WorkspaceBoardNode({
  id,
  selected,
  data,
}: NodeProps<ReactFlowNode<WorkspaceBoardNodeData>>) {
  const organizationCorners = data.cardId === "organization-overview" && !data.presentationMode && !data.isCanvasFullscreen
  const externalTitle = !data.isCanvasFullscreen
  const [chromeHost, setChromeHost] = useState<HTMLDivElement | null>(null)
  const chrome = useMemo(() => organizationCorners || !externalTitle || data.presentationMode ? null : ({
    host: chromeHost, title: WORKSPACE_CARD_META[data.cardId].title, selected: Boolean(selected), remove: data.onReturnToLibrary,
  }), [organizationCorners, externalTitle, data.presentationMode, chromeHost, data.cardId, selected, data.onReturnToLibrary])
  const sizeChoices = useMemo(() => data.canvasPreset ? boardCanvasResizeChoices(data.cardId) : BOARD_ALLOWED_SIZES[data.cardId].map(value => ({
    value, label: BOARD_PARTICLE_SIZE_NAMES[value], ...resolveCardDimensions(value, data.cardId),
  })), [data.canvasPreset, data.cardId])
  const nodeRef = useRef<HTMLDivElement>(null)
  const lastReportedHeightRef = useRef<number | null>(null)
  useWorkspaceNodeInternalsSync(id, nodeRef)

  useLayoutEffect(() => {
    const element = nodeRef.current
    const onMeasuredHeightChange = data.onMeasuredHeightChange
    if (data.canvasPreset || !element || !onMeasuredHeightChange) return

    const reportHeight = () => {
      const nextHeight = Math.round(element.offsetHeight)
      if (lastReportedHeightRef.current === nextHeight) return
      lastReportedHeightRef.current = nextHeight
      onMeasuredHeightChange(data.size, nextHeight)
    }

    reportHeight()

    if (typeof ResizeObserver === "undefined") return

    const observer = new ResizeObserver(() => {
      reportHeight()
    })
    observer.observe(element)

    return () => observer.disconnect()
  }, [data.canvasPreset, data.onMeasuredHeightChange, data.size])

  return (
    <div
      ref={nodeRef}
      data-workspace-external-title={externalTitle || undefined}
      className={cn(
        "group/particle workspace-card-drag-handle relative min-h-0 w-full min-w-0 cursor-grab active:cursor-grabbing",
        data.canvasPreset ? "flex h-full flex-col" : resolveWorkspaceCardHeightModeClassName(data.cardId)
      )}
      onMouseDownCapture={protectWorkspaceControlDrag}
      onTouchStartCapture={protectWorkspaceControlDrag}
    >
      <div className={cn("relative min-h-0 w-full min-w-0", data.canvasPreset && "flex-1")}>
        <div ref={setChromeHost} className="pointer-events-none absolute inset-0" />
        <WorkspaceBoardCanvasChrome.Provider value={chrome}>
          <WorkspaceBoardCard data={data} organizationCanvasSelected={organizationCorners ? selected : undefined} />
        </WorkspaceBoardCanvasChrome.Provider>
        {data.canEdit && !data.presentationMode && !data.isCanvasFullscreen && (
          <WorkspacePresetResizeControl title={WORKSPACE_CARD_META[data.cardId].title} selected={Boolean(selected)}
            value={data.size} choices={sizeChoices} onPreview={data.onCanvasSizePreview && (size => data.onCanvasSizePreview?.(size && boardCanvasPreset(data.cardId, size)))} onChange={size => data.onSizeChange(data.cardId, size)} />
        )}
        <ConnectionHandles
          cardId={data.cardId}
          presentationMode={data.presentationMode}
        />
      </div>
      {externalTitle && <WorkspaceParticleCaption title={WORKSPACE_CARD_META[data.cardId].title} />}
      {data.ontologyRootControl ? (
        <div className="nodrag nopan flex justify-center pt-2.5">
          <WorkspaceOntologyBranchToggle
            label={WORKSPACE_CARD_META[data.cardId].title}
            control={data.ontologyRootControl}
          />
        </div>
      ) : null}
    </div>
  )
}, (previous, next) =>
  previous.id === next.id &&
  previous.data === next.data &&
  previous.selected === next.selected
)

WorkspaceBoardNode.displayName = "WorkspaceBoardNode"
