"use client"

import { useEffect, useRef, useState, type ComponentProps } from "react"
import { useReactFlow, ViewportPortal } from "@xyflow/react"
import { ReplyAction, ReplyActions } from "./reply-actions"
import SquarePlusIcon from "lucide-react/dist/esm/icons/square-plus"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import LoaderCircle from "lucide-react/dist/esm/icons/loader-circle"
import { z } from "zod"
import { BudgetCellInput } from "./budget-cell-input"
import { BudgetSheet, budgetFrame, budgetTitle, tableClipboardText, useBudgetSheetHistory, useBudgetSheetLayout } from "@/features/workspace-data-views/client"
import { createParticle } from "@/features/workspace-particles"
import { placeParticleBesideChat } from "@/features/workspace-particles/client"
import { reviseBudgetDraft, type BudgetVersion } from "../lib/managed-budget-thread"
import type { ManagedBudgetTable } from "../lib/managed-budget-table"
import { editBlankBudgetSlot } from "../lib/managed-budget-draft-grid"
import { SavedBudgetReply } from "./saved-budget-reply"
import { budgetIdentity, defaultBudgetColumns, editableBudgetDraftSchema, managedBudgetTablePlacementInputSchema, validBudgetCell, type EditableBudgetDraft } from "../lib/managed-budget-table-placement"
import { researchPlacementSchema, type ResearchPlacement } from "../lib/research-placement"
import { usePlanFormCanvas, useResearchBoardDrag } from "./research-board-drop"

const savedDraftSchema = z.strictObject({
  draft: editableBudgetDraftSchema,
  versionId: z.uuid().optional(),
  attempt: z.strictObject({ position: researchPlacementSchema, positionMode: z.enum(["managed", "manual"]) }).optional(),
  particleId: z.uuid().optional(),
})
type SavedDraft = z.input<typeof savedDraftSchema>
type Props = { versions: BudgetVersion[]; draft: ManagedBudgetTable; organizationId: string; canvasId: string | null; runId: string }
type Board = NonNullable<ReturnType<typeof usePlanFormCanvas>>

function budgetText(draft: EditableBudgetDraft) {
  const columns = draft.columns ?? defaultBudgetColumns
  const lines = [columns.map(column => column.label), ...draft.rows.map(row => columns.map(column => row[column.key] ?? ""))]
  return tableClipboardText([[draft.title], ...lines])
}

export function ManagedBudgetTablePreview(props: Props) {
  const canvas = usePlanFormCanvas()
  if (!canvas?.placeBudgetTable) return <><section aria-label={props.draft.title} className={budgetFrame}>
    <strong className={budgetTitle}>{props.draft.title}</strong>
    <BudgetRows draft={props.draft} />
  </section><ReplyActions text={budgetText(props.draft)} /></>
  return <EditableBudgetPreview key={JSON.stringify([canvas.actorId, props.organizationId, props.canvasId, props.runId])}
    {...props} canvas={canvas} />
}

