"use client"

import { useCallback, useContext } from "react"
import { WorkspaceDataViewPreview } from "@/features/workspace-data-views"
import { DataViewFileLibraryScopeContext } from "@/features/workspace-data-views/client"
import type { RegisterWorkspaceSpreadsheetDrop } from "@/lib/workspace/spreadsheet-file"
import { ParticleLibraryDragContext } from "./particle-library-drag-context"

export function ParticleTablePreview({ organizationId, viewId, editable }: {
  organizationId: string
  viewId: string
  editable: boolean
}) {
  const register = useContext(ParticleLibraryDragContext)?.registerDropTarget
  const scope = useContext(DataViewFileLibraryScopeContext)
  const actorId = scope?.organizationId === organizationId ? scope.userId : undefined
  const registerFileDrop = useCallback<RegisterWorkspaceSpreadsheetDrop>((element, receive) => register?.(element,
    item => item.spreadsheet ? receive(item.spreadsheet) : false,
    item => item.spreadsheet?.organizationId === organizationId && item.spreadsheet.userId === actorId
  ), [actorId, organizationId, register])
  return <WorkspaceDataViewPreview key={actorId} organizationId={organizationId} viewId={viewId} editable={editable} registerFileDrop={registerFileDrop} />
}
