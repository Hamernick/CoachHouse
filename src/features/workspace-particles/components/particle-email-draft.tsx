"use client"

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import CopyIcon from "lucide-react/dist/esm/icons/copy"
import RedoIcon from "lucide-react/dist/esm/icons/redo-2"
import UndoIcon from "lucide-react/dist/esm/icons/undo-2"
import type { EmailRecipients } from "@/lib/roadmap/email-recipients"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"

export type ParticleEmailDraftValue = EmailRecipients & { subject: string; body: string }

type AddressField = keyof EmailRecipients
const addresses = { from: "From", to: "To", cc: "Cc", bcc: "Bcc" } as const
const flatField = "min-w-0 rounded-sm border-0 bg-transparent px-0 shadow-none dark:bg-transparent dark:text-foreground"
const iconButton = "size-8 rounded-full text-muted-foreground hover:text-foreground [@media(pointer:coarse)]:size-11"

type Props = {
  title: string
  value: ParticleEmailDraftValue
  onChange?: (value: ParticleEmailDraftValue) => void
  disabled?: boolean
  children?: ReactNode
}

export function ParticleEmailDraft({ title, value, onChange, disabled, children }: Props) {
  const [expanded, setExpanded] = useState(false)
  const [visible, setVisible] = useState({ cc: false, bcc: false })
  const [feedback, setFeedback] = useState("")
  const [history, setHistory] = useState<{ past: ParticleEmailDraftValue[]; future: ParticleEmailDraftValue[] }>({ past: [], future: [] })
  const lastEdit = useRef<{ field: keyof ParticleEmailDraftValue; time: number } | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const recipientButton = useRef<HTMLButtonElement>(null)
  const focusNext = useRef<AddressField | "summary" | null>(null)
  const id = useId()

  useEffect(() => {
    if (feedback !== "Email copied.") return
    const timer = window.setTimeout(() => setFeedback(""), 1800)
    return () => window.clearTimeout(timer)
  }, [feedback])

  useLayoutEffect(() => {
    const field = focusNext.current
    if (field === "summary") recipientButton.current?.focus()
    else if (field) panel.current?.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus()
    focusNext.current = null
  }, [expanded, visible])

  useEffect(() => {
    if (!expanded) return
    function collapseOutside(event: PointerEvent) {
      if (event.target instanceof Node && !panel.current?.contains(event.target)) setExpanded(false)
    }
    document.addEventListener("pointerdown", collapseOutside, true)
    return () => document.removeEventListener("pointerdown", collapseOutside, true)
  }, [expanded])

  function edit(field: keyof ParticleEmailDraftValue, text: string) {
    if (!onChange || disabled || value[field] === text) return
    const now = Date.now()
    const group = lastEdit.current?.field === field && now - lastEdit.current.time < 750
    lastEdit.current = { field, time: now }
    setHistory(current => ({ past: group ? current.past : [...current.past.slice(-99), value], future: [] }))
    setFeedback("")
    onChange({ ...value, [field]: text })
  }

  function restore(redo: boolean) {
    const next = (redo ? history.future : history.past).at(-1)
    if (!onChange || disabled || !next) return
    lastEdit.current = null
    setHistory(redo ? { past: [...history.past, value], future: history.future.slice(0, -1) }
      : { past: history.past.slice(0, -1), future: [...history.future, value] })
    setFeedback("")
    onChange(next)
  }

  async function copy() {
    const headers = (Object.keys(addresses) as AddressField[]).filter(key => value[key].trim())
      .map(key => `${addresses[key]}: ${value[key]}`)
    if (value.subject) headers.push(`Subject: ${value.subject}`)
    try {
      await navigator.clipboard.writeText([headers.join("\n"), value.body].filter(Boolean).join("\n\n"))
      setFeedback("Email copied.")
    } catch { setFeedback("Copy failed. Try again.") }
  }

  function address(field: AddressField, actions?: ReactNode) {
    return <div className="flex min-h-9 items-center gap-2 border-b border-border/60">
      <label htmlFor={id + field} className="shrink-0">{addresses[field]}</label>
      <Input id={id + field} name={field} className={flatField + " h-9 flex-1"} value={value[field]} readOnly={!onChange}
        autoComplete="off" maxLength={1000} disabled={disabled} onChange={event => edit(field, event.target.value)} />
      {actions}
    </div>
  }

  const recipients = [value.to, value.cc, value.bcc].filter(Boolean).join(", ")
  const hasHistory = history.past.length > 0 || history.future.length > 0
  return <section aria-label="Email draft" className="nodrag nopan min-w-0 px-4 pb-3 text-sm leading-relaxed text-foreground"
    onBlur={() => { lastEdit.current = null }}
    onKeyDown={event => {
      if (!onChange || disabled || event.nativeEvent.isComposing || event.altKey || !(event.metaKey || event.ctrlKey)) return
      const key = event.key.toLowerCase()
      if (key === "z" || (key === "y" && event.ctrlKey)) {
        event.preventDefault(); event.stopPropagation(); restore(key === "y" || event.shiftKey)
      }
    }}>
    <header className="flex min-h-12 min-w-0 items-center justify-between gap-2">
      <span className="min-w-0 truncate text-sm font-medium text-muted-foreground" title={title}>{title || "Email draft"}</span>
      <div role="group" aria-label="Email actions" className="flex shrink-0 items-center">
        {onChange && hasHistory && <>
          <Button type="button" variant="ghost" size="icon" className={iconButton} title="Undo" aria-label="Undo"
            disabled={disabled || !history.past.length} onClick={() => restore(false)}><UndoIcon aria-hidden /></Button>
          <Button type="button" variant="ghost" size="icon" className={iconButton} title="Redo" aria-label="Redo"
            disabled={disabled || !history.future.length} onClick={() => restore(true)}><RedoIcon aria-hidden /></Button>
          <span aria-hidden className="mx-1 h-4 border-l" />
        </>}
        <Button type="button" variant="ghost" size="icon" className={iconButton} aria-label="Copy email" title="Copy email"
          onClick={() => void copy()}>{feedback === "Email copied." ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}</Button>
      </div>
    </header>
    <div ref={panel} onBlur={event => {
      if (expanded && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setExpanded(false)
    }} onKeyDown={event => {
      if (expanded && event.key === "Escape") {
        event.stopPropagation(); focusNext.current = "summary"; setExpanded(false)
      }
    }}>
      {expanded ? <div id={id + "addresses"}>
        {address("from")}
        {address("to", <div className="flex shrink-0 gap-1">
          {(["cc", "bcc"] as const).filter(key => !visible[key] && !value[key]).map(key =>
            <Button key={key} type="button" variant="ghost" size="sm" className="px-1 text-muted-foreground"
              disabled={disabled || !onChange} onClick={() => {
                focusNext.current = key; setVisible(current => ({ ...current, [key]: true }))
              }}>{addresses[key]}</Button>)}
        </div>)}
        {(visible.cc || value.cc) && address("cc")}
        {(visible.bcc || value.bcc) && address("bcc")}
      </div> : <Button type="button" ref={recipientButton} variant="ghost" aria-label="Recipients" aria-expanded={expanded}
        className="h-9 w-full justify-start rounded-none border-b border-border/60 px-0 text-left font-normal text-muted-foreground hover:bg-transparent"
        onClick={() => { focusNext.current = "to"; setExpanded(true) }}><span className="truncate">{recipients || "Recipients"}</span></Button>}
    </div>
    <div className="border-b border-border/60">
      {onChange ? <Input aria-label="Subject" placeholder="Subject" className={flatField + " h-11"} maxLength={100}
        disabled={disabled} value={value.subject} onChange={event => edit("subject", event.target.value)} />
        : <p className="break-words py-2.5">{value.subject || "Subject"}</p>}
    </div>
    {onChange ? <Textarea aria-label="Email body" placeholder="Start writing" rows={1} maxLength={1200}
      className={flatField + " mt-3 min-h-7 resize-none py-0 leading-relaxed md:text-sm"} disabled={disabled}
      value={value.body} onChange={event => edit("body", event.target.value)} />
      : <div className="min-w-0 break-words pt-3">{children ?? <p className="whitespace-pre-wrap">{value.body}</p>}</div>}
    <span role="status" className={feedback.startsWith("Copy failed") ? "text-xs text-destructive" : "sr-only"}>{feedback}</span>
  </section>
}
