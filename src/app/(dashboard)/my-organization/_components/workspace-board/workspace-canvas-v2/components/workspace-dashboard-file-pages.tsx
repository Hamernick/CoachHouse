"use client"

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { DndContext, DragOverlay, MeasuringStrategy, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core"
import { FolderDocumentsFinder, MinusCircleFilled } from "@openai/apps-sdk-ui/components/Icon"
import { Button } from "@/components/ui/button"
import { tileCaption } from "@/components/organization/org-profile-card/tabs/documents-tab/components/document-tile"
import { filesGridForSize, type DashboardFilesSize } from "@/features/workspace-particles/dashboard-widgets"
import { cn } from "@/lib/utils"

type Entry = { id: string; name: string; folder?: unknown }
type TileActions<T extends Entry> = {
  editing: boolean
  renderThumbnail: (item: T) => ReactNode
  open?: (item: T, trigger: HTMLButtonElement) => void
  edit: () => void
  remove: (id: string) => void
}

const tileLayout = "grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)_28px] gap-1"

function Preview<T extends Entry>({ item, thumbnail }: { item: T; thumbnail: (item: T) => ReactNode }) {
  return <>
    <div aria-hidden className="pointer-events-none relative min-h-0 min-w-0 overflow-hidden rounded-lg [&>*]:absolute [&>*]:inset-0 [&>*]:size-full [&>*]:aspect-auto [&>*]:rounded-lg [&_[data-document-text-preview]]:text-[6px] [&_[data-document-text-preview]]:leading-[1.4]">{thumbnail(item)}</div>
    <span className={cn(tileCaption, "mt-0 h-full min-w-0 overflow-hidden items-start gap-1 px-0 text-xs leading-[14px]")} title={item.name}>
      {Boolean(item.folder) && <FolderDocumentsFinder aria-hidden className="size-3.5 shrink-0" />}
      <span className="line-clamp-2 min-w-0 break-words [overflow-wrap:anywhere]">{item.name}</span>
    </span>
  </>
}

function Tile<T extends Entry>({ item, editing, renderThumbnail, open, edit, remove, shift, columns, visible }: TileActions<T> & {
  item: T; shift: (delta: number) => void; columns: number; visible: boolean
}) {
  const drag = useDraggable({ id: item.id, disabled: !editing })
  const drop = useDroppable({ id: item.id, disabled: !editing || !visible })
  return <li ref={drop.setNodeRef} data-dashboard-file-tile data-dashboard-file-id={item.id}
    className={cn(tileLayout, "relative size-full rounded-lg",
      drag.isDragging && "opacity-35", drop.isOver && !drag.isDragging && "ring-2 ring-ring ring-offset-2 ring-offset-card")}>
    <Preview item={item} thumbnail={renderThumbnail} />
    {open && <Button ref={drag.setNodeRef} type="button" variant="ghost" data-file-tile-trigger
      aria-label={editing ? `Reorder ${item.name}` : item.name} title={editing ? "Drag to reorder, or use the arrow keys" : item.name}
      aria-description={editing ? "Use the arrow keys to move this item." : undefined}
      className={cn("nodrag nopan absolute inset-0 h-full w-full rounded-lg p-0 hover:bg-foreground/5 dark:hover:bg-foreground/10", editing && "touch-none cursor-grab active:cursor-grabbing")}
      {...(editing ? drag.listeners : {})}
      onKeyDown={event => {
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
          event.preventDefault(); event.stopPropagation(); edit()
        }
        const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }
        if (editing && offsets[event.key]) {
          event.preventDefault(); event.stopPropagation()
          shift(offsets[event.key])
        }
      }}
      onContextMenu={event => { event.preventDefault(); event.stopPropagation(); edit() }}
      onClick={event => { event.stopPropagation(); if (!editing) open(item, event.currentTarget) }} />}
    {editing && <Button type="button" size="icon" variant="ghost" aria-label={`Remove ${item.name} from Files`}
      className="nodrag nopan absolute -right-1 -top-1 size-7 items-start justify-end rounded-lg p-0 hover:bg-transparent [@media(pointer:coarse)]:size-11"
      onClick={() => remove(item.id)}>
      <MinusCircleFilled aria-hidden className="size-5 rounded-full bg-card text-destructive ring-2 ring-card" />
    </Button>}
  </li>
}

function PageDot({ page, current, go, editing }: { page: number; current: number; go: (page: number) => void; editing: boolean }) {
  const drop = useDroppable({ id: `page:${page}`, data: { page }, disabled: !editing })
  useEffect(() => {
    if (!drop.isOver || current === page) return
    const timeout = setTimeout(() => go(page), 400)
    return () => clearTimeout(timeout)
  }, [drop.isOver, current, page, go])
  return <Button ref={drop.setNodeRef} variant="ghost" size="icon" type="button"
    aria-label={`Files page ${page + 1}`} aria-current={page === current ? "page" : undefined}
    className="nodrag nopan group/dot h-6 w-6 shrink-0 rounded-full p-0 [@media(pointer:coarse)]:size-11" onClick={() => go(page)}>
    <span aria-hidden className={cn("size-1.5 rounded-full bg-muted-foreground/45 group-hover/dot:bg-foreground", page === current && "bg-foreground", drop.isOver && "ring-2 ring-ring ring-offset-2 ring-offset-card")} />
  </Button>
}

