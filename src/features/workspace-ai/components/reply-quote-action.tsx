"use client"

import { useEffect, useState, type RefObject, type KeyboardEvent } from "react"
import QuoteIcon from "lucide-react/dist/esm/icons/quote"
import { Button } from "@/components/ui/button"
import { captureReplyPassage, type PassageAnchor } from "../lib/reply-passage"

type Passage = { anchor: PassageAnchor; text: string; left: number; top: number }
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
  const captured = captureReplyPassage(body, range)
  if (!captured) return null
  const frame = body.closest<HTMLElement>("[data-reply-frame]")
  if (!frame) return null
  const end = range.cloneRange()
  if (selection.focusNode) { end.setStart(selection.focusNode, selection.focusOffset); end.collapse(true) }
  const endpoint = end.getBoundingClientRect()
  const at = endpoint.height ? endpoint : range.getBoundingClientRect()
  const container = frame.getBoundingClientRect()
  return { ...captured, left: Math.max(0, Math.min(at.left - container.left, container.width - 126)), top: at.bottom - container.top + 4 }
}

export function navigateReplySelection(event: KeyboardEvent<HTMLDivElement>) {
  const body = event.currentTarget
  if (event.target !== body || event.nativeEvent.isComposing) return
  const selected = document.getSelection()
  if (!selected) return
  if (event.key === "Tab" && !event.shiftKey && !selected.isCollapsed && body.contains(selected.focusNode)) {
    const action = body.closest("[data-reply-frame]")?.querySelector<HTMLButtonElement>("[data-quote-selection]")
    if (action) { event.preventDefault(); action.focus() }
    return
  }
  if (event.altKey || event.metaKey || event.ctrlKey || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return
  if (typeof selected.modify !== "function") return
  const forward = event.key === "ArrowRight" || event.key === "ArrowDown"
  const vertical = event.key === "ArrowUp" || event.key === "ArrowDown"
  if (!body.contains(selected.focusNode) || !body.contains(selected.anchorNode)) selected.collapse(body, forward ? 0 : body.childNodes.length)
  event.preventDefault()
  selected.modify(event.shiftKey ? "extend" : "move", forward ? "forward" : "backward", vertical ? "line" : "character")
  if (!body.contains(selected.focusNode)) selected.extend(body, forward ? body.childNodes.length : 0)
}

export function ReplyQuoteAction({ body, onQuote }: {
  body: RefObject<HTMLDivElement | null>; onQuote: (text: string, anchor: PassageAnchor) => void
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

  function quote(value: Passage) {
    document.getSelection()?.removeAllRanges()
    setPassage(null)
    onQuote(value.text, value.anchor)
  }
  return passage && <Button type="button" data-quote-selection="" variant="secondary" size="sm" aria-label="Quote in chat"
      className="nodrag nopan absolute z-20 gap-1.5 border bg-popover text-popover-foreground shadow-md"
      style={{ left: passage.left, top: passage.top }}
      onPointerDown={event => event.preventDefault()}
      onKeyDown={event => { if (event.key === "Escape") { document.getSelection()?.removeAllRanges(); setPassage(null) } }}
      onClick={() => quote(passage)}><QuoteIcon aria-hidden />Quote in chat</Button>
}
