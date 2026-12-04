"use client"

import { useEffect, useRef, useState } from "react"
import { useReactFlow } from "@xyflow/react"
import { Button } from "@/components/ui/button"
import { SavedSheetDialog } from "@/features/workspace-data-views/client"
import { createParticle } from "@/features/workspace-particles"
import { placeParticleBesideChat } from "@/features/workspace-particles/client"
import { usePlanFormCanvas } from "./research-board-drop"
import { budgetIdentity } from "../lib/managed-budget-table-placement"

export function ChatFileSheet({ organizationId, canvasId, file, viewId, onClose }: {
  organizationId: string; canvasId: string | null; file: File; viewId: string; onClose: () => void
}) {
  const canvas = usePlanFormCanvas()
  return <SavedSheetDialog organizationId={organizationId} canvasId={canvasId ?? undefined} viewId={viewId}
    file={file} title={file.name} creating onClose={onClose}
    savedAction={canvas?.editable && canvas.placeBudgetTable ? <PlaceImportedSheet {...{ organizationId, canvasId, viewId }} title={file.name} /> : undefined} />
}

function PlaceImportedSheet({ organizationId, canvasId, viewId, title }: {
  organizationId: string; canvasId: string | null; viewId: string; title: string
}) {
  const canvas = usePlanFormCanvas(), flow = useReactFlow()
  const [pending, setPending] = useState(false), [error, setError] = useState("")
  const busy = useRef(false)
  const placed = canvas?.graph?.particles.some(p => p.type === "activity" && p.data.widget?.kind === "data_view" && p.data.widget.viewId === viewId)
  async function place() {
    if (!canvas?.graph || !canvas.placeBudgetTable || busy.current) return
    const position = placeParticleBesideChat(flow, canvas.graph, { ...createParticle("activity", {
      id: viewId, workspaceId: organizationId, title, now: new Date().toISOString(),
    }), size: "large" })
    busy.current = true; setPending(true); setError("")
    try {
      const result = await canvas.placeBudgetTable({ organizationId, canvasId, runId: viewId,
        draft: { kind: "imported_sheet" }, position, positionMode: "managed", audienceConfirmed: true })
      if (!result.ok) { setError(result.error); return }
      if (!canvas.acceptPlacementGraph?.(result.value.graph)) await canvas.refresh()
    } catch { setError("Unable to confirm placement. Retry to reopen the same sheet.") }
    finally { busy.current = false; setPending(false) }
  }
  return <div className="flex items-center gap-2 px-2"><Button type="button" variant="outline" size="sm" disabled={placed || pending}
    onClick={() => void place()}>{placed ? "Added to canvas" : "Add to canvas"}</Button>{error && <span role="alert">{error}</span>}</div>
}

export function SubmittedCsvSheet({ name, content, organizationId, canvasId, runId }: {
  name: string; content: string; organizationId: string; canvasId: string | null; runId: string
}) {
  const [viewId, setViewId] = useState(""), [open, setOpen] = useState(false)
  const [file] = useState(() => new File([content], name, { type: "text/csv" }))
  useEffect(() => {
    let active = true
    void budgetIdentity("attachment", organizationId, runId).then(id => { if (active) setViewId(id) })
    return () => { active = false }
  }, [organizationId, runId])
  return <><Button type="button" size="sm" variant="ghost" disabled={!viewId} onClick={() => setOpen(true)}>Open as sheet</Button>
    {open && <ChatFileSheet {...{ organizationId, canvasId, file, viewId }} onClose={() => setOpen(false)} />}</>
}
