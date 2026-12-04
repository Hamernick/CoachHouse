"use client"

import { useRef, type ReactNode } from "react"
import { motion, useDragControls, useMotionValue, useReducedMotion, useTransform } from "motion/react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { InboxItem } from "@/lib/workspace/task-inbox-store"

// Adapted from lab.xevrion.dev/r/swipe-deck.json for live, interactive checklist cards.
export function TaskDeck({ activeId, queue, onSelect, children }: {
  activeId: string; queue: InboxItem[]; onSelect: (item: InboxItem) => void; children: ReactNode
}) {
  const controls = useDragControls()
  const x = useMotionValue(0)
  const reduced = useReducedMotion()
  const rotate = useTransform(x, [-240, 0, 240], [-8, 0, 8])
  const index = queue.findIndex(task => task.id === activeId)
  const multiple = queue.length > 1 && index >= 0
  const frame = useRef<HTMLDivElement>(null)
  function move(by: number) {
    if (!multiple) return
    x.jump(0)
    onSelect(queue[(index + by + queue.length) % queue.length])
  }
  return <div ref={frame} tabIndex={multiple ? 0 : undefined} role="group" aria-label="Selected task" className="relative w-full focus-visible:outline-ring"
    onKeyDown={event => {
      if (!multiple || event.target !== frame.current) return
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") { event.preventDefault(); move(event.key === "ArrowRight" ? 1 : -1) }
    }}>
    <motion.div key={activeId} initial={{ opacity: reduced ? 1 : 0 }} animate={{ opacity: 1 }} transition={{ duration: reduced ? 0 : 0.16 }} drag={multiple ? "x" : false} dragControls={controls} dragListener={false} dragMomentum={false}
      dragConstraints={{ left: 0, right: 0 }} dragElastic={0.45} dragSnapToOrigin
      onPointerDown={event => {
        if (multiple && !((event.target as Element).closest("button,a,input,label,textarea,select,pre"))) controls.start(event)
      }}
      onDragEnd={(_, info) => {
        if (Math.abs(info.offset.x) > 120 || Math.abs(info.velocity.x) > 400) move(info.offset.x < 0 ? 1 : -1)
      }} style={{ x, rotate: reduced ? 0 : rotate }} className="relative origin-bottom touch-pan-y">
      {children}
    </motion.div>
    {multiple && <div className="relative mb-2 flex items-center justify-center gap-2">
      <Button variant="ghost" size="icon" className="size-8" aria-label="Previous task" onClick={() => move(-1)}><ChevronLeft /></Button>
      <span className="text-xs tabular-nums text-muted-foreground">{index + 1} / {queue.length}</span>
      <Button variant="ghost" size="icon" className="size-8" aria-label="Next task" onClick={() => move(1)}><ChevronRight /></Button>
    </div>}
  </div>
}
