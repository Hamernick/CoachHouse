"use client"

import { useLayoutEffect, useRef, type ReactNode } from "react"
import { animate, type AnimationPlaybackControls, AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react"

type TaskView = "queue" | "detail" | "creator"

function Pane({ view, children }: { view: TaskView; children: ReactNode }) {
  const present = useIsPresent()
  const reduced = useReducedMotion()
  const offset = reduced ? 0 : view === "queue" ? -6 : 6
  return <motion.div data-task-view={view} inert={!present || undefined} aria-hidden={!present || undefined}
    className={present ? "relative w-full shrink-0" : "pointer-events-none absolute inset-x-0 bottom-0"}
    initial={{ opacity: 0, y: offset }} animate={{ opacity: 1, y: 0 }}
    exit={{ opacity: 0, y: -offset, transition: { duration: reduced ? 0 : 0.12 } }}
    transition={{ duration: reduced ? 0 : 0.22, delay: reduced ? 0 : 0.04, ease: "easeOut" }}>
    {children}
  </motion.div>
}

export function TaskInboxViews({ view, children }: { view: TaskView; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null)
  const lastHeight = useRef(0)
  const reduced = useReducedMotion()
  useLayoutEffect(() => {
    const frame = host.current
    const pane = frame?.querySelector<HTMLElement>(`[data-task-view="${view}"]`)
    if (!frame || !pane) return
    // Between views Motion owns the height. At rest the list and panel share
    // one intrinsic layout, including every frame of a disclosure transition.
    let resizing: AnimationPlaybackControls | undefined
    function resize(from: number, to: number) {
      if (!frame) return
      resizing?.stop()
      frame.style.height = from + "px"
      resizing = animate(from, to, {
        duration: 0.28, ease: [0.32, 0, 0.2, 1],
        onUpdate: value => { frame.style.height = value + "px" },
        onComplete: () => { resizing = undefined; frame.style.removeProperty("height") },
      })
    }
    let target = pane.offsetHeight
    if (!reduced && lastHeight.current && target && lastHeight.current !== target) resize(lastHeight.current, target)
    lastHeight.current = target
    const observer = new ResizeObserver(() => {
      const next = pane.offsetHeight
      if (resizing && next !== target) resize(frame.offsetHeight, next)
      lastHeight.current = target = next
    })
    observer.observe(pane)
    return () => {
      observer.disconnect()
      if (resizing) {
        lastHeight.current = frame.offsetHeight
        resizing.stop()
        frame.style.removeProperty("height")
      }
    }
  }, [view, reduced])
  return <div ref={host} className="relative flex w-full flex-col justify-end overflow-hidden">
    <AnimatePresence initial={false}><Pane key={view} view={view}>{children}</Pane></AnimatePresence>
  </div>
}
