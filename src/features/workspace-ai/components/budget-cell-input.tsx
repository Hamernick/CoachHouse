"use client"

import type { ComponentProps } from "react"
import { budgetCellDisplay } from "@/features/workspace-data-views/client"

export function BudgetCellInput({ value, ...props }: ComponentProps<"input"> & { value: string }) {
  const display = budgetCellDisplay(value, props.inputMode === "decimal")
  return <span className="group/cell">
    <span aria-hidden className="group-focus-within/cell:invisible">{display || "\u00a0"}</span>
    <input {...props} value={value} title={display}
      className="absolute inset-0 h-full w-full min-w-0 border-0 bg-transparent px-3 text-inherit opacity-0 outline-none focus:opacity-100 aria-invalid:ring-1 aria-invalid:ring-inset aria-invalid:ring-destructive"
      style={{ textAlign: "inherit" }} />
  </span>
}
