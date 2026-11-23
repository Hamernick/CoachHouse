"use client"

import { useEffect, useId, useRef, useState } from "react"
import type { CommandsOption } from "@openai/chatkit-react"
import Paperclip from "lucide-react/dist/esm/icons/paperclip"
import ArrowUp from "lucide-react/dist/esm/icons/arrow-up"
import Square from "lucide-react/dist/esm/icons/square"
import { Button } from "@/components/ui/button"
import { ParticleTextarea } from "@/components/ui/particle-ui"
import type { ComposerContextItem, ComposerContextSelection } from "@/lib/workspace/composer-context"
import type { NewObjectiveTarget } from "../research-types"
import { draftSegments, privateAttachment, sourceParts, type ManagedChatDraft } from "../lib/managed-chat-draft"
import { restoreWorkspaceComposerSources } from "../context-actions"
import { useComposerContext } from "./use-composer-context"

type Props = {
  target: NewObjectiveTarget; root: string | null; draft: ManagedChatDraft; change: (next: Partial<ManagedChatDraft>) => void
  commands?: CommandsOption; openDocument?: () => void; frozen: boolean; sendDisabled: boolean; running: boolean; stopping: boolean
  sources: "native" | "all" | "none"; onSend: (sources: ComposerContextSelection[]) => void
  onStop: () => void; error: (text: string) => void
}
type MenuItem = { id: string; label: string; choose: () => void }

