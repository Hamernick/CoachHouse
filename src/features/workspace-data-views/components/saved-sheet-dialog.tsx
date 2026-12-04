"use client"

import { useCallback, useContext, useRef, useState, type ReactNode } from "react"
import X from "lucide-react/dist/esm/icons/x"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { WorkspaceSurfaceContext } from "@/components/workspace/workspace-surface-context"
import { cn } from "@/lib/utils"
import { WorkspaceDataViewsPanel } from "./workspace-data-views-panel"

export function SavedSheetDialog({ organizationId, viewId, canvasId, file, creating, title, savedAction, closeLabel = "Close", onDirtyChange, onClose, editable = true }: {
  organizationId: string; viewId: string; canvasId?: string; file?: File; creating?: boolean; title: string
  closeLabel?: string; onDirtyChange?: (dirty: boolean) => void; savedAction?: ReactNode; editable?: boolean; onClose: () => void
}) {
  const surface = useContext(WorkspaceSurfaceContext)
  const opener = useRef<HTMLElement | null>(null)
  const [busy, setBusy] = useState(false)
  const reportBusy = useCallback((value: boolean) => { setBusy(value); onDirtyChange?.(value) }, [onDirtyChange])
  if (surface === null) return null
  return <Dialog open modal={!surface} onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent showCloseButton={false} aria-describedby={undefined} portalContainer={surface}
      onOpenAutoFocus={() => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null }}
      onCloseAutoFocus={event => {
        if (document.activeElement === document.body && opener.current?.isConnected) {
          event.preventDefault()
          opener.current.focus({ preventScroll: true })
        }
      }}
      className={cn("flex max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:max-w-none",
        surface ? "absolute inset-0 h-full w-full translate-x-0 translate-y-0" : "h-[100dvh] max-h-[100dvh] w-screen")}>
      <DialogTitle className="truncate border-b px-4 py-3 pe-12 text-base">{title}</DialogTitle>
      <Button type="button" size="icon" variant="ghost" disabled={busy} aria-label={closeLabel} onClick={onClose} className="absolute right-2 top-1"><X aria-hidden /></Button>
      <WorkspaceDataViewsPanel fillWindow organizationId={organizationId} canvasId={canvasId} viewId={viewId} editable={editable}
        savedAction={savedAction} initialFile={file} creationMode={creating ? "native-table" : undefined} onCancelCreate={creating ? onClose : undefined}
        onDirtyChange={reportBusy} />
    </DialogContent>
  </Dialog>
}