export function DashboardFilePages<T extends Entry>({ entries, size, move, reveal, options, short, ...actions }: TileActions<T> & {
  short: boolean; options: ReactNode; entries: T[]; size: DashboardFilesSize; reveal?: { id: string } | null; move: (id: string, target: string) => void
}) {
  const { columns, rows, capacity } = filesGridForSize(size)
  const viewport = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState(0)
  const [lifted, setLifted] = useState<{ item: T; width: number; height: number } | null>(null)
  const [notice, setNotice] = useState("")
  const id = useId()
  const count = Math.ceil(entries.length / capacity)
  const visibleDots = Math.min(rows === 1 ? 3 : 5, count)
  const current = Math.min(page, count - 1)
  const previous = useRef(capacity)
  const lastReveal = useRef<typeof reveal>(undefined)
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 5 } }))

  const go = useCallback((target: number, instant = false) => {
    const el = viewport.current
    if (!el) return
    const next = Math.min(count - 1, Math.max(0, target))
    const smooth = !instant && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    // Use the actual page offset, because canvas zoom changes screen coordinates.
    const top = (el.children[next] as HTMLElement | undefined)?.offsetTop
    if (top !== undefined) el.scrollTo({ top, behavior: smooth ? "smooth" : "instant" })
    if (!smooth) setPage(next)
  }, [count])
  useLayoutEffect(() => {
    const last = previous.current
    previous.current = capacity
    if (reveal && lastReveal.current !== reveal) {
      const index = entries.findIndex(entry => entry.id === reveal.id)
      if (index >= 0) {
        lastReveal.current = reveal
        go(Math.floor(index / capacity), true)
        return
      }
    }
    if (capacity !== last || current !== page) go(Math.floor(page * last / capacity), true)
  }, [capacity, current, entries, go, page, reveal])
  function reposition(item: T, target: T, focus: boolean) {
    if (item.id === target.id) return
    const index = entries.findIndex(entry => entry.id === target.id)
    move(item.id, target.id)
    go(Math.floor(index / capacity), true)
    setNotice(`${item.name}, position ${index + 1} of ${entries.length}.`)
    if (focus) requestAnimationFrame(() => viewport.current?.querySelector<HTMLButtonElement>(
      `[data-dashboard-file-id="${CSS.escape(item.id)}"] [data-file-tile-trigger]`)?.focus({ preventScroll: true }))
  }

  return <DndContext id={id} sensors={sensors} autoScroll={false} collisionDetection={pointerWithin}
    measuring={{ droppable: { strategy: MeasuringStrategy.WhileDragging } }}
    onDragStart={({ active }) => {
      const item = entries.find(entry => entry.id === active.id)
      const rect = active.rect.current.initial ?? viewport.current?.querySelector<HTMLElement>(`[data-dashboard-file-id="${CSS.escape(String(active.id))}"]`)?.getBoundingClientRect()
      if (item && rect) setLifted({ item, width: rect.width, height: rect.height })
    }}
    onDragCancel={() => setLifted(null)}
    onDragEnd={({ active, over }) => {
      setLifted(null)
      const item = entries.find(entry => entry.id === active.id)
      const target = typeof over?.data.current?.page === "number" ? entries[over.data.current.page * capacity] : entries.find(entry => entry.id === over?.id)
      if (item && target) reposition(item, target, false)
    }}>
    <div className="flex min-h-0 flex-1 items-stretch" data-files-capacity={capacity}>
      <div ref={viewport} className={cn("relative min-h-0 min-w-0 flex-1 snap-y snap-mandatory overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        actions.open && "nodrag nopan nowheel")}
        onScroll={event => {
          const el = event.currentTarget
          if (el.clientHeight) setPage(Math.min(count - 1, Math.round(el.scrollTop / el.clientHeight)))
        }}>
        {Array.from({ length: count }, (_, p) => <ul key={p} aria-label="Recent files" inert={p !== current} aria-hidden={p !== current || undefined}
          className="grid h-full min-h-0 snap-start snap-always justify-items-center gap-x-2 gap-y-2 p-1.5"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
          {Math.abs(p - current) <= 1 && entries.slice(p * capacity, (p + 1) * capacity).map((item, i) =>
            <Tile key={item.id} {...actions} item={item} columns={columns} visible={p === current} shift={delta => {
              const target = entries[p * capacity + i + delta]
              if (target) reposition(item, target, true)
            }} />)}
        </ul>)}
      </div>
      {(options || count > 1) && <div className={cn("nodrag nopan nowheel absolute left-full top-1/2 z-10 ml-1 flex w-7 -translate-y-1/2 flex-col items-center [@media(pointer:coarse)]:w-11",
        short && count > 1 && "[@media(pointer:coarse)]:inset-y-0 [@media(pointer:coarse)]:translate-y-0")}>
        {options && <div className={cn(count > 1 && "absolute bottom-full mb-1", short && count > 1 && "[@media(pointer:coarse)]:static [@media(pointer:coarse)]:mb-0")}>{options}</div>}
        {count > 1 && <nav aria-label="File pages" className={cn("flex flex-col items-center", short && "[@media(pointer:coarse)]:min-h-0 [@media(pointer:coarse)]:overflow-y-auto [@media(pointer:coarse)]:overscroll-contain")}>
          {Array.from({ length: visibleDots }, (_, i) => i + Math.max(0, Math.min(current - Math.floor(visibleDots / 2), count - visibleDots))).map(p =>
            <PageDot key={p} page={p} current={current} go={go} editing={actions.editing} />)}
        </nav>}
      </div>}
      <span role="status" className="sr-only">{notice}</span>
    </div>
    {typeof document !== "undefined" && createPortal(<DragOverlay dropAnimation={null} zIndex={1000}>
      {lifted && <div aria-hidden className={cn(tileLayout, "pointer-events-none rounded-lg bg-card text-card-foreground shadow-lg ring-1 ring-border")}
        style={{ width: lifted.width, height: lifted.height }}><Preview item={lifted.item} thumbnail={actions.renderThumbnail} /></div>}
    </DragOverlay>, document.body)}
  </DndContext>
}
