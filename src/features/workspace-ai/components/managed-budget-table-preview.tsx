"use client"

import { useEffect, useId, useRef, useState } from "react"
import { useReactFlow } from "@xyflow/react"
import { ReplyAction, ReplyActions } from "./reply-actions"
import SquarePlusIcon from "lucide-react/dist/esm/icons/square-plus"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import LoaderCircle from "lucide-react/dist/esm/icons/loader-circle"
import { z } from "zod"
import { ParticleButton, ParticleInput } from "@/components/ui/particle-ui"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { createParticle } from "@/features/workspace-particles"
import { placeParticleBesideChat } from "@/features/workspace-particles/client"
import { managedBudgetTableSchema, type ManagedBudgetTable } from "../lib/managed-budget-table"
import { researchPlacementSchema, type ResearchPlacement } from "../lib/research-placement"
import { usePlanFormCanvas, useResearchBoardDrag } from "./research-board-drop"

const savedDraftSchema = z.strictObject({
  draft: managedBudgetTableSchema,
  attempt: z.strictObject({ position: researchPlacementSchema, positionMode: z.enum(["managed", "manual"]) }).optional(),
  particleId: z.uuid().optional(),
})
type SavedDraft = z.infer<typeof savedDraftSchema>
type Props = { draft: ManagedBudgetTable; organizationId: string; canvasId: string | null; runId: string }
type Board = NonNullable<ReturnType<typeof usePlanFormCanvas>>

function budgetText(draft: ManagedBudgetTable) {
  return [draft.title, "Category\tAmount (USD)", ...draft.rows.map(row => [row.category, row.amount].join("\t"))].join("\n")
}

export function ManagedBudgetTablePreview(props: Props) {
  const canvas = usePlanFormCanvas()
  if (!canvas?.placeBudgetTable) return <><section aria-label={props.draft.title} className="min-w-0 space-y-2 rounded-xl border bg-background p-3 text-sm">
    <strong className="break-words">{props.draft.title}</strong>
    <BudgetRows draft={props.draft} />
  </section><ReplyActions text={budgetText(props.draft)} /></>
  return <EditableBudgetPreview key={JSON.stringify([canvas.actorId, props.organizationId, props.canvasId, props.runId])}
    {...props} canvas={canvas} />
}

