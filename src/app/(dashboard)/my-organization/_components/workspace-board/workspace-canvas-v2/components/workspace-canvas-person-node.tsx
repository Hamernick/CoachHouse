"use client"

import { WORKSPACE_PARTICLE_CHROME } from "@/components/workspace/workspace-particle-chrome"
import type { Node as ReactFlowNode } from "@xyflow/react"
import { memo, useContext, useState } from "react"
import { PARTICLE_SIZES, PERSON_CANVAS_PRESETS } from "@/lib/workspace-canvas/particle-presets"
import { WorkspacePresetResizeControl } from "@/components/workspace/workspace-preset-resize-control"
import { CanvasCornerActions } from "@/components/workspace/canvas-corner-actions"
import { WorkspaceParticleCaption } from "@/components/workspace/workspace-node-frame"
import { ParticleChatDestination } from "@/components/workspace/work-composer-context"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { toast } from "@/lib/toast"
import { Handle, Position, type NodeProps } from "@xyflow/react"

import { PersonPopover } from "@/components/people/person-popover"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { PERSON_CATEGORY_META } from "@/lib/people/categories"
import { cn } from "@/lib/utils"

import type { WorkspaceCanvasPersonNodeData } from "./workspace-canvas-surface-v2-helpers"

const sizeChoices = PERSON_CANVAS_PRESETS.map(value => ({ value, ...PARTICLE_SIZES[value] }))

function getInitials(name?: string | null) {
  if (!name?.trim()) return "?"
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase()
}

export const WorkspaceCanvasPersonNode = memo(
  function WorkspaceCanvasPersonNode({
    data, selected,
  }: NodeProps<ReactFlowNode<WorkspaceCanvasPersonNodeData>>) {
    const { person, canEdit, onRemove } = data
    const [open, setOpen] = useState(false)
    const destination = useContext(ParticleChatDestination)
    const isSupporter = person.category === "supporters"
    const categoryMeta = PERSON_CATEGORY_META[person.category]

    return (
      <div className="group/particle relative flex h-full w-full min-w-0 flex-col">
      <div
        className={cn(WORKSPACE_PARTICLE_CHROME.corner, "border-border/70 bg-card/95 relative flex min-h-0 w-full flex-1 items-center border p-2 shadow-none backdrop-blur")}
        data-workspace-canvas-person-node="true"
        data-person-id={person.id}
      >
        <div className={cn("workspace-person-node-drag-handle flex h-full min-w-0 flex-1 cursor-grab items-center gap-3 rounded-xl px-3 active:cursor-grabbing", data.size !== "medium" && "flex-col justify-center text-center")}>
          <PersonPopover name={person.name} image={person.image} subtitle={person.title} presenceKey={`contact:${person.id}`}>
            <Button type="button" variant="ghost" size="icon" className="nodrag nopan size-10 shrink-0 rounded-full p-0" aria-label={person.name}>
            <Avatar presenceKey={`contact:${person.id}`}
              className={cn(
                "border-border/70 bg-muted/70 size-10 border shadow-xs",
                isSupporter && "rounded-xl"
              )}
            >
              <AvatarImage
                src={person.image ?? undefined}
                alt={person.name}
                className={cn(isSupporter && "object-contain p-1.5")}
              />
              <AvatarFallback
                className={cn(
                  "text-xs font-semibold",
                  isSupporter && "rounded-xl"
                )}
              >
                {getInitials(person.name)}
              </AvatarFallback>
            </Avatar>
            </Button>
          </PersonPopover>
          <div className="nowheel min-h-0 min-w-0 max-h-full max-w-full overflow-y-auto overscroll-contain">
            <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
              {person.title || categoryMeta.label}
            </p>
          </div>
        </div>
        <span
          className={cn(
            "pointer-events-none absolute top-1/2 left-2 h-8 w-1 -translate-y-1/2 rounded-full",
            categoryMeta.stripClass
          )}
          aria-hidden
        />
        {data.size && data.onSize && <WorkspacePresetResizeControl title={person.name} selected={Boolean(selected)}
          value={data.size} choices={sizeChoices} onPreview={size => data.onSizePreview?.(person.id, size)} onChange={size => data.onSize?.(person.id, size)} />}
        <CanvasCornerActions title={person.name} selected={Boolean(selected)} open={open} setOpen={setOpen}
          onAddToChat={() => {
            if (!destination?.current) return toast.error("Chat is unavailable in this workspace.")
            const problem = destination.current({ groupTitle: person.name, particles: [], widgets: [person.name, person.title || categoryMeta.label] })
            if (problem) toast.error(problem)
          }}>
          {canEdit && <DropdownMenuItem onSelect={() => onRemove(person.id)}>Remove from canvas</DropdownMenuItem>}
        </CanvasCornerActions>
        <Handle
          type="target"
          position={Position.Top}
          className="!border-transparent !bg-transparent opacity-0"
        />
        <Handle
          type="source"
          position={Position.Bottom}
          className="!border-transparent !bg-transparent opacity-0"
        />
      </div>
      <WorkspaceParticleCaption title={person.name} />
      </div>
    )
  }
)
