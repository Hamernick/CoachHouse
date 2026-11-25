"use client"

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right"
import Plus from "lucide-react/dist/esm/icons/plus"
import { SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem } from "@/components/ui/sidebar/layout-primitives"
import { WorkItemMenu, type WorkItemActions } from "./work-item-menu"
import { ObjectiveInlineTitle } from "./objective-inline-title"
import { DndContext, closestCenter, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core"
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { Button } from "@/components/ui/button"
import type { Particle } from "@/features/workspace-particles/client"
import { orderedWorkItems } from "../lib/particle-objective-order"
import styles from "./work-sidebar.module.css"

type Props = {
  particles: readonly Particle[]
  toolbar?: HTMLElement | null
  itemActions?: (item: Extract<Particle, { type: "objective" }>) => WorkItemActions
  onCreate?: (title: string) => Promise<boolean>
  pending?: boolean
  openIds: string[]
  onToggle: (id: string, row?: HTMLElement) => void
  onPreview: (id: string | null, row?: HTMLElement) => void
  onMove?: (id: string, target: string) => void
}

function WorkRow({ id, title, kind, active, disabled, onPreview, onToggle, onStep, actions }: {
  actions?: WorkItemActions
  onStep: (offset: number) => void
  id: string; title: string; active: boolean; disabled: boolean
  kind: "objective" | "opportunity"
} & Pick<Props, "onPreview" | "onToggle">) {
  const [rename, setRename] = useState<WorkItemActions["rename"] | null>(null)
  const sortable = useSortable({ id, disabled: disabled || Boolean(rename) })
  return <SidebarMenuSubItem data-work-item-kind={kind} className="flex min-w-0 items-center" ref={sortable.setNodeRef} style={{ transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition }}>
    {rename ? <ObjectiveInlineTitle initial={title} label="Work item name" compact pending={disabled}
      onSave={rename} onCancel={() => setRename(null)} /> : <>
    <SidebarMenuSubButton asChild isActive={active}><Button variant="ghost" size="sm" className="min-w-0 flex-1 justify-start font-normal"
      {...sortable.attributes} {...sortable.listeners} aria-pressed={active} aria-keyshortcuts={disabled ? undefined : "Alt+ArrowUp Alt+ArrowDown"}
      onKeyDown={event => {
        if (!disabled && event.altKey && ["ArrowUp", "ArrowDown"].includes(event.key)) {
          event.preventDefault(); event.stopPropagation(); onStep(event.key === "ArrowUp" ? -1 : 1)
        } else sortable.listeners?.onKeyDown?.(event)
      }}
      onPointerEnter={e => { if (e.pointerType === "mouse") onPreview(id, e.currentTarget) }}
      onPointerLeave={() => onPreview(null)} onFocus={e => onPreview(id, e.currentTarget)} onBlur={() => onPreview(null)}
      onClick={event => { if (!sortable.isDragging) onToggle(id, event.currentTarget) }}><span>{title}</span></Button></SidebarMenuSubButton>
    {actions && <WorkItemMenu title={title} actions={actions} pending={disabled} rename={() => setRename(() => actions.rename)} />}
    </>}
  </SidebarMenuSubItem>
}
export function WorkSidebar({ particles, toolbar, itemActions, onCreate, pending = false, openIds, onToggle, onPreview, onMove }: Props) {
  const listId = useId()
  const sidebar = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const toolbarToggle = useRef<HTMLButtonElement>(null)
  const compactHeading = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState(true)
  const [compactExpanded, setCompactExpanded] = useState(false)
  const [adding, setAdding] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, keyboardCodes: { start: ["Space"], end: ["Space"], cancel: ["Escape"] } }))
  const workItems = useMemo(() => orderedWorkItems(particles).filter(item => item.status !== "done"), [particles])

  useLayoutEffect(() => {
    const panel = sidebar.current
    const host = panel?.parentElement
    const composer = toolbar?.closest("form")
    if (!panel || !host || !composer) return
    const measure = () => {
      const frame = host.getBoundingClientRect()
      if (!frame.height || !composer.getClientRects().length) return
      const offset = (frame.bottom - composer.getBoundingClientRect().top) * host.offsetHeight / frame.height
      panel.style.setProperty("--work-composer-height", `${offset}px`)
    }
    const resize = new ResizeObserver(measure)
    resize.observe(composer, { box: "border-box" })
    resize.observe(host, { box: "border-box" })
    measure()
    return () => resize.disconnect()
  }, [toolbar])

  useEffect(() => {
    if (compactExpanded) compactHeading.current?.focus({ preventScroll: true })
  }, [compactExpanded])

  function toggleCompact() {
    onPreview(null)
    setCompactExpanded(!compactExpanded)
    if (compactExpanded && toolbarToggle.current?.getClientRects().length) toolbarToggle.current.focus({ preventScroll: true })
  }
  const compactToggleProps = { type: "button" as const, "aria-expanded": compactExpanded, "aria-controls": listId, onClick: toggleCompact }
  const compactToggleLabel = <>Work <ChevronRight aria-hidden className={compactExpanded ? "rotate-90" : "-rotate-90"} /></>

  return <>
    {toolbar && createPortal(<Button {...compactToggleProps} ref={toolbarToggle} variant="ghost" size="sm"
      className={`${styles.heading} ${styles.toolbarToggle}`}>{compactToggleLabel}</Button>, toolbar)}
    <aside ref={sidebar} aria-label="Work" className={styles.sidebar} data-work-sidebar data-expanded={expanded} data-compact-expanded={compactExpanded}
      onKeyDown={event => {
        if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return
        const last = openIds.at(-1)
        if (last) onToggle(last)
        if (compactHeading.current?.getClientRects().length) {
          if (compactExpanded) toggleCompact()
          return
        }
        onPreview(null)
        toggle.current?.focus()
      }}>
      <div className={styles.header}>
        <Button ref={toggle} variant="ghost" size="sm" className={`${styles.heading} ${styles.desktopToggle}`}
          aria-expanded={expanded} aria-controls={listId} onClick={() => { setExpanded(!expanded); onPreview(null) }}>
          Work <ChevronRight aria-hidden className={expanded ? "rotate-90" : undefined} />
        </Button>
        <Button {...compactToggleProps} ref={compactHeading} variant="ghost" size="sm" aria-label={compactExpanded ? "Close Work" : undefined}
          className={`${styles.heading} ${styles.compactHeading}`}>{compactToggleLabel}</Button>
        {onCreate && <Button ref={addButton} variant="ghost" size="icon" className={styles.add} disabled={pending}
          aria-label="Add work item" title="Add work item" onClick={() => {
            setExpanded(true); onPreview(null); setAdding(true)
            if (adding) document.getElementById(listId)?.querySelector("input")?.focus()
          }}><Plus aria-hidden /></Button>}
      </div>
      <div id={listId} className={styles.list}>
        {(workItems.length > 0 || adding) && <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={() => onPreview(null)}
          onDragEnd={({ active, over }) => { if (over && over.id !== active.id) onMove?.(String(active.id), String(over.id)) }}>
        <SortableContext items={workItems.map(item => item.id)} strategy={verticalListSortingStrategy}><SidebarMenuSub>
        {adding && onCreate && <SidebarMenuSubItem>
          <ObjectiveInlineTitle initial="" label="Work item name" placeholder="Add" compact pending={pending} onSave={onCreate}
            onCancel={() => { setAdding(false); addButton.current?.focus() }} />
        </SidebarMenuSubItem>}
        {workItems.map((item, index) => <WorkRow key={item.id} id={item.id} title={item.title} kind={item.type === "objective" ? "objective" : "opportunity"}
          actions={item.type === "objective" ? itemActions?.(item) : undefined} active={openIds.includes(item.id)}
          onStep={offset => { const target = workItems[index + offset]; if (target) onMove?.(item.id, target.id) }}
          disabled={!onMove || pending} onToggle={onToggle} onPreview={onPreview} />)}
        </SidebarMenuSub></SortableContext></DndContext>}
      </div>
    </aside>
  </>
}
