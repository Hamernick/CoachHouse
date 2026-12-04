"use client"

import { useEffect, useId, useState } from "react"
import { DndContext, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core"
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { Button } from "@/components/ui/button"
import { NavigationRowActions } from "./workspace-particle-navigation-row-actions"
import styles from "./workspace-particle-navigation.module.css"

type Row = { id: string; title: string; type: string }
const sessionOrder = new Map<string, string[]>()

function readOrder(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null")
    if (Array.isArray(value) && value.every(id => typeof id === "string")) return [...new Set<string>(value)]
  } catch { /* Browser storage can be unavailable. */ }
  return sessionOrder.get(key) ?? []
}

export function WorkspaceParticleNavigationList({ rows, scope, activeId, unread, navigate, reduced }: {
  rows: readonly Row[]; scope: string; activeId: string | null; unread: ReadonlySet<string>
  navigate: (id: string) => void; reduced: boolean
}) {
  const key = "workspace-particle-navigation-order:" + scope
  const [saved, setSaved] = useState(() => readOrder(key))
  const [notice, setNotice] = useState("")
  const contextId = useId()
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }))
  useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === key) setSaved(readOrder(key)) }
    window.addEventListener("storage", sync)
    return () => window.removeEventListener("storage", sync)
  }, [key])
  const byId = new Map(rows.map(row => [row.id, row]))
  const order = [...new Set([...saved, ...byId.keys()])]
  const visible = order.filter(id => byId.has(id))
  function move(id: string, target?: string) {
    if (!target || id === target || !byId.has(id) || !byId.has(target)) return
    const next = arrayMove(order, order.indexOf(id), order.indexOf(target))
    sessionOrder.set(key, next)
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* Keep the session order. */ }
    setSaved(next)
    const position = next.filter(key => byId.has(key)).indexOf(id) + 1
    setNotice(`${byId.get(id)?.title}, position ${position} of ${visible.length}.`)
  }
  return <DndContext id={contextId} sensors={sensors} collisionDetection={closestCenter}
    onDragEnd={({ active, over }) => { if (over) move(String(active.id), String(over.id)) }}>
    <SortableContext items={visible} strategy={verticalListSortingStrategy}>
      <ul>{visible.map((id, index) => <NavigationRow key={id} row={byId.get(id)!} current={activeId === id}
        unread={unread.has(id)} navigate={navigate} reduced={reduced}
        shift={offset => move(id, visible[index + offset])} />)}</ul>
    </SortableContext>
    <span className="sr-only" role="status">{notice}</span>
  </DndContext>
}

function NavigationRow({ row, current, unread, navigate, shift, reduced }: {
  row: Row; current: boolean; unread: boolean; reduced: boolean; navigate: (id: string) => void; shift: (offset: number) => void
}) {
  const drag = useSortable({ id: row.id, transition: reduced ? null : undefined })
  return <li className={styles.row} ref={drag.setNodeRef} style={{ transform: CSS.Translate.toString(drag.transform),
    transition: reduced ? undefined : drag.transition, position: "relative", zIndex: drag.isDragging ? 1 : undefined }}>
    <Button type="button" variant="ghost" ref={drag.setActivatorNodeRef} {...drag.listeners}
      className={styles.item} data-dragging={drag.isDragging || undefined} aria-current={current || undefined}
      aria-description={unread ? "New or updated particle" : undefined}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" title={row.title}
      onKeyDown={event => {
        if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return
        event.preventDefault()
        event.stopPropagation()
        shift(event.key === "ArrowUp" ? -1 : 1)
      }} onClick={() => navigate(row.id)}>
      <span className={styles.marker} data-type={row.type} aria-hidden />
      <span className="min-w-0 truncate">{row.title}</span>
      {unread && <span aria-hidden className="ms-auto size-2 shrink-0 self-center rounded-full bg-[#0285ff]" />}
    </Button>
    <NavigationRowActions id={row.id} title={row.title} />
  </li>
}
