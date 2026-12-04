"use client"

import { SavedParticleEmailDraft } from "@/features/workspace-particles/client"
import { documentParticleKind } from "@/lib/workspace-canvas/particle-placement"
import { WORKSPACE_PARTICLE_CHROME } from "@/components/workspace/workspace-particle-chrome"
import { useContext, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react"
import { canvasResizeChoices, type ParticleSize } from "@/lib/workspace-canvas/particle-presets"
import { WorkspacePresetResizeControl } from "@/components/workspace/workspace-preset-resize-control"
import { CanvasCornerActions } from "@/components/workspace/canvas-corner-actions"
import { ParticleChatDestination } from "@/components/workspace/work-composer-context"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { toast } from "@/lib/toast"
import { WorkspaceParticleCaption } from "@/components/workspace/workspace-node-frame"
import { OrganizationNarrativeContent } from "@/components/organization/org-profile-card/organization-narrative-content"
import { WorkspaceFileTable } from "@/components/workspace/workspace-file-table"
import type { LibraryItem } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"

const loading = () => <p role="status" className="m-auto text-sm text-muted-foreground">Opening document…</p>
const FilePreview = dynamic(() => import("@/components/organization/org-profile-card/tabs/documents-tab/components/document-preview-dialog").then(module => module.DocumentPreviewContent), { loading })
const NoteEditor = dynamic(() => import("@/features/workspace-particles/client").then(module => module.NotesEditor), { loading })

export type DashboardDocumentNodeData = {
  item: LibraryItem
  size: ParticleSize
  onSize?: (size: ParticleSize) => void
  onSizePreview?: (size: ParticleSize | null) => boolean | undefined
  organizationId: string
  editable: boolean
  onClose: () => void
}

function DocumentActions({ item, selected, onClose }: {
  item: LibraryItem; selected: boolean; onClose: () => void
}) {
  const [open, setOpen] = useState(false)
  const destination = useContext(ParticleChatDestination)
  return <CanvasCornerActions title={item.name} selected={selected} open={open} setOpen={setOpen}
    onAddToChat={() => {
      if (!destination?.current) return toast.error("Chat is unavailable in this workspace.")
      const problem = destination.current({ groupTitle: item.name, particles: [], widgets: [item.name] })
      if (problem) toast.error(problem)
    }}>
    <DropdownMenuItem onSelect={onClose}>Close viewer</DropdownMenuItem>
  </CanvasCornerActions>
}

export function WorkspaceDashboardDocumentNode({ data, selected }: NodeProps<Node<DashboardDocumentNodeData>>) {
  const { item, organizationId, editable, onClose } = data
  const closeRequest = useRef<(() => void) | null>(null)
  const close = () => (closeRequest.current ?? onClose)()
  const section = item.row?.source === "roadmap" && !item.row.section.driveSource ? item.row.section : undefined
  return <div className="group/particle dashboard-document-drag flex h-full w-full min-w-0 flex-col cursor-grab active:cursor-grabbing"><article aria-label={item.name} className={`${WORKSPACE_PARTICLE_CHROME.corner} ${WORKSPACE_PARTICLE_CHROME.flush} relative flex min-h-0 w-full min-w-0 flex-1 flex-col border bg-card text-card-foreground shadow-sm`}>
    <Handle id="in" type="target" position={Position.Left} isConnectable={false} className="opacity-0" />
    {data.onSize && <WorkspacePresetResizeControl title={item.name} selected={Boolean(selected)}
      value={data.size} choices={canvasResizeChoices(documentParticleKind(item))} onChange={data.onSize} onPreview={data.onSizePreview} />}
    <DocumentActions item={item} selected={selected} onClose={close} />
    <div className={`${WORKSPACE_PARTICLE_CHROME.insetCorner} nodrag nopan nowheel @container flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden`}>
      {section && documentParticleKind(item) === "email" ? <div className="min-h-0 overflow-auto overscroll-contain">
        <SavedParticleEmailDraft title={section.title} html={section.content ?? ""} recipients={section.emailRecipients} />
      </div> : item.note ? <NoteEditor initialNote={item.note} organizationId={organizationId} editable={editable} onClose={onClose}
        closeRequestRef={closeRequest} embedded /> : item.previewPath ?
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-1 @[300px]:p-2">
          <FilePreview key={item.id} item={item} organizationId={organizationId} fullScreen embedded />
        </div> : section ? <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-2 @[300px]:p-4">
          {section.content && <OrganizationNarrativeContent value={section.content} />}
          {section.budgetRows && section.budgetRows.length > 0 && <WorkspaceFileTable compact title={item.name} rows={[
            ["Category", "Description", "Cost type", "Unit", "Units", "Cost per unit", "Total cost"],
            ...section.budgetRows.map(row => [row.category, row.description, row.costType, row.unit, row.units, row.costPerUnit, row.totalCost]),
          ]} />}
          {!section.content?.trim() && !section.budgetRows?.length && <p className="text-sm text-muted-foreground">This document is empty.</p>}
        </div> : <div className="flex min-h-0 flex-1 flex-col items-start gap-3 overflow-auto p-4">
          <p className="whitespace-pre-wrap break-words text-sm">{item.contentPreview || "Preview unavailable."}</p>
        </div>}
    </div>
  </article><header tabIndex={-1} className="shrink-0 outline-none"><WorkspaceParticleCaption title={item.name} /></header></div>
}
