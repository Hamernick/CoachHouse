"use client"

import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from "react"
import { Reorder, useDragControls, useReducedMotion } from "motion/react"
import GripIcon from "lucide-react/dist/esm/icons/grip-vertical"
import PlusIcon from "lucide-react/dist/esm/icons/plus"
import { ParticleButton as Button, ParticleInput as Input, ParticleMenu as Menu } from "@/components/ui/particle-ui"
import { FieldSet, FieldLegend } from "@/components/ui/field"
import { cn } from "@/lib/utils"
import { WORKSPACE_PAGE_PARTICLE_LIMIT } from "../lib/page-draft"
import type { PageChoice } from "../lib/page-editor"
import { ShareFormCardFaces } from "./share-form-card-faces"

const CONTROL = "size-7 rounded-full shadow-none transition-none [@media(pointer:coarse)]:size-11"
const MENU_ITEM = "min-h-9 [@media(pointer:coarse)]:min-h-11"
const DRAG_TYPE = "application/x-coach-house-share-particle"
type MembersProps = {
  choices: PageChoice[]; selected: string[]; disabled: boolean; errorId?: string; invalid: boolean
  onToggle: (id: string) => void; onMove: (id: string, direction: -1 | 1) => void
  onReorder: (ids: string[]) => void
  renderFront: (id: string) => ReactNode
  canShowFormResponses?: (id: string) => boolean
  renderFormResponses?: (id: string, onBack: () => void) => ReactNode
}

