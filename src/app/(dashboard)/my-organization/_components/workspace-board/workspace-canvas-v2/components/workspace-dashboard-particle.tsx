"use client"

import { useContext, useState } from "react"
import { CanvasCornerActions } from "@/components/workspace/canvas-corner-actions"
import { ParticleChatDestination } from "@/components/workspace/work-composer-context"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { ParticleSizeMenu } from "@/features/workspace-particles/components/particle-size-menu"
import { canvasDefaultPreset, canvasResizeChoices, canvasSupportedPresets, type ParticleSize } from "@/lib/workspace-canvas/particle-presets"
import { cn } from "@/lib/utils"
import { toast } from "@/lib/toast"
import { WorkspacePresetResizeControl } from "@/components/workspace/workspace-preset-resize-control"
import { WorkspaceNodeFrameRoot, WorkspaceParticleCaption } from "@/components/workspace/workspace-node-frame"
import { WORKSPACE_PARTICLE_CHROME } from "@/components/workspace/workspace-particle-chrome"
import { Handle, Position } from "@xyflow/react"
import type { useWorkspaceFileLibrary } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-workspace-file-library"
import type { LibraryItem } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import { WorkspaceObjectiveList } from "@/features/workspace-objectives/client"
import { starterCards, type DashboardFilesSize } from "@/features/workspace-particles/dashboard-widgets"
import { DashboardFiles } from "./workspace-dashboard-files"
import { DashboardTeam, type DashboardTeamMember } from "./workspace-dashboard-team"

const sizeOptions = new Map(starterCards.map(({ title, id }) => [title, {
  defaultSize: canvasDefaultPreset(id), sizes: canvasSupportedPresets(id), choices: canvasResizeChoices(id),
}]))

type Scope = { organizationId: string; userId: string; workspaceCanvasId?: string }
export type DashboardCardData = {
  scope: Scope
  onRemove?: () => void
  widgetSize?: ParticleSize
  onSizePreview?: (size: ParticleSize | null) => boolean | undefined
  onSize?: (size: ParticleSize) => void
} & (
  | { title: "Team"; members: DashboardTeamMember[] }
  | { title: "Objectives" }
  | { title: "Activity"; events: { id: string; title: string; timestamp: string }[] }
  | { title: "Files"; size?: DashboardFilesSize; density?: DashboardFilesSize; onDensityChange?: (size: DashboardFilesSize) => void; library?: ReturnType<typeof useWorkspaceFileLibrary>; onOpen?: (item: LibraryItem, trigger?: HTMLButtonElement) => void }
)

function Content({ data, canvas }: { data: DashboardCardData; canvas: boolean }) {
  const size = canvas ? data.widgetSize ?? sizeOptions.get(data.title)!.defaultSize : undefined
  if (data.title === "Files") return <DashboardFiles density={data.density} onDensityChange={canvas ? data.onDensityChange : undefined} size={data.size} scope={data.scope} library={data.library} onOpen={canvas ? data.onOpen : undefined} />
  if (data.title === "Team" && data.members.length) return <DashboardTeam members={data.members} size={size} />
  if (data.title === "Objectives") return <WorkspaceObjectiveList canvasSize={size} />
  if (data.title === "Activity" && data.events.length) return <ul className="grid min-w-0 gap-2">
    {data.events.slice(0,3).map(event => <li key={event.id} className={cn("flex min-w-0 gap-x-2", size === "small" ? "flex-col" : "items-baseline justify-between")}>
      <span className={canvas ? "min-w-0 [overflow-wrap:anywhere]" : "truncate"} title={event.title}>{event.title}</span>
      <time dateTime={event.timestamp} title={new Date(event.timestamp).toLocaleString()} className="shrink-0 text-xs text-muted-foreground">
        {new Date(event.timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</time></li>)}</ul>
  return <p className="text-muted-foreground">{{ Team: "No team members yet", Activity: "No recent activity" }[data.title]}</p>
}

export function WorkspaceDashboardParticle({ data, selected }: { data: DashboardCardData; selected?: boolean }) {
  const { defaultSize, sizes, choices } = sizeOptions.get(data.title)!
  const canvas = selected !== undefined
  const size = data.widgetSize ?? defaultSize
  const short = canvas && (size === "small" || size === "medium")
  const [menuOpen, setMenuOpen] = useState(false)
  const destination = useContext(ParticleChatDestination)
  const addToChat = () => {
    if (!destination?.current) return toast.error("Chat is unavailable in this workspace.")
    const widgets = data.title === "Team" ? data.members.map(member => member.name)
      : data.title === "Activity" ? data.events.map(event => event.title) : [data.title]
    const problem = destination.current({ groupTitle: data.title, particles: [], widgets })
    if (problem) toast.error(problem)
  }
  const Frame = canvas ? WorkspaceNodeFrameRoot : "article"
  return <div className="relative flex h-full min-h-0 flex-col"><Frame aria-label={data.title} data-dashboard-particle={data.title}
    className={cn("group/particle group/dashboard-particle relative flex min-h-0 min-w-0 flex-1 flex-col text-sm text-card-foreground",
      canvas ? WORKSPACE_PARTICLE_CHROME.root : "rounded-2xl border bg-card shadow-sm",
      "gap-3", canvas ? (short ? "p-[11px]" : "p-4") : data.title === "Objectives" ? "p-2" : data.title === "Activity" ? "p-5" : "p-3")} data-selected={selected}>
    {canvas && <CanvasCornerActions title={data.title} selected={Boolean(selected)}
      open={menuOpen} setOpen={setMenuOpen} onAddToChat={addToChat}>
      {data.onSize && <ParticleSizeMenu sizes={sizes} value={data.widgetSize ?? defaultSize}
        onSelect={data.onSize} />}
      {data.onRemove && <DropdownMenuItem onSelect={data.onRemove}>Remove from canvas</DropdownMenuItem>}
    </CanvasCornerActions>}
    {!canvas && <h3 className="text-base font-semibold">{data.title}</h3>}
    {canvas && data.title !== "Files" && data.title !== "Objectives" ?
      <div className="nowheel flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain" role="region" tabIndex={0} aria-label={`${data.title} content`}>
        <Content data={data} canvas={canvas} />
      </div> : <Content data={data} canvas={canvas} />}
    {canvas && data.onSize && (
      <WorkspacePresetResizeControl title={data.title} selected={Boolean(selected)} choices={choices}
        value={data.widgetSize ?? defaultSize} onChange={data.onSize} onPreview={data.onSizePreview} />
    )}
    {canvas && data.title === "Files" && <Handle id="files-out" type="source" position={Position.Right} isConnectable={false} style={{ opacity: 0, pointerEvents: "none" }} />}
  </Frame>{canvas && <WorkspaceParticleCaption title={data.title} className="absolute inset-x-0 top-full" />}</div>
}
