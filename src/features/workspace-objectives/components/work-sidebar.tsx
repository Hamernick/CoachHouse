"use client"

import { useId, useMemo, useRef, useState } from "react"
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right"
import Plus from "lucide-react/dist/esm/icons/plus"
import { SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem } from "@/components/ui/sidebar/layout-primitives"
import { ObjectiveInlineTitle } from "./objective-inline-title"
import { DndContext, closestCenter, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core"
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { Button } from "@/components/ui/button"
import type { Particle } from "@/features/workspace-particles/client"
import { orderedObjectives } from "../lib/particle-objective-order"
import styles from "./work-sidebar.module.css"

type Props = {
  particles: readonly Particle[]
  onCreate?: (title: string) => Promise<boolean>
  pending?: boolean
  openIds: string[]
  onToggle: (id: string, row?: HTMLElement) => void
  onPreview: (id: string | null, row?: HTMLElement) => void
  onMove?: (id: string, target: string) => void
}

function WorkRow({ id, title, active, disabled, onPreview, onToggle, onStep }: {
  onStep: (offset: number) => void
  id: string; title: string; active: boolean; disabled: boolean
} & Pick<Props, "onPreview" | "onToggle">) {
  const sortable = useSortable({ id, disabled })
  return <SidebarMenuSubItem ref={sortable.setNodeRef} style={{ transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition }}>
    <SidebarMenuSubButton asChild isActive={active}><Button variant="ghost" size="sm" className="justify-start font-normal"
      {...sortable.attributes} {...sortable.listeners} aria-pressed={active} aria-keyshortcuts={disabled ? undefined : "Alt+ArrowUp Alt+ArrowDown"}
      onKeyDown={event => {
        if (!disabled && event.altKey && ["ArrowUp", "ArrowDown"].includes(event.key)) {
          event.preventDefault(); event.stopPropagation(); onStep(event.key === "ArrowUp" ? -1 : 1)
        } else sortable.listeners?.onKeyDown?.(event)
      }}
      onPointerEnter={e => { if (e.pointerType === "mouse") onPreview(id, e.currentTarget) }}
      onPointerLeave={() => onPreview(null)} onFocus={e => onPreview(id, e.currentTarget)} onBlur={() => onPreview(null)}
      onClick={event => { if (!sortable.isDragging) onToggle(id, event.currentTarget) }}><span>{title}</span></Button></SidebarMenuSubButton>
  </SidebarMenuSubItem>
}
export function WorkSidebar({ particles, onCreate, pending = false, openIds, onToggle, onPreview, onMove }: Props) {
  const listId = useId()
  const toggle = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState(true)
  const [adding, setAdding] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, keyboardCodes: { start: ["Space"], end: ["Space"], cancel: ["Escape"] } }))
  const objectives = useMemo(() => orderedObjectives(particles).filter(item => item.status !== "done"), [particles])
  return (
    <aside aria-label="Work" className={styles.sidebar} data-work-sidebar data-expanded={expanded}
      onKeyDown={event => { if (event.key === "Escape") { onPreview(null); const last = openIds.at(-1); if (last) onToggle(last); toggle.current?.focus() } }}>
      <div className={styles.header}>
        <Button ref={toggle} variant="ghost" size="sm" className={styles.heading}
          aria-expanded={expanded} aria-controls={listId} onClick={() => { setExpanded(!expanded); onPreview(null) }}>
          Work <ChevronRight aria-hidden className={expanded ? "rotate-90" : undefined} />
        </Button>
        {onCreate && <Button ref={addButton} variant="ghost" size="icon" className={styles.add} disabled={pending}
          aria-label="Add work item" title="Add work item" onClick={() => {
            setExpanded(true); onPreview(null); setAdding(true)
            if (adding) document.getElementById(listId)?.querySelector("input")?.focus()
          }}><Plus aria-hidden /></Button>}
      </div>
      <div id={listId} hidden={!expanded} className={styles.list}>
        {(objectives.length > 0 || adding) && <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={() => onPreview(null)}
          onDragEnd={({ active, over }) => { if (over && over.id !== active.id) onMove?.(String(active.id), String(over.id)) }}>
        <SortableContext items={objectives.map(item => item.id)} strategy={verticalListSortingStrategy}><SidebarMenuSub>
        {adding && onCreate && <SidebarMenuSubItem>
          <ObjectiveInlineTitle initial="" label="Work item name" placeholder="Add" compact pending={pending} onSave={onCreate}
            onCancel={() => { setAdding(false); addButton.current?.focus() }} />
        </SidebarMenuSubItem>}
        {objectives.map((item, index) => <WorkRow key={item.id} id={item.id} title={item.title} active={openIds.includes(item.id)}
          onStep={offset => { const target = objectives[index + offset]; if (target) onMove?.(item.id, target.id) }}
          disabled={!onMove || pending} onToggle={onToggle} onPreview={onPreview} />)}
        </SidebarMenuSub></SortableContext></DndContext>}
      </div>
    </aside>
  )
}