export function ManagedChatComposer({ target, root, draft, change, commands, openDocument, sources, frozen, sendDisabled, running, stopping, onSend, onStop, error }: Props) {
  const field = useRef<HTMLTextAreaElement>(null), picker = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [restoreVersion, retryRestore] = useState(0), [restoreError, setRestoreError] = useState(false)
  const uploading = useRef<AbortController | null>(null)
  const [items, setItems] = useState<MenuItem[]>([]), [index, setIndex] = useState(0)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const menuId = useId()
  const context = useComposerContext(target, sanitize => {
    const next = sanitize(draft.text)
    if (next !== draft.text && !draft.parts) {
      const parts = draftSegments(draft)
      change({ text: parts?.map(p => typeof p === "string" ? p : "[Selected source]").join("") ?? next, parts, refs: [] })
    }
  })
  const match = /(?:^|\s)([@/])([^@/\n{}]*)$/.exec(draft.text)
  const symbol = match?.[1], query = match?.[2] ?? ""
  const text = draft.text
  const live = useRef({ context, change, commands, openDocument, error, text, frozen })
  live.current = { context, change, commands, openDocument, error, text, frozen }
  const search = context.control.search
  useEffect(() => {
    const parts = draft.parts
    if (!parts) return
    let current = true
    setRestoreError(false)
    const refs = sourceParts(parts)
    void restoreWorkspaceComposerSources(target, refs).then(authorized => {
      if (!current) return
      if (authorized.length !== refs.length) throw new Error("Source unavailable")
      const tokens = authorized.map(item => {
        const selected = live.current.context.control.select({ ...item, available: true, group:
          item.id.startsWith("person:") ? "People" : /^(document|file):/.test(item.id) ? "Documents" : "Particles" })
        return { token: selected.token, id: selected.id, revision: selected.revision }
      })
      const text = parts.map(part => typeof part === "string" ? part : tokens.find(token => token.id === part.id)!.token).join("")
      if (text.length > 2000) throw new Error("Updated source titles exceed the message limit")
      live.current.change({ text, parts: null, refs: tokens })
    }).catch(() => { if (current) setRestoreError(true) })
    return () => { current = false }
  }, [draft.parts, target, restoreVersion])
  useEffect(() => {
    let current = true
    setItems([]); setIndex(0)
    if (dismissed === text || frozen || !symbol || (symbol === "@" && sources === "none")) return
    function removeQuery() { return text.slice(0, -(query.length + 1)) }
    function selectSource(item: ComposerContextItem) {
      try {
        const selected = live.current.context.control.select(item)
        live.current.change({ text: removeQuery() + selected.token + " ", refs: [...draft.refs.filter(ref => ref.id !== selected.id), selected] })
        field.current?.focus()
      } catch { live.current.error("Context changed. Select the source again.") }
    }
    async function load() {
      const options: MenuItem[] = []
      if (symbol === "@") {
        const result = await search(query)
        options.push(...result.items.filter(item => item.available && (sources !== "native" || item.id.startsWith("document:")))
          .map(item => ({ id: item.id, label: item.title, choose: () => selectSource(item) })))
      } else {
        const values = await live.current.commands?.onSearch?.(query) ?? []
        for (const value of values) options.push({ id: value.id, label: value.label, choose: () => {
          live.current.change({ text: removeQuery() })
          void live.current.commands?.onSelect?.(value).catch(() => live.current.error("Command unavailable."))
        } })
        if (live.current.openDocument && "work on a document".includes(query.toLowerCase())) options.push({
          id: "work-on-document", label: "Work on a document…", choose: () => { live.current.change({ text: removeQuery() }); live.current.openDocument?.() },
        })
      }
      if (current) setItems(options)
    }
    void load().catch(() => { if (current) live.current.error("Suggestions could not be loaded.") })
    return () => { current = false }
  }, [text, symbol, query, dismissed, sources, search, frozen, draft.refs])
  useEffect(() => () => { uploading.current?.abort() }, [])
  async function upload(files: FileList | null) {
    if (!files?.length || frozen || draft.attempt || uploading.current) return
    if (files.length !== 1 || draft.attachment) return error("Attach one file at a time.")
    const file = files[0]
    if (!/\.(txt|md|csv)$/i.test(file.name) || file.size > 8000 || !file.size)
      return error("Choose a small UTF-8 text, Markdown or CSV file. The message and file must fit in 2,000 characters.")
    const controller = new AbortController()
    uploading.current = controller; setBusy(true); error("")
    try {
      const data = new FormData()
      data.set("file", file); data.set("target", JSON.stringify(target)); data.set("uploadScope", draft.id)
      if (root) data.set("rootId", root)
      const response = await fetch("/api/workspace-ai/attachments", { method: "POST", body: data, signal: controller.signal })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || "Upload failed.")
      const ref = privateAttachment.parse(result.reference)
      if (!controller.signal.aborted && !live.current.frozen) change({ attachment: ref, fileName: result.name })
    } catch (cause) {
      if (!controller.signal.aborted) error(cause instanceof Error ? cause.message : "Upload failed.")
    } finally {
      if (!controller.signal.aborted) setBusy(false)
      uploading.current = null
    }
  }
  const locked = frozen || Boolean(draft.attempt) || Boolean(draft.parts)
  function submit() {
    if (sendDisabled || frozen || draft.parts || busy || !draft.text.trim() || context.control.access?.checking) return
    const selected = context.control.selected.filter(item => draft.text.includes(item.token) && context.control.access?.allows(item))
    onSend(selected)
  }
  return <form aria-label="Chat composer" className="nodrag nopan nowheel relative flex min-w-0 flex-col gap-1 rounded-2xl border border-border bg-background p-2 shadow-none"
    onSubmit={event => { event.preventDefault(); submit() }}
    onDragOver={event => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.stopPropagation() } }}
    onDrop={event => { if (event.dataTransfer.files.length) { event.preventDefault(); event.stopPropagation(); void upload(event.dataTransfer.files) } }}
    onPaste={event => { if (event.clipboardData.files.length) { event.preventDefault(); void upload(event.clipboardData.files) } }}>
    {items.length > 0 && <div id={menuId} role="listbox" aria-label={symbol === "@" ? "Context" : "Commands"} className="absolute inset-x-0 bottom-full z-20 max-h-52 overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground">
      {items.map((item, i) => <Button key={item.id} id={menuId + i} role="option" type="button" variant="ghost" aria-selected={i === index}
        className="flex min-h-10 w-full justify-start truncate aria-selected:bg-muted" onClick={item.choose}>{item.label}</Button>)}
    </div>}
    {draft.parts && <div className="text-xs" role="status">{restoreError ? <>Selected context could not be verified.
      <Button variant="link" type="button" onClick={() => retryRestore(v => v + 1)}>Retry context</Button>
      <Button variant="link" type="button" onClick={() => { context.clear(); change({ text: draft.parts!.filter(part => typeof part === "string").join(""), parts: null, refs: [] }); field.current?.focus() }}>Remove selected context</Button>
    </> : "Checking selected context…"}</div>}
    {draft.attachment && <Button variant="ghost" size="sm" type="button" className="max-w-full self-start" disabled={locked}
      aria-label={`Remove ${draft.fileName || "attached file"}`} onClick={() => { change({ attachment: null, fileName: null }) }}>
      <span className="truncate">{draft.fileName || "Attached file"}</span><span aria-hidden>×</span>
    </Button>}
    <ParticleTextarea ref={field} rows={1} autoResize maxRows={7} maxLength={2000} placeholder="Plan anything…" aria-label="Message"
      aria-controls={items.length ? menuId : undefined} aria-activedescendant={items.length ? menuId + index : undefined}
      className="min-w-0 border-0 bg-transparent shadow-none" value={draft.text} readOnly={locked}
      onChange={event => { const value = event.target.value; context.retain(value); change({ text: value, refs: draft.refs.filter(ref => value.includes(ref.token)) }); setDismissed(null) }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
        if (event.key === "Escape" && items.length) { event.preventDefault(); event.stopPropagation(); setDismissed(text); return }
        if (items.length && ["ArrowDown", "ArrowUp"].includes(event.key)) {
          event.preventDefault(); setIndex(i => (i + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length); return
        }
        if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); if (items.length) items[index].choose(); else submit() }
      }} />
    <div className="flex items-center justify-between">
      <input ref={picker} type="file" hidden accept=".txt,.md,.csv" onChange={event => { void upload(event.target.files); event.target.value = "" }} />
      <Button aria-label="Attach a private file" type="button" variant="ghost" size="icon" className="size-9 rounded-full [@media(pointer:coarse)]:size-11"
        disabled={busy || locked || Boolean(draft.attachment)} onClick={() => picker.current?.click()}><Paperclip aria-hidden /></Button>
      {busy && <span role="status" className="text-xs text-muted-foreground">Uploading…</span>}
      {running ? <Button type="button" size="icon" className="size-9 rounded-full [@media(pointer:coarse)]:size-11" aria-label="Stop response" disabled={stopping} onClick={onStop}><Square aria-hidden /></Button>
        : <Button size="icon" type="submit" className="size-9 rounded-full [@media(pointer:coarse)]:size-11" aria-label="Send message"
          disabled={sendDisabled || frozen || Boolean(draft.parts) || busy || !draft.text.trim() || context.control.access?.checking}><ArrowUp aria-hidden /></Button>}
    </div>
  </form>
}
