"use client"

import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { motion, useReducedMotion } from "motion/react"
import ArrowLeftIcon from "lucide-react/dist/esm/icons/arrow-left"
import TableIcon from "lucide-react/dist/esm/icons/table-2"
import { ParticleButton as Button } from "@/components/ui/particle-ui"

export function ShareFormCardFaces({ children, formTitle, disabled = false, renderResponses, open, onOpenChange }: {
  children: ReactNode | ((responsesAction: ReactNode) => ReactNode)
  formTitle: string
  disabled?: boolean
  renderResponses: (onBack: () => void) => ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [localOpen, setLocalOpen] = useState(false)
  const showResponses = open ?? localOpen
  const reduce = useReducedMotion()
  const focus = useRef<boolean | null>(null)
  const [hasFlipped, setHasFlipped] = useState(false)
  const action = useRef<HTMLButtonElement>(null)

  function change(next: boolean) {
    if (disabled) return
    setHasFlipped(true)
    focus.current = next
    if (open === undefined) setLocalOpen(next)
    onOpenChange?.(next)
  }

  useLayoutEffect(() => {
    if (focus.current === showResponses) {
      action.current?.focus({ preventScroll: true })
      focus.current = null
    }
  }, [showResponses])

  const responsesAction = <Button ref={action} type="button" color="primary" size="md" variant="ghost" disabled={disabled}
    className="text-muted-foreground h-7 gap-1.5 rounded-lg px-2 text-xs [@media(pointer:coarse)]:min-h-11"
    onClick={() => change(true)}><TableIcon aria-hidden className="size-3.5" />Responses</Button>

  return <div role="group" aria-label={formTitle} className="min-w-0">
    <motion.div key={showResponses ? "responses" : "form"} className="min-w-0"
      initial={hasFlipped && !reduce ? { rotateY: showResponses ? -75 : 75, opacity: 0 } : false}
      animate={{ rotateY: 0, opacity: 1 }} transition={{ duration: reduce ? 0 : 0.16, ease: "easeOut" }}>
      {showResponses ? <>
        <Button ref={action} type="button" color="primary" size="md" variant="ghost" disabled={disabled}
          className="rounded-full [@media(pointer:coarse)]:min-h-11" onClick={() => change(false)}>
          <ArrowLeftIcon aria-hidden />Back to form
        </Button>
        <div className="min-w-0">{renderResponses(() => change(false))}</div>
      </> : typeof children === "function" ? children(responsesAction) : <div className="relative min-w-0 [&_header:first-of-type]:pr-28">
        {children}
        <div className="absolute right-2 top-0 flex h-11 items-center">{responsesAction}</div>
      </div>}
    </motion.div>
  </div>
}
