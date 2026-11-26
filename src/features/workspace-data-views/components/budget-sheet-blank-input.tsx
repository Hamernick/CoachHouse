"use client"

import { useRef, useState } from "react"

type Props = {
  label: string; header?: boolean; busy?: boolean; maxLength?: number
  commit: (value: string) => boolean | Promise<boolean>
  canMove?: (direction: "down" | "up" | "next" | "previous") => boolean
  move?: (direction: "down" | "up" | "next" | "previous") => void
}

export function BudgetSheetBlankInput({ label, header, busy, maxLength, commit, move, canMove }: Props) {
  const [draft, setDraft] = useState("")
  const [failed, setFailed] = useState(false)
  const saving = useRef(false)
  const cancelled = useRef(false)
  async function save() {
    if (cancelled.current || !draft.trim()) { setDraft(""); return true }
    if (busy || saving.current) return false
    saving.current = true
    try {
      const saved = await commit(draft)
      setFailed(!saved)
      if (saved) setDraft("")
      return saved
    } catch { setFailed(true); return false }
    finally { saving.current = false }
  }
  return <input aria-label={label} value={draft} readOnly={busy} aria-invalid={failed} maxLength={maxLength}
    className={header
      ? "absolute inset-y-0 right-1 w-[calc(50%-0.5rem)] min-w-0 bg-transparent text-xs outline-none focus:z-10 focus:left-0 focus:right-0 focus:w-full focus:bg-muted focus:px-2 focus:ring-1 focus:ring-inset focus:ring-ring"
      : "absolute inset-0 size-full min-w-0 bg-transparent px-2 text-inherit outline-none"}
    style={header ? undefined : { textAlign: "inherit", fontWeight: "inherit" }}
    onFocus={() => { cancelled.current = false }}
    onChange={event => { cancelled.current = false; setDraft(event.target.value); setFailed(false) }}
    onBlur={() => { void save() }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return
      if (event.key === "Escape") {
        event.preventDefault()
        cancelled.current = true
        setDraft(""); setFailed(false)
        event.currentTarget.blur()
        return
      }
      if (event.key !== "Enter" && (event.key !== "Tab" || !move)) return
      const input = event.currentTarget
      const direction = event.key === "Enter" ? (event.shiftKey ? "up" : "down") : (event.shiftKey ? "previous" : "next")
      if (event.key === "Tab" && canMove && !canMove(direction)) return
      event.preventDefault()
      void save().then(saved => {
        if (!saved) return
        // The native writer may replace the blank slot with a saved editor.
        cancelled.current = true
        if (document.activeElement !== input && document.activeElement !== document.body) return
        if (move) requestAnimationFrame(() => move(direction))
        else input.blur()
      })
    }} />
}
