"use client"

import { useState, type ComponentProps } from "react"

export const budgetColumns = [{ key: "category", label: "Category" }, { key: "amount", label: "Amount (USD)" }] as const

export function budgetCellDisplay(value: string, numeric: boolean) {
  return numeric && value.trim() && Number.isFinite(Number(value)) ? Number(value).toLocaleString() : value
}

// The invisible text sizes the column exactly as a read-only table cell does.
export function BudgetCellInput({ value, ...props }: ComponentProps<"input"> & { value: string }) {
  const [focused, setFocused] = useState(false)
  const display = budgetCellDisplay(value, props.inputMode === "decimal")
  return <span className="relative block min-w-[3ch]">
    <span aria-hidden className="invisible">{display || "0"}</span>
    <input {...props} value={focused ? value : display} title={display}
      className="absolute inset-0 h-full w-full min-w-0 truncate rounded-sm border-0 bg-transparent p-0 text-inherit outline-none focus-visible:bg-background focus-visible:ring-2 focus-visible:ring-ring aria-invalid:ring-1 aria-invalid:ring-destructive"
      onFocus={event => { setFocused(true); props.onFocus?.(event) }}
      onBlur={event => { setFocused(false); props.onBlur?.(event) }} />
  </span>
}
