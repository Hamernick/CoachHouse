"use client"

import { useState } from "react"
import ArrowRightToLine from "lucide-react/dist/esm/icons/arrow-right-to-line"
import MoveRight from "lucide-react/dist/esm/icons/move-right"
import WrapText from "lucide-react/dist/esm/icons/wrap-text"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import type { BudgetSheetLayout } from "./budget-sheet"

const modes = [
  { value: "overflow", label: "Overflow text", Icon: MoveRight },
  { value: "wrap", label: "Wrap text", Icon: WrapText },
  { value: "clip", label: "Clip text", Icon: ArrowRightToLine },
] as const

type Props = {
  address: string; value: string; busy?: boolean; layout: BudgetSheetLayout
  onLayoutChange?: (layout: BudgetSheetLayout) => void
  evaluate: (formula: string) => string
  apply?: (value: string) => boolean | void | Promise<boolean | void>
}

export function BudgetSheetToolbar({ layout, onLayoutChange, busy, apply, ...cell }: Props) {
  if (!onLayoutChange && !apply) return null
  return <div className="flex min-h-8 items-center border-b border-border bg-muted/30 px-1">
    {onLayoutChange && <TooltipProvider><ToggleGroup type="single" aria-label="Text display" value={layout.overflow}
      disabled={busy} onValueChange={value => {
        if (value) onLayoutChange({ ...layout, overflow: value as BudgetSheetLayout["overflow"] })
      }}>
      {modes.map(({ value, label, Icon }) => <Tooltip key={value}><TooltipTrigger asChild>
        <ToggleGroupItem value={value} aria-label={label} className="size-7 min-w-7 rounded p-0 text-muted-foreground hover:text-foreground data-[state=on]:bg-accent data-[state=on]:text-accent-foreground">
          <Icon aria-hidden className="size-4" />
        </ToggleGroupItem>
      </TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>)}
    </ToggleGroup></TooltipProvider>}
    {apply && <FormulaBar key={cell.address} {...cell} apply={apply} disabled={Boolean(busy)} />}
  </div>
}

function FormulaBar({ address, value, disabled, evaluate, apply }: Omit<Props, "busy" | "layout" | "onLayoutChange"> & {
  disabled: boolean; apply: NonNullable<Props["apply"]>
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const hint = "Enter a value or formula, such as =SUM(B1:B3). Enter writes the result once using the displayed cells."
  return <div className="ms-1 flex min-w-0 flex-1 flex-wrap items-center border-s border-border text-xs">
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