function EditableBudgetPreview({ versions, draft: generated, organizationId, canvasId, runId, canvas }: Props & { canvas: Board }) {
  const flow = useReactFlow()
  const versionId = versions[versions.length - 1].id
  const cacheKey = JSON.stringify(["ch:budget-table", canvas.actorId, organizationId, canvasId, runId])
  const [savedDraft, setSavedDraft] = useState<SavedDraft>({ draft: generated })
  const current = useRef<SavedDraft>({ draft: generated })
  const typing = useRef<{ before: EditableBudgetDraft; index: number; key: string } | null>(null)
  const [typingActive, setTypingActive] = useState(false)
  const [source, setSource] = useState<{ particleId: string; viewId: string } | null>(null)
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState("")
  const busy = useRef(false)
  const mounted = useRef(false)
  const { draft, attempt, particleId } = savedDraft
  const [layout, setLayout] = useBudgetSheetLayout(organizationId, source?.viewId ?? null)
  const parsed = editableBudgetDraftSchema.safeParse(draft)
  const canPlace = Boolean(ready && canvas.editable && canvas.graph && canvas.placeBudgetTable)
  const particle = canvas.graph?.particles.find(item => item.id === source?.particleId)
  const liveView = particle?.type === "activity" && particle.data.widget?.kind === "data_view" && particle.data.widget.viewId === source?.viewId
    ? particle.data.widget.viewId : null
  const placed = Boolean(particleId || (liveView && !attempt))

  useEffect(() => {
    mounted.current = true
    try {
      const cached = savedDraftSchema.safeParse(JSON.parse(sessionStorage.getItem(cacheKey) ?? "null"))
      if (cached.success) {
        const saved = cached.data
        const index = versions.findIndex(version => version.id === (saved.versionId ?? runId))
        const draft = !saved.attempt && !saved.particleId && index >= 0
          ? reviseBudgetDraft(saved.draft, versions.slice(index)) : saved.draft
        const restored = { ...saved, draft, versionId: index >= 0 && !saved.attempt ? versionId : saved.versionId }
        current.current = restored
        setSavedDraft(restored)
      }
    } catch { /* Draft recovery is optional when browser storage is unavailable. */ }
    void Promise.all([budgetIdentity("particle", organizationId, runId), budgetIdentity("view", organizationId, runId)])
      .then(([particleId, viewId]) => {
        if (mounted.current) { setSource({ particleId, viewId }); setReady(true) }
      })

    return () => { mounted.current = false }
  }, [cacheKey, organizationId, runId, versions, versionId])

  const remember = (next: SavedDraft) => {
    next = { ...next, versionId }
    current.current = next
    setSavedDraft(next)
    const cached = savedDraftSchema.safeParse(next)
    if (!cached.success) return
    try { sessionStorage.setItem(cacheKey, JSON.stringify(cached.data)) }
    catch { /* The server still guarantees one placement per saved reply. */ }
  }

  const canEdit = canPlace && !pending && !placed && !attempt
  const history = useBudgetSheetHistory(!canEdit)
  function recordChange(before: EditableBudgetDraft, after: EditableBudgetDraft) {
    function restore(expected: EditableBudgetDraft, next: EditableBudgetDraft) {
      if (!mounted.current || busy.current || current.current.attempt || current.current.particleId || current.current.draft !== expected) return false
      remember({ draft: next })
      setMessage("")
      return true
    }
    history.record({ undo: () => restore(after, before), redo: () => restore(before, after) })
  }
  function changeDraft(next: EditableBudgetDraft, liveTyping = false) {
    const before = current.current.draft
    if (!canEdit || busy.current || before === next) return
    setMessage("")
    remember({ draft: next })
    if (!liveTyping) recordChange(before, next)
  }
  function finishTyping(canceled: boolean) {
    const active = typing.current
    if (!active) return
    typing.current = null
    setTypingActive(false)
    const { before, index, key } = active
    if (canceled || (before.rows[index]?.[key] ?? "") === (current.current.draft.rows[index]?.[key] ?? "")) remember({ draft: before })
    else recordChange(before, current.current.draft)
  }
  function editCell(index: number, column: string, value: string, liveTyping = false) {
    const before = current.current.draft
    if ((before.rows[index]?.[column] ?? "") === value) return
    if (liveTyping && !typing.current) {
      typing.current = { before, index, key: column }
      setTypingActive(true)
    }
    changeDraft({ ...before, rows: before.rows.map((row, i) => i === index ? { ...row, [column]: value } : row) }, liveTyping)
  }
  function editHeader(key: string, label: string) {
    const before = current.current.draft
    const columns = before.columns ?? defaultBudgetColumns
    if (columns.some(column => column.key === key && column.label !== label)) {
      changeDraft({ ...before, columns: columns.map(column => column.key === key ? { ...column, label } : column) })
    }
  }
  function editBlank(columnIndex: number, edit: Parameters<typeof editBlankBudgetSlot>[2]) {
    const next = editBlankBudgetSlot(current.current.draft, columnIndex, edit)
    if (!next) { setMessage("Check the cell value or column name."); return false }
    changeDraft(next)
    return true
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
    const command = managedBudgetTablePlacementInputSchema.safeParse({
      organizationId, canvasId, runId, draft: parsed.data, audienceConfirmed: true, ...placement,
    })
    if (!command.success) {
      setMessage(command.error.issues[0].message)
      return
    }
    busy.current = true
    setPending(true)
    setMessage("")
    remember({ draft, attempt: placement })
    try {
      const result = await canvas.placeBudgetTable(command.data)
      if (!result.ok) {
        if (mounted.current) {
          if (result.draftEditable) remember({ draft })
          setMessage(result.error)
        }
        return
      }
      const applied = canvas.acceptPlacementGraph?.(result.value.graph)
      if (!mounted.current) return
      remember({ draft: parsed.data, particleId: result.value.particleId })
      const refreshed = applied || await canvas.refresh().catch(() => false)
      if (!refreshed && mounted.current) setMessage("Table saved. Reopen the workspace to see it.")
    } catch {
      if (mounted.current) setMessage("Could not confirm placement. Use Add to canvas to check the same table.")
    } finally {
      busy.current = false
      if (mounted.current) setPending(false)
    }
  }

  const drag = useResearchBoardDrag(place, !canPlace || !parsed.success || pending || placed)
  if (placed && liveView) return <SavedBudgetReply canvasId={canvasId ?? "default"} organizationId={organizationId} viewId={liveView} editable={canvas.editable} versions={versions} />
  return <>{pending && attempt && !liveView && <ViewportPortal>
    <div role="status" aria-label="Adding budget to canvas" className="pointer-events-none absolute z-10 w-[400px] overflow-hidden rounded-lg border bg-card text-card-foreground shadow-sm motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150"
      style={{ transform: `translate(${attempt.position.x}px, ${attempt.position.y}px)` }}>
      <div className={budgetTitle + " flex items-center gap-2"}><LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />{draft.title}</div>
      <BudgetRows draft={draft} layout={layout} />
    </div>
  </ViewportPortal>}<section aria-label={draft.title} aria-busy={pending} className={budgetFrame}>
    <strong className={budgetTitle + " [&[draggable=true]]:cursor-grab"} {...drag}
      onDragStart={event => {
        drag.onDragStart(event)
        const card = event.currentTarget.closest("section")
        if (card && !event.defaultPrevented) event.dataTransfer.setDragImage(card, 0, 0)
      }} title={drag.draggable ? "Drag to add to the organization canvas" : undefined}>{draft.title}</strong>
    <BudgetRows draft={draft} history={typingActive ? { ...history, canUndo: canEdit, canRedo: false,
      record: entry => { finishTyping(false); history.record(entry) },
      undo: () => { finishTyping(false); return history.undo() } } : history} onEdit={canEdit ? editCell : undefined} onFinishTyping={finishTyping}
      onHeaderChange={canEdit ? editHeader : undefined}
      onBlankCommit={canEdit ? (rowIndex, columnIndex, value) => editBlank(columnIndex, { rowIndex, value }) : undefined}
      onBlankHeaderCommit={canEdit ? (columnIndex, label) => editBlank(columnIndex, { label }) : undefined}
      layout={layout} onLayoutChange={canEdit ? setLayout : undefined} busy={pending} />
    {message && <p role="status" className="text-muted-foreground">{message}</p>}
  </section>
  <ReplyActions text={budgetText(draft)}>
    {(canPlace || placed) && <ReplyAction label={placed ? "Added to canvas" : "Add to canvas"}
      tooltip={placed ? "Added to canvas" : "Add to organization canvas"}
      disabled={!canPlace || !parsed.success || pending || placed} onClick={() => void place()}>
      {pending ? <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" /> : placed ? <CheckIcon aria-hidden /> : <SquarePlusIcon aria-hidden />}
    </ReplyAction>}
  </ReplyActions></>
}

type BudgetRowsOptions = Pick<ComponentProps<typeof BudgetSheet>,
  "layout" | "onLayoutChange" | "onHeaderChange" | "onBlankCommit" | "onBlankHeaderCommit" | "busy" | "history">
function BudgetRows({ draft, onEdit, onFinishTyping, ...sheet }: BudgetRowsOptions & {
  draft: EditableBudgetDraft
  onEdit?: (index: number, key: string, value: string, liveTyping?: boolean) => void
  onFinishTyping?: (canceled: boolean) => void
}) {
  const columns = draft.columns ?? defaultBudgetColumns
  return <BudgetSheet {...sheet} title={draft.title} rows={draft.rows} columns={columns} onCellCommit={onEdit}
    renderCell={onEdit ? (row, key, index, display) => {
      const column = columns.find(column => column.key === key)!
      const value = row[key] ?? ""
      return <BudgetCellInput aria-label={`${column.label}, row ${index + 1}`}
        inputMode={column.type === "number" ? "decimal" : "text"} value={value} display={display} currency={key === "amount"}
        aria-invalid={!validBudgetCell(value, column.type)} maxLength={4000}
        onBlur={() => onFinishTyping?.(false)}
        onKeyDown={event => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault()
            onFinishTyping?.(true)
            event.currentTarget.blur()
          }
        }}
        onChange={event => onEdit(index, key, event.target.value, true)} />
    } : undefined} />
}
