"use client"

import { useState, type ComponentType } from "react"
import AlignCenter from "lucide-react/dist/esm/icons/align-center"
import AlignLeft from "lucide-react/dist/esm/icons/align-left"
import AlignRight from "lucide-react/dist/esm/icons/align-right"
import Bold from "lucide-react/dist/esm/icons/bold"
import DollarSign from "lucide-react/dist/esm/icons/dollar-sign"
import Percent from "lucide-react/dist/esm/icons/percent"
import Redo2 from "lucide-react/dist/esm/icons/redo-2"
import Undo2 from "lucide-react/dist/esm/icons/undo-2"
import ArrowRightToLine from "lucide-react/dist/esm/icons/arrow-right-to-line"
import MoveRight from "lucide-react/dist/esm/icons/move-right"
import WrapText from "lucide-react/dist/esm/icons/wrap-text"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import type { BudgetSheetLayout } from "./budget-sheet"

const display = {
  wrap: { Icon: WrapText, next: "clip" },
  clip: { Icon: ArrowRightToLine, next: "overflow" },
  overflow: { Icon: MoveRight, next: "wrap" },
} as const
const alignment = {
  left: { Icon: AlignLeft, next: "center" },
  center: { Icon: AlignCenter, next: "right" },
  right: { Icon: AlignRight, next: "left" },
} as const

export type BudgetSheetToolbarTools = {
  bold: boolean; align: keyof typeof alignment; number: "plain" | "currency" | "percent"
  canUndo: boolean; canRedo: boolean
  onBold: () => void; onAlign: () => void; onCurrency: () => void
  onPercent: () => void; onUndo: () => void; onRedo: () => void
}

type Props = {
  address: string; value: string; busy?: boolean; layout: BudgetSheetLayout; tools?: BudgetSheetToolbarTools
  onLayoutChange?: (layout: BudgetSheetLayout) => void
  evaluate: (formula: string) => string
  apply?: (value: string) => boolean | void | Promise<boolean | void>
}

function ToolButton({ icon: Icon, label, hint = label, pressed, disabled, onClick }: {
  icon: ComponentType<{ className?: string }>; label: string; hint?: string; pressed?: boolean; disabled?: boolean; onClick: () => void
}) {
  return <Tooltip><TooltipTrigger asChild>
    <Button type="button" variant="ghost" size="icon" disabled={disabled} onClick={onClick}
      aria-label={label} aria-pressed={pressed}
      className="size-7 shrink-0 rounded-sm p-0 text-muted-foreground hover:text-foreground aria-pressed:bg-accent aria-pressed:text-accent-foreground">
      <Icon aria-hidden className="size-4" />
    </Button>
  </TooltipTrigger><TooltipContent>{hint}</TooltipContent></Tooltip>
}

export function BudgetSheetToolbar({ layout, onLayoutChange, busy, apply, tools, ...cell }: Props) {
  if (!onLayoutChange && !tools && !apply) return null
  const mode = display[layout.overflow]
  const align = tools && alignment[tools.align]
  return <div className="flex min-h-8 flex-wrap items-center gap-x-1 border-b border-border bg-muted/30 px-1 py-0.5">
    {(tools || onLayoutChange) && <TooltipProvider><div role="group" aria-label="Table formatting" className="flex flex-wrap items-center">
      {tools && <>
        <ToolButton icon={Undo2} label="Undo" disabled={busy || !tools.canUndo} onClick={tools.onUndo} />
        <ToolButton icon={Redo2} label="Redo" disabled={busy || !tools.canRedo} onClick={tools.onRedo} />
        <span aria-hidden className="mx-1 h-4 border-s border-border" />
        <ToolButton icon={Bold} label="Bold" hint={tools.bold ? "Remove bold" : "Apply bold"} pressed={tools.bold} disabled={busy} onClick={tools.onBold} />
        <ToolButton icon={DollarSign} label="Currency" hint={tools.number === "currency" ? "Remove currency format" : "Format as currency"}
          pressed={tools.number === "currency"} disabled={busy} onClick={tools.onCurrency} />
        <ToolButton icon={Percent} label="Percent" hint={tools.number === "percent" ? "Remove percent format" : "Format as percent"}
          pressed={tools.number === "percent"} disabled={busy} onClick={tools.onPercent} />
      </>}
      {tools && align && <ToolButton icon={align.Icon} label={`Alignment: ${tools.align}. Switch to ${align.next}`}
        disabled={busy} onClick={tools.onAlign} />}
      {onLayoutChange && <ToolButton icon={mode.Icon} label={`Text display: ${layout.overflow}. Switch to ${mode.next}`}
        disabled={busy} onClick={() => onLayoutChange({ ...layout, overflow: mode.next })} />}
    </div></TooltipProvider>}
    {apply && <FormulaBar key={cell.address} {...cell} apply={apply} disabled={Boolean(busy)} />}
  </div>
}

function FormulaBar({ address, value, disabled, evaluate, apply }: Omit<Props, "busy" | "layout" | "onLayoutChange" | "tools"> & {
  disabled: boolean; apply: NonNullable<Props["apply"]>
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const hint = "Enter a value or formula, such as =SUM(B1:B3). Enter writes the result once using the displayed cells."
  return <div className="flex min-w-0 flex-[1_1_9rem] flex-wrap items-center border-s border-border text-xs">
    <span className="shrink-0 px-2 font-mono text-muted-foreground">{address}</span>
    <span aria-hidden className="font-serif text-sm italic text-muted-foreground" title={hint}>ƒx</span>
    <input aria-label={`Formula bar, ${address}`} title={hint} value={draft ?? value} readOnly={disabled || saving} aria-invalid={Boolean(error)}
      className="h-7 min-w-0 flex-1 bg-transparent px-2 font-mono outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
      onChange={e => { setDraft(e.target.value); setError("") }}
      onKeyDown={async e => {
        if (e.nativeEvent.isComposing) return
        if (e.key === "Escape") { setDraft(null); setError(""); return }
        if (e.key !== "Enter" || draft === null || disabled || saving) return
        e.preventDefault()
        try {
          const next = draft.startsWith("=") ? evaluate(draft) : draft
          setSaving(true)
          if (await apply(next) === false) { setError("Could not save this cell."); return }
          setDraft(null); setError("")
        } catch (reason) { setError(reason instanceof Error ? reason.message : "Check formula syntax.") }
        finally { setSaving(false) }
      }} />
    {error && <span role="alert" className="w-full px-2 py-1 text-xs text-destructive">{error}</span>}
  </div>
}
