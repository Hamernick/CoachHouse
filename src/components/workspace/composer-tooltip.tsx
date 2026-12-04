"use client"

import { useState, type ReactElement } from "react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export function ComposerTooltip({ label, children }: { label: string; children: ReactElement }) {
  const [open, setOpen] = useState(false)
  return (
    <Tooltip open={open} onOpenChange={setOpen} delayDuration={300}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      {/* Release the dismissal layer as soon as focus moves into a picker or panel. */}
      {open && <TooltipContent side="top" sideOffset={6}>{label}</TooltipContent>}
    </Tooltip>
  )
}