export function SharePageMembers({ choices, selected, disabled, errorId, invalid, onToggle, onMove, onReorder, renderFront, canShowFormResponses, renderFormResponses }: MembersProps) {
  const [picking, setPicking] = useState(false)
  const [openForm, setOpenForm] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(20)
  const [insertion, setInsertion] = useState<number | null>(null)
  const [announcement, setAnnouncement] = useState("")
  const dragging = useRef<string | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const byId = new Map(choices.map(item => [item.id, item]))
  const remaining = choices.filter(item => !selected.includes(item.id))
  const filter = query.trim().toLocaleLowerCase()
  const available = remaining.filter(item => item.title.toLocaleLowerCase().includes(filter))
  const full = selected.length >= WORKSPACE_PAGE_PARTICLE_LIMIT

  useEffect(() => {
    if (openForm && (!selected.includes(openForm) || !canShowFormResponses?.(openForm))) setOpenForm(null)
  }, [openForm, selected, canShowFormResponses])

  function add(key: string, index = selected.length) {
    const item = byId.get(key)
    if (!item || item.reason || disabled || full || selected.includes(key)) return
    onToggle(key)
    if (index < selected.length) onReorder([...selected.slice(0, index), key, ...selected.slice(index)])
    setAnnouncement(`Added ${item.title} at position ${index + 1}.`)
    setPicking(false)
    setQuery("")
    setLimit(20)
    trigger.current?.focus()
  }

  function dropIndex(event: DragEvent<HTMLOListElement>) {
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-share-member]") : null
    const index = row && selected.indexOf(row.dataset.shareMember ?? "")
    if (!row || index === null || index < 0) return selected.length
    const bounds = row.getBoundingClientRect()
    return index + (event.clientY >= bounds.top + bounds.height / 2 ? 1 : 0)
  }

  function canDrop(event: DragEvent<HTMLOListElement>) {
    return !disabled && !full && dragging.current !== null && event.dataTransfer.types.includes(DRAG_TYPE)
  }

  function move(key: string, direction: -1 | 1) {
    const next = selected.indexOf(key) + direction
    if (disabled || next < 0 || next >= selected.length) return
    onMove(key, direction)
    setAnnouncement(`Moved ${byId.get(key)?.title ?? "Particle"} to position ${next + 1} of ${selected.length}.`)
  }

  return <FieldSet id={`${id}-selection`} tabIndex={-1} className="min-w-0 gap-3" aria-invalid={invalid} aria-describedby={errorId} aria-disabled={disabled}>
    <FieldLegend className="sr-only">Particles</FieldLegend>
    <Reorder.Group as="ol" axis="y" values={selected} aria-label="Page Particles"
      onReorder={ids => { if (!disabled) onReorder(ids) }}
      onDragOver={event => {
        if (!canDrop(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = "copy"
        setInsertion(dropIndex(event))
      }}
      onDragLeave={event => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setInsertion(null) }}
      onDrop={event => {
        if (!canDrop(event)) return
        event.preventDefault()
        const key = event.dataTransfer.getData(DRAG_TYPE)
        if (key === dragging.current) add(key, dropIndex(event))
        dragging.current = null
        setInsertion(null)
      }}
      className={cn("grid min-w-0 gap-3", insertion === selected.length && "border-b-2 border-primary")}>
      {selected.length === 0 && <li className="text-muted-foreground rounded-2xl border border-dashed px-4 py-5 text-center text-sm">No Particles selected</li>}
      {selected.map((key, index) => <ShareMemberRow key={key} id={key} item={byId.get(key)} index={index} count={selected.length}
        disabled={disabled} insertBefore={insertion === index} onMove={move} renderFront={renderFront}
        renderResponses={renderFormResponses && canShowFormResponses?.(key) ? onBack => renderFormResponses(key, onBack) : undefined}
        responsesOpen={openForm === key} onFlip={open => setOpenForm(open ? key : null)} onRemove={() => {
          if (disabled) return
          onToggle(key)
          setAnnouncement(`Removed ${byId.get(key)?.title ?? "Particle"}.`)
          trigger.current?.focus()
        }} />)}
    </Reorder.Group>
    <div className="min-w-0 space-y-2">
      <Button ref={trigger} type="button" color="primary" variant="outline" size="md" className="rounded-full [@media(pointer:coarse)]:min-h-11"
        aria-expanded={picking} aria-controls={`${id}-picker`} disabled={disabled}
        onClick={() => { setPicking(!picking); setQuery(""); setLimit(20) }}><PlusIcon aria-hidden />Add Particle</Button>
      {picking && <div id={`${id}-picker`} className="bg-card space-y-1 rounded-2xl border p-2" onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setPicking(false); trigger.current?.focus() }
      }}>
        {remaining.length > 12 && <Input size="md" value={query} onChange={event => { setQuery(event.target.value); setLimit(20) }}
          aria-label="Filter Particles for this page" placeholder="Filter Particles…" disabled={disabled} />}
        {full && <p className="text-muted-foreground px-2 py-1 text-xs">Remove a Particle to add another.</p>}
        <ul aria-label="Available Particles" className="max-h-56 space-y-0.5 overflow-y-auto overscroll-contain">
          {available.slice(0, limit).map(item => {
            const locked = disabled || full || Boolean(item.reason)
            return <li key={item.id}>
              <Button type="button" color="primary" variant="ghost" size="md" className="h-auto w-full justify-start rounded-xl px-2 py-2 text-left [@media(pointer:coarse)]:min-h-11"
                aria-label={`Add ${item.title}`} disabled={locked} draggable={!locked}
                aria-describedby={item.reason ? `${id}-reason-${item.id}` : undefined}
                onClick={() => add(item.id)}
                onDragStart={event => {
                  if (locked) { event.preventDefault(); return }
                  dragging.current = item.id
                  event.dataTransfer.effectAllowed = "copy"
                  event.dataTransfer.setData(DRAG_TYPE, item.id)
                }}
                onDragEnd={() => { dragging.current = null; setInsertion(null) }}>
                <PlusIcon aria-hidden className="shrink-0" />
                <span className="min-w-0 whitespace-normal break-words">{item.title}{item.reason && <span id={`${id}-reason-${item.id}`} className="text-muted-foreground block text-xs">{item.reason}</span>}</span>
              </Button>
            </li>
          })}
          {available.length === 0 && <li className="text-muted-foreground px-2 py-2 text-sm">{query ? "No matching Particles" : "No more Particles available"}</li>}
        </ul>
        {available.length > limit && <Button type="button" color="primary" variant="ghost" size="md" className="rounded-full [@media(pointer:coarse)]:min-h-11"
          onClick={() => setLimit(value => value + 20)} disabled={disabled}>Show more</Button>}
      </div>}
    </div>
    <span role="status" className="sr-only">{announcement}</span>
  </FieldSet>
}

