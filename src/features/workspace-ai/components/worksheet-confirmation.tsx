"use client"

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import SquarePlusIcon from "lucide-react/dist/esm/icons/square-plus"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ReplyAction } from "./reply-actions"

type Props = {
  label: string
  busy: boolean
  children: (close: () => void) => ReactNode
}

export function WorksheetConfirmation({ label, busy, children }: Props) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [native, setNative] = useState(false)
  useEffect(() => {
    setNative("showPopover" in HTMLElement.prototype && CSS.supports("position-area", "block-end span-inline-end") &&
      CSS.supports("position-try-fallbacks", "flip-block"))
  }, [])

  const dismiss = useCallback(() => {
    panel.current?.hidePopover()
    trigger.current?.focus({ preventScroll: true })
  }, [])

  // A manual popover keeps the placement receipt visible for the entire write.
  useEffect(() => {
    if (!native || !open) return
    const outside = (event: Event) => {
      const path = event.composedPath()
      if (!busy && panel.current && trigger.current && !path.includes(panel.current) && !path.includes(trigger.current))
        panel.current.hidePopover()
    }
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault()
        if (!busy) dismiss()
      }
    }
    document.addEventListener("pointerdown", outside, true)
    document.addEventListener("focusin", outside, true)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("pointerdown", outside, true)
      document.removeEventListener("focusin", outside, true)
      document.removeEventListener("keydown", escape)
    }
  }, [native, open, busy, dismiss])

  const icon = <SquarePlusIcon aria-hidden />
  if (!native) return <Popover open={open} onOpenChange={next => { if (!busy) setOpen(next) }}>
    <PopoverTrigger asChild><ReplyAction label={label} tooltip="Add to workspace">{icon}</ReplyAction></PopoverTrigger>
    <PopoverContent align="start" aria-label={label} className="space-y-3">{children(() => setOpen(false))}</PopoverContent>
  </Popover>

  function cycleTab(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || event.ctrlKey || event.metaKey || event.altKey) return
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled")
    const first = buttons[0], last = buttons[buttons.length - 1]
    if (!first || (event.shiftKey ? event.target === first : event.target === last)) {
      event.preventDefault()
      const next = event.shiftKey ? last : first
      next?.focus()
    }
  }
  return <>
    <ReplyAction ref={trigger} label={label} tooltip="Add to workspace" popoverTarget={id}
      aria-expanded={open} aria-controls={id} aria-haspopup="dialog"
      onClick={event => { if (busy) event.preventDefault() }}>{icon}</ReplyAction>
    <div id={id} ref={panel} popover="manual" role="dialog" aria-label={label} tabIndex={-1}
      onKeyDown={cycleTab}
      onToggle={event => {
        const visible = event.currentTarget.matches(":popover-open")
        setOpen(visible)
        if (visible) event.currentTarget.querySelector("button")?.focus({ preventScroll: true })
      }}
      className="fixed z-50 m-0 w-72 space-y-3 rounded-md border bg-popover p-4 text-popover-foreground shadow-md outline-hidden"
      style={{ inset: "auto", maxWidth: "calc(100vw - 8px)", positionArea: "block-end span-inline-end", positionTryFallbacks: "flip-block, flip-inline, flip-block flip-inline, block-end span-all, block-start span-all", marginBlock: 4 }}>
      {children(dismiss)}
    </div>
  </>
}
