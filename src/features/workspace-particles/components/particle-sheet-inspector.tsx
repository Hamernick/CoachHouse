"use client"

import { useCallback, useLayoutEffect, useState } from "react"
import XIcon from "lucide-react/dist/esm/icons/x"
import { InlineEdit, InlineEditStatusContext } from "@/components/ui/inline-edit"
import { ParticleButton } from "@/components/ui/particle-ui"
import { useWorkspaceEditorStatus } from "@/components/workspace/workspace-editor-status"
import { WorkspaceDataViewsPanel } from "@/features/workspace-data-views"
import type { Particle } from "../types"
import { ParticleEditorHeader } from "./particle-editor-header"

type Props = {
  particle: Particle
  viewId: string
  canvasId?: string
  editable: boolean
  pending: boolean
  onSave: (particle: Particle) => Promise<boolean>
  onClose: () => void
  onDirtyChange: (dirty: boolean) => void
}

export function ParticleSheetInspector({ particle, viewId, canvasId, editable, pending, onSave, onClose, onDirtyChange }: Props) {
  const [titleDirty, setTitleDirty] = useState(false)
  const [sheetDirty, setSheetDirty] = useState(false)
  const reportTitle = useCallback((_id: string, dirty: boolean) => setTitleDirty(dirty), [])
  useLayoutEffect(() => {
    onDirtyChange(titleDirty || sheetDirty)
    return () => onDirtyChange(false)
  }, [onDirtyChange, titleDirty, sheetDirty])
  useWorkspaceEditorStatus({ label: "Sheet title", dirty: titleDirty, pending: titleDirty && pending })

  async function rename(title: string) {
    if (!title) throw new Error("Enter a sheet title.")
    if (!editable || pending || !await onSave({ ...particle, title })) {
      throw new Error("Could not save the sheet title. Your edit is still here.")
    }
  }

  return <section className="flex h-full min-h-0 min-w-0 flex-col bg-background">
    <ParticleEditorHeader
      title={particle.title}
      titleEditor={(editable || titleDirty) && <InlineEditStatusContext.Provider value={reportTitle}>
        <InlineEdit label="sheet title" value={particle.title} placeholder="Sheet title" maxLength={240}
          className="text-base font-medium sm:text-sm" disabled={!editable || pending} onSave={rename} />
      </InlineEditStatusContext.Provider>}
      actions={<ParticleButton color="secondary" uniform variant="ghost" size="lg" aria-label="Close data view" onClick={onClose}><XIcon aria-hidden /></ParticleButton>}
    />
    <WorkspaceDataViewsPanel fillWindow canvasId={canvasId} organizationId={particle.workspaceId}
      viewId={viewId} showTitle={false} editable={editable} onDirtyChange={setSheetDirty} />
  </section>
}