function ShareMemberRow({ id, item, index, count, disabled, insertBefore, onRemove, onMove, renderFront, renderResponses, responsesOpen, onFlip }: {
  id: string; item?: PageChoice; index: number; count: number; disabled: boolean; insertBefore: boolean
  onRemove: () => void; onMove: MembersProps["onMove"]; renderFront: MembersProps["renderFront"]
  renderResponses?: (onBack: () => void) => ReactNode; responsesOpen: boolean; onFlip: (open: boolean) => void
}) {
  const controls = useDragControls()
  const reduce = useReducedMotion()
  const title = item?.title ?? "Unavailable Particle"
  const [menuOpen, setMenuOpen] = useState(false)
  const dragged = useRef(false)
  const issue = item ? item.reason : "Remove this unavailable item before publishing."
  const front = issue ? <div className="rounded-2xl border px-4 py-3">
    <p className="text-sm font-medium">{title}</p><p className="text-destructive mt-1 text-xs">{issue}</p>
  </div> : renderFront(id)

  return <Reorder.Item value={id} data-share-member={id} dragListener={false} dragControls={controls}
    drag={disabled || count < 2 ? false : "y"} onDragStart={() => { dragged.current = true }}
    tabIndex={-1} onPointerDownCapture={event => {
      // Touch has no hover. Tapping the card surface reveals its grip without stealing an interactive child's focus.
      if (event.pointerType !== "touch" || !(event.target instanceof Element)) return
      if (!event.target.closest("button, a, input, textarea, select, [contenteditable=true]")) {
        event.currentTarget.focus({ preventScroll: true })
      }
    }}
    transition={{ duration: reduce ? 0 : 0.15, ease: "easeOut" }}
    className={cn("group/member relative min-w-0 outline-none", insertBefore && "border-t-2 border-primary")}>
    <div className={cn(
      "pointer-events-none absolute -left-4 -top-1 z-10 opacity-0 sm:-left-6 min-[52rem]:left-auto min-[52rem]:right-full min-[52rem]:pr-1 group-hover/member:pointer-events-auto group-hover/member:opacity-100 group-focus-within/member:pointer-events-auto group-focus-within/member:opacity-100",
      menuOpen && "pointer-events-auto opacity-100",
    )}>
      <Menu modal forceOpen={menuOpen} onOpen={() => setMenuOpen(true)} onClose={() => setMenuOpen(false)}>
        <Menu.Trigger disabled={disabled}><Button type="button" color="primary" variant="ghost" size="lg" uniform
          className={cn(CONTROL, "relative touch-none cursor-grab active:cursor-grabbing")}
          aria-label={`Reorder ${title}`} title="Drag to reorder or open card actions" disabled={disabled}
          onPointerDown={event => {
            if (event.button !== 0 || !event.isPrimary) return
            // Open on click so dragging the same control never opens the menu.
            event.preventDefault()
            event.currentTarget.focus({ preventScroll: true })
            dragged.current = false
            if (!disabled && count > 1) controls.start(event)
          }}
          onClick={() => { if (!dragged.current) setMenuOpen(true) }}
          onKeyDown={event => {
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault()
              onMove(id, event.key === "ArrowUp" ? -1 : 1)
            }
          }}><GripIcon aria-hidden className="max-[52rem]:absolute max-[52rem]:left-0 max-[52rem]:size-4" /></Button></Menu.Trigger>
        <Menu.Content align="start" minWidth={160}><div className="particle-ui particle-ui-menu">
          <Menu.Item className={MENU_ITEM} disabled={disabled || index === 0} onSelect={() => onMove(id, -1)}>Move up</Menu.Item>
          <Menu.Item className={MENU_ITEM} disabled={disabled || index === count - 1} onSelect={() => onMove(id, 1)}>Move down</Menu.Item>
          <Menu.Item className={MENU_ITEM} disabled={disabled} onSelect={onRemove}>Remove from page</Menu.Item>
        </div></Menu.Content>
      </Menu>
    </div>
    {renderResponses && !issue ? <ShareFormCardFaces formTitle={title} disabled={disabled} open={responsesOpen} onOpenChange={onFlip}
      renderResponses={renderResponses}>{front}</ShareFormCardFaces> : front}
  </Reorder.Item>
}