function EditableBudgetPreview({ draft: generated, organizationId, canvasId, runId, canvas }: Props & { canvas: Board }) {
  const flow = useReactFlow()
  const audienceId = useId()
  const cacheKey = JSON.stringify(["ch:budget-table", canvas.actorId, organizationId, canvasId, runId])
  const [savedDraft, setSavedDraft] = useState<SavedDraft>({ draft: generated })
  const [ready, setReady] = useState(false)
  const [editing, setEditing] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState("")
  const busy = useRef(false)
  const mounted = useRef(false)
  const { draft, attempt, particleId } = savedDraft
  const parsed = managedBudgetTableSchema.safeParse(draft)
  const canPlace = Boolean(ready && canvas.editable && canvas.graph && canvas.placeBudgetTable)
  const placed = Boolean(particleId)

  useEffect(() => {
    mounted.current = true
    try {
      const cached = savedDraftSchema.safeParse(JSON.parse(sessionStorage.getItem(cacheKey) ?? "null"))
      if (cached.success) setSavedDraft(cached.data)
    } catch { /* Draft recovery is optional when browser storage is unavailable. */ }
    setReady(true)
    return () => { mounted.current = false }
  }, [cacheKey])

  const remember = (next: SavedDraft) => {
    setSavedDraft(next)
    const cached = savedDraftSchema.safeParse(next)
    if (!cached.success) return
    try { sessionStorage.setItem(cacheKey, JSON.stringify(cached.data)) }
    catch { /* The server still guarantees one placement per saved reply. */ }
  }

  const editCell = (index: number, column: "category" | "amount", value: string) => {
    setMessage("")
    remember({ draft: { ...draft, rows: draft.rows.map((row, i) => i === index ? { ...row, [column]: value } : row) } })
  }

  const place = async (position?: ResearchPlacement) => {
    if (!canPlace || !canvas.graph || !canvas.placeBudgetTable || !parsed.success || placed || busy.current) return
    const placement = attempt ?? {
      position: position ?? placeParticleBesideChat(flow, canvas.graph, {
        ...createParticle("activity", { id: runId, workspaceId: organizationId, title: draft.title, now: new Date().toISOString() }),
        size: "large",
      }),
      positionMode: position ? "manual" as const : "managed" as const,
    }
    busy.current = true
    setPending(true)
    setMessage("")
    remember({ draft: parsed.data, attempt: placement })
    try {
      const result = await canvas.placeBudgetTable({ organizationId, canvasId, runId, draft: parsed.data, audienceConfirmed: true, ...placement })
      if (!mounted.current) return
      if (!result.ok) { setMessage(result.error); return }
      remember({ draft: parsed.data, particleId: result.value.particleId })
      const refreshed = await canvas.refresh().catch(() => false)
      if (!refreshed && mounted.current) setMessage("Table saved. Reopen the workspace to see it.")
    } catch {
      if (mounted.current) setMessage("Could not confirm placement. Use Add to canvas to check the same table.")
    } finally {
      busy.current = false
      if (mounted.current) setPending(false)
    }
  }

  const drag = useResearchBoardDrag(place, !canPlace || !parsed.success || pending || editing || placed)
  const actionClass = "touch-manipulation [@media(pointer:coarse)]:min-h-11"
  return <><section aria-label={draft.title} aria-busy={pending} aria-describedby={canPlace && !placed ? audienceId : undefined} className="nodrag nopan min-w-0 space-y-2 rounded-xl border bg-background p-3 text-sm" {...drag}>
    <div className="flex items-center justify-between gap-2">
      <strong className="min-w-0 break-words">{draft.title}</strong>
      {canPlace && !placed && !attempt && <ParticleButton type="button" color="secondary" variant="ghost" size="sm"
        className={actionClass} disabled={pending} onClick={() => {
          if (editing && !parsed.success) { setMessage("Enter a category and a valid USD amount for each row."); return }
          setMessage("")
          setEditing(value => !value)
        }}>{editing ? "Done" : "Edit"}</ParticleButton>}
    </div>
    <BudgetRows draft={draft} onEdit={editing && canPlace ? editCell : undefined} />
    {canPlace && !placed && <p id={audienceId} className="text-xs text-muted-foreground">Organization members can read the saved table.</p>}
    {message && <p role="status" className="text-muted-foreground">{message}</p>}
  </section>
  <ReplyActions text={budgetText(draft)}>
    {(canPlace || placed) && <ReplyAction label={placed ? "Added to canvas" : "Add to canvas"}
      aria-describedby={canPlace && !placed ? audienceId : undefined}
      disabled={!canPlace || editing || pending || placed} onClick={() => void place()}>
      {pending ? <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" /> : placed ? <CheckIcon aria-hidden /> : <SquarePlusIcon aria-hidden />}
    </ReplyAction>}
  </ReplyActions></>
}

function BudgetRows({ draft, onEdit }: { draft: ManagedBudgetTable; onEdit?: (index: number, column: "category" | "amount", value: string) => void }) {
  return (
    <Table aria-label={draft.title} className="table-fixed">
      <TableHeader><TableRow><TableHead scope="col">Category</TableHead><TableHead scope="col" className="text-right">Amount (USD)</TableHead></TableRow></TableHeader>
      <TableBody>
        {draft.rows.map((row, index) => (
          <TableRow key={index}>
            <TableCell className="whitespace-normal break-words">{onEdit
              ? <ParticleInput aria-label={`Category, row ${index + 1}`} value={row.category} maxLength={48}
                className="w-full [@media(pointer:coarse)]:text-base" onChange={event => onEdit(index, "category", event.target.value)} />
              : row.category}</TableCell>
            <TableCell className="text-right tabular-nums">{onEdit
              ? <ParticleInput aria-label={`Amount (USD), row ${index + 1}`} inputMode="decimal" value={row.amount} maxLength={11}
                className="w-full text-right [@media(pointer:coarse)]:text-base" onChange={event => onEdit(index, "amount", event.target.value)} />
              : row.amount}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
