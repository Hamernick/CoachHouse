"use client"

import { useEffect, useState, type RefObject } from "react"
import QuoteIcon from "lucide-react/dist/esm/icons/quote"
import { Button } from "@/components/ui/button"
import { ReplyAction } from "./reply-actions"

type Passage = { text: string; left: number; top: number }
type Listener = (selection: Selection | null) => void
const listeners = new Map<Element, Listener>()
let activeBody: Element | null = null

function elementFor(node: Node | null) {
  return node instanceof Element ? node : node?.parentElement ?? null
}

// Only the selected reply and its predecessor need to update when a range moves.
function selectionChanged() {
  const selection = document.getSelection()
  const range = selection?.rangeCount === 1 && !selection.isCollapsed ? selection.getRangeAt(0) : null
  const body = range && elementFor(range.commonAncestorContainer)?.closest("[data-reply-quote-body]")
  const footer = document.activeElement?.closest('[data-slot="message-footer"]')
  if (!body && selection?.isCollapsed && footer && activeBody?.closest("[data-reply-frame]")?.contains(footer)) return
  if (activeBody !== body && activeBody) listeners.get(activeBody)?.(null)
  activeBody = body ?? null
  if (body && selection) listeners.get(body)?.(selection)
}

function focusChanged(event: FocusEvent) {
  if (!activeBody || !(event.target instanceof Node) || activeBody.closest("[data-reply-frame]")?.contains(event.target)) return
  listeners.get(activeBody)?.(null)
  activeBody = null
}

function passageFor(body: HTMLElement, selection: Selection): Passage | null {
  const range = selection.getRangeAt(0)
  if (!body.contains(range.startContainer) || !body.contains(range.endContainer)) return null
  if (elementFor(range.startContainer)?.closest("[data-quote-exclude]") || elementFor(range.endContainer)?.closest("[data-quote-exclude]")) return null
  const excluded = [...body.querySelectorAll("[data-quote-exclude]")].filter(control => range.intersectsNode(control))
  let text = selection.toString()
  if (excluded.length) {
    const tail = range.cloneRange()
    const pieces = excluded.map(control => {
      const part = tail.cloneRange()
      part.setEndBefore(control)
      tail.setStartAfter(control)
      return part.toString()
    })
    text = [...pieces, tail.toString()].map(part => part.trim()).filter(Boolean).join("\n\n")
  }
  text = text.trim()
  if (!text) return null
  const frame = body.closest<HTMLElement>("[data-reply-frame]")
  if (!frame) return null
  const end = range.cloneRange()
  if (selection.focusNode) { end.setStart(selection.focusNode, selection.focusOffset); end.collapse(true) }
  const endpoint = end.getBoundingClientRect()
  const at = endpoint.height ? endpoint : range.getBoundingClientRect()
  const container = frame.getBoundingClientRect()
  return { text, left: Math.max(0, Math.min(at.left - container.left, container.width - 126)), top: at.bottom - container.top + 4 }
}

export function ReplyQuoteAction({ body, text, onQuote }: {
  body: RefObject<HTMLDivElement | null>; text: string; onQuote: (text: string) => void
}) {
  const [passage, setPassage] = useState<Passage | null>(null)
  useEffect(() => {
    const target = body.current
    if (!target) return
    if (!listeners.size) {
      document.addEventListener("selectionchange", selectionChanged)
      document.addEventListener("focusin", focusChanged)
    }
    listeners.set(target, selection => setPassage(selection ? passageFor(target, selection) : null))
    return () => {
      listeners.delete(target)
      if (activeBody === target) activeBody = null
      if (!listeners.size) {
        document.removeEventListener("selectionchange", selectionChanged)
        document.removeEventListener("focusin", focusChanged)
      }
    }
  }, [body])

  function quote(value: string) {
    document.getSelection()?.removeAllRanges()
    setPassage(null)
    onQuote(value)
  }
  return <>
    {passage && <Button type="button" variant="secondary" size="sm" aria-label="Quote in chat"
      className="nodrag nopan absolute z-20 gap-1.5 border bg-popover text-popover-foreground shadow-md"
      style={{ left: passage.left, top: passage.top }}
      onPointerDown={event => event.preventDefault()}
      onKeyDown={event => { if (event.key === "Escape") { document.getSelection()?.removeAllRanges(); setPassage(null) } }}
      onClick={() => quote(passage.text)}><QuoteIcon aria-hidden />Quote in chat</Button>}
    <ReplyAction label="Quote reply in chat" tooltip="Quote full reply in chat" onClick={() => quote(text)}><QuoteIcon aria-hidden /></ReplyAction>
  </>
}
