"use client"

import { useRef, useState } from "react"
import { useReactFlow } from "@xyflow/react"
import type { BudgetSheetColumn } from "@/features/workspace-data-views/client"
import { WorksheetConfirmation } from "./worksheet-confirmation"
import { Button } from "@/components/ui/button"
import { createParticle } from "@/features/workspace-particles"
import { placeParticleBesideChat, prepareTablePlacementCenter } from "@/features/workspace-particles/client"
import { managedBudgetTablePlacementInputSchema, type ManagedBudgetTablePlacementInput } from "../lib/managed-budget-table-placement"
import type { ChatWorksheet } from "../lib/managed-chat-worksheet"
import { usePlanFormCanvas } from "./research-board-drop"

type Props = {
  sheet: ChatWorksheet; organizationId: string; canvasId: string | null
  columns: BudgetSheetColumn[]; rows: ChatWorksheet["rows"]; onSaved: () => void; onLock: (locked: boolean) => void
}

export function ChatWorksheetPlacement({ sheet, organizationId, canvasId, columns, rows, onSaved, onLock }: Props) {
  const canvas = usePlanFormCanvas()
  const flow = useReactFlow()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const attempt = useRef<ManagedBudgetTablePlacementInput | null>(null)
  const busy = useRef(false)
  if (!canvas?.graph || !canvas.editable || !canvas.placeBudgetTable) return null

  async function save() {
    if (!canvas?.graph || !canvas.placeBudgetTable || busy.current) return
    const keys = columns.map((_, index) => "column_" + (index + 1))
    const parsed = managedBudgetTablePlacementInputSchema.safeParse(attempt.current ?? {
      runId: sheet.id, organizationId, canvasId, audienceConfirmed: true, positionMode: "managed",
      position: placeParticleBesideChat(flow, canvas.graph, {
        ...createParticle("activity", { id: sheet.id, workspaceId: organizationId, title: sheet.title, now: new Date().toISOString() }), size: "large",
      }),
      draft: { kind: "worksheet", block: sheet.block, title: sheet.title, sourceRunIds: sheet.sourceRunIds,
        columns: columns.map((column, i) => ({ key: keys[i], label: column.label, type: column.type })),
        rows: rows.map(row => Object.fromEntries(columns.map((column, i) => [keys[i], row[column.key] ?? ""]))),
      },
    })
    if (!parsed.success) { setError("Use up to 26 named columns, 500 rows, and 1 MB per sheet. Each header can contain up to 80 characters."); return }
    busy.current = true; onLock(true)
    attempt.current = parsed.data
    setPending(true); setError("")
    const center = prepareTablePlacementCenter(flow)
    try {
      const result = await canvas.placeBudgetTable(parsed.data)
      if (!result.ok) {
        if (result.draftEditable || result.code === "scope") { attempt.current = null; onLock(false) }
        setError(result.error)
        return
      }
      const { graph, particleId } = result.value
      const applied = canvas.acceptPlacementGraph?.(graph) || await canvas.refresh()
      const placed = graph.particles.find(particle => particle.id === particleId)
      onSaved()
      if (applied && placed) center(placed)
    } catch { setError("Unable to confirm the save. Retry to reopen the same sheet.") }
    finally { busy.current = false; setPending(false) }
  }
  const label = sheet.block ? `Add ${sheet.title === "Worksheet" ? columns[0].label : sheet.title} to workspace` : "Add to workspace"
  return <WorksheetConfirmation label={label} busy={pending}>{close => <>
      <p className="text-sm">Workspace members can read this sheet. Editors can change it.</p>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" disabled={pending} onClick={() => void save()}>{pending ? "Saving…" : "Save to workspace"}</Button>
        {!attempt.current && <Button type="button" size="sm" variant="ghost" onClick={close}>Cancel</Button>}
      </div>
  </>}</WorksheetConfirmation>
}
