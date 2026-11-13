"use client"

import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import LoaderCircleIcon from "lucide-react/dist/esm/icons/loader-circle"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { useGoogleMailController } from "../hooks/use-google-mail-controller"
import type { MailAttachment, MailDraft, MailRecord } from "../types"

const stateLabel: Record<MailRecord["state"], string> = {
  draft: "Draft", approved: "Reviewed", dispatching: "Send pending", unknown: "Send outcome unknown", accepted: "Provider accepted", sent: "Confirmed in Sent",
}
function downloadBase64(data: string, name: string, mimeType: string) {
  const binary = atob(data.replace(/-/g, "+").replace(/_/g, "/"))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }))
  const link = document.createElement("a"); link.href = url; link.download = name; link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
type PanelProps = { brand?: ReactNode; onConnectionChange?: (connected: boolean) => void }
export function GoogleMailPanel(props: PanelProps) {
  const controller = useGoogleMailController()
  return <GoogleMailView {...props} controller={controller} />
}
export function GoogleMailView({ brand, onConnectionChange, controller }: PanelProps & { controller: ReturnType<typeof useGoogleMailController> }) {
  const { mounted, summary, pending, record, draft, dirty, read } = controller
  const [open, setOpen] = useState(false)
  const [attachmentPending, setAttachmentPending] = useState(false)
  const id = useId()
  const errorRef = useRef<HTMLDivElement>(null)
  const disabled = !mounted || !!pending || attachmentPending
  const locked = controller.sendUncertain || !!record && !["draft", "approved"].includes(record.state)
  useEffect(() => { if (summary) onConnectionChange?.(summary.connected) }, [summary, onConnectionChange])
  useEffect(() => { if (controller.error) errorRef.current?.focus() }, [controller.error])
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.has("googleMail")) setOpen(true)
  }, [])
  const status = !summary ? controller.error ? "Unavailable" : "Loading…" : !summary.configured ? "Unavailable" : summary.connected ? "Connected" : "Not connected"
  function toggle() {
    if (open && dirty && !window.confirm("Close Gmail with unsaved edits? Keep this panel open to save them.")) return
    setOpen(!open)
    const url = new URL(window.location.href)
    if (open) url.searchParams.delete("googleMail")
    else url.searchParams.set("googleMail", "open")
    window.history.replaceState(window.history.state, "", url)
  }
  return <section aria-labelledby={`${id}-title`} className="border-border/70 flex min-w-0 flex-col gap-3 rounded-xl border p-3">
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      {brand}
      <div className="min-w-40 flex-1"><h3 id={`${id}-title`} className="text-sm font-medium">Gmail</h3><p className="text-muted-foreground break-words text-xs">{summary?.email ?? "Read email and send reviewed drafts."}</p></div>
      <Badge variant="secondary">{status}</Badge>
      <Button type="button" variant="outline" className="min-h-11" disabled={!mounted} aria-expanded={open} aria-controls={`${id}-content`} onClick={toggle}>{open ? "Close Gmail" : "Open Gmail"}</Button>
    </div>
    {open && <div id={`${id}-content`} className="min-w-0 space-y-4">
      {pending && <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm"><LoaderCircleIcon aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />Working…</p>}
      {controller.error && <div ref={errorRef} tabIndex={-1} role="alert" className="border-destructive/50 rounded-md border p-3 text-sm focus-visible:outline-2"><p>{controller.error}</p><Button type="button" variant="outline" className="mt-2 min-h-11" disabled={disabled} onClick={() => void controller.refresh()}>Refresh connection</Button></div>}
      {summary?.configured && <Button type="button" variant="ghost" disabled={disabled} onClick={() => void controller.refresh()}>Refresh Gmail</Button>}
      {!summary?.configured ? <p className="text-muted-foreground text-sm">Gmail is not available yet.</p> : !summary.connected ? <Button type="button" disabled={disabled} onClick={() => void controller.connect()}>Connect Gmail</Button> : <>
        <div className="flex flex-wrap gap-2"><Button type="button" disabled={disabled} onClick={() => controller.newDraft()}>New email</Button><Button type="button" variant="outline" disabled={disabled} onClick={() => void controller.disconnect()}>Disconnect Gmail</Button></div>
        <form className="space-y-2" onSubmit={event => { event.preventDefault(); void controller.search() }}>
          <Label htmlFor={`${id}-search`}>Search Gmail</Label><div className="flex gap-2"><Input id={`${id}-search`} name="mailQuery" type="search" className="min-h-11 min-w-0 text-base" value={controller.query} onChange={event => controller.setQuery(event.target.value)} disabled={disabled} placeholder="Sender, subject or Gmail query…" /><Button type="submit" className="min-h-11" disabled={disabled}>Search</Button></div>
        </form>
        {controller.messages.length > 0 && <ul className="max-h-64 space-y-1 overflow-y-auto">{controller.messages.map(message => <li key={message.id}><Button type="button" variant="ghost" className="min-h-11 max-w-full justify-start" disabled={disabled} onClick={() => void controller.openMessage(message.id)}>Open email <span className="truncate">{message.id}</span></Button></li>)}</ul>}
        {controller.nextPageToken && <Button type="button" variant="outline" disabled={disabled} onClick={() => void controller.search(controller.nextPageToken)}>Next email results</Button>}
        {read && <section className="space-y-2 rounded-md border p-3" aria-label="Retrieved email">
          <h4 className="break-words text-sm font-medium">{read.display?.subject || "Email"}</h4>
          {read.unavailableReason && <p role="status" className="text-sm">This format cannot be displayed completely. Download the unchanged original email.</p>}
          {read.display && <><p className="break-words text-xs">From: {read.display.from.join(", ")}</p><p className="break-words text-xs">To: {read.display.to.join(", ")}{read.display.cc.length ? ` · Cc: ${read.display.cc.join(", ")}` : ""}</p><pre className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words font-sans text-sm">{read.display.text}</pre><AttachmentList attachments={read.display.attachments} /></>}
          <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={() => downloadBase64(read.message.raw, `${read.message.id}.eml`, "message/rfc822")}>Download original email</Button>{read.replyDraft && <Button type="button" variant="outline" disabled={disabled} onClick={() => controller.newDraft(read.replyDraft)}>Draft reply</Button>}</div>
        </section>}
        {summary.records.length > 0 && <section className="space-y-2" aria-label="Saved drafts and receipts"><h4 className="text-sm font-medium">Drafts and receipts</h4><ul className="max-h-64 space-y-1 overflow-y-auto">{summary.records.map(item => <li key={item.id}><Button type="button" variant="ghost" className="min-h-11 max-w-full justify-start" disabled={disabled} onClick={() => void controller.openRecord(item.id)}><span className="truncate">{item.subject || "Untitled email"}</span><span className="text-muted-foreground shrink-0 text-xs">{stateLabel[item.state]}</span></Button></li>)}</ul>{summary.nextCursor && <Button type="button" variant="outline" disabled={disabled} onClick={() => void controller.nextHistory()}>Next drafts and receipts</Button>}</section>}
        {draft && <section className="space-y-3 rounded-md border p-3" aria-label="Email draft">
          <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-medium">{record ? "Saved email" : "New email"}</h4><Badge variant="secondary">{dirty ? "Unsaved edits · review required" : record ? stateLabel[record.state] : "Draft"}</Badge></div>
          <p className="text-muted-foreground break-words text-xs">From: {summary.email}{draft.threadId ? ` · Reply in thread ${draft.threadId}` : ""}</p>
          <DraftEditor key={controller.editorVersion} draft={draft} disabled={disabled || locked} onChange={controller.replaceDraft} onSave={() => void controller.save()} onError={controller.setError} onBusy={setAttachmentPending} />
          <div className="flex flex-wrap gap-2">
            {!locked && <Button type="button" variant="outline" disabled={disabled || !dirty} onClick={() => void controller.save()}>Save draft</Button>}
            {!locked && record && !dirty && record.state === "draft" && <Button type="button" disabled={disabled} onClick={() => void controller.approve()}>Approve reviewed email</Button>}
            {!locked && record?.state === "approved" && !dirty && <Button type="button" disabled={disabled} onClick={() => void controller.send()}>Send reviewed email</Button>}
            {record && ["dispatching", "unknown", "accepted", "sent"].includes(record.state) && <Button type="button" variant="outline" disabled={disabled} onClick={() => void controller.recover()}>Check provider receipt</Button>}
          </div>
          {!locked && <p className="text-muted-foreground text-xs">Review every recipient, the full message and attachments before approval. Any edit requires approval again.</p>}
          {(record?.state === "unknown" || record?.state === "dispatching" || controller.sendUncertain) && <p role="status" className="text-sm">The send outcome is uncertain. This email cannot be edited or sent again. Checking the receipt only reads Gmail.</p>}
          {(record?.state === "accepted" || record?.state === "sent") && <p role="status" className="break-words text-sm">{stateLabel[record.state]}. Recipient delivery is not confirmed.{record.providerMessageId ? ` Provider message: ${record.providerMessageId}.` : ""}</p>}
        </section>}
      </>}
    </div>}
  </section>
}

function AttachmentList({ attachments, onRemove, disabled }: { attachments: MailAttachment[]; onRemove?: (index: number) => void; disabled?: boolean }) {
  if (!attachments.length) return null
  return <ul className="space-y-1" aria-label="Attachments">{attachments.map((attachment, index) => <li key={`${index}-${attachment.name}`} className="flex min-w-0 flex-wrap items-center gap-2"><span className="min-w-0 break-words text-sm">{attachment.name}{attachment.contentId ? " (inline)" : ""}</span><Button type="button" variant="outline" className="min-h-11" onClick={() => downloadBase64(attachment.data, attachment.name, attachment.mimeType)}>Download</Button>{onRemove && <Button type="button" variant="ghost" className="min-h-11" disabled={disabled} onClick={() => onRemove(index)} aria-label={`Remove ${attachment.name}`}>Remove</Button>}</li>)}</ul>
}
function DraftEditor({ draft, disabled, onChange, onSave, onError, onBusy }: { draft: MailDraft; disabled: boolean; onChange: (draft: MailDraft) => void; onSave: () => void; onError: (message: string) => void; onBusy: (pending: boolean) => void }) {
  const id = useId()
  const [recipients, setRecipients] = useState({ to: draft.to.join(", "), cc: draft.cc.join(", "), bcc: draft.bcc.join(", ") })
  const [readingFiles, setReadingFiles] = useState(false)
  async function upload(files: FileList | null) {
    if (!files?.length) return
    if (draft.attachments.length + files.length > 20 || [...files].reduce((size, file) => size + file.size, 0) + draft.attachments.reduce((size, item) => size + item.data.length * 0.75, 0) > 6 * 1024 * 1024) { onError("Use at most 20 attachments, totaling less than 6 MB."); return }
    setReadingFiles(true); onBusy(true)
    try {
      const attachments = await Promise.all([...files].map(file => new Promise<MailAttachment>((resolve, reject) => {
        const reader = new FileReader(); reader.onerror = () => reject(new Error("File read failed")); reader.onload = () => resolve({ name: file.name, mimeType: file.type || "application/octet-stream", data: String(reader.result).split(",")[1] ?? "" }); reader.readAsDataURL(file)
      })))
      onChange({ ...draft, attachments: [...draft.attachments, ...attachments] })
    } catch { onError("An attachment could not be read. Your existing attachments are unchanged.") } finally { setReadingFiles(false); onBusy(false) }
  }
  return <form className="space-y-3" onSubmit={event => { event.preventDefault(); onSave() }}>
    <fieldset className="space-y-3">
      {(["to", "cc", "bcc"] as const).map(field => <div key={field} className="space-y-1"><Label htmlFor={`${id}-${field}`}>{field === "to" ? "To" : field === "cc" ? "Cc" : "Bcc"}</Label><Input disabled={disabled || readingFiles} id={`${id}-${field}`} name={field} autoComplete="off" inputMode="email" spellCheck={false} className="min-h-11 text-base" value={recipients[field]} onChange={event => { const value = event.target.value; setRecipients(current => ({ ...current, [field]: value })); onChange({ ...draft, [field]: value.split(",").map(part => part.trim()).filter(Boolean) }) }} placeholder="name@example.org, second@example.org…" /></div>)}
      <div className="space-y-1"><Label htmlFor={`${id}-subject`}>Subject</Label><Input disabled={disabled || readingFiles} id={`${id}-subject`} name="subject" className="min-h-11 text-base" value={draft.subject} onChange={event => onChange({ ...draft, subject: event.target.value })} /></div>
      <div className="space-y-1"><Label htmlFor={`${id}-body`}>Message</Label><Textarea disabled={disabled || readingFiles} id={`${id}-body`} name="message" className="min-h-40 text-base" value={draft.text} onChange={event => onChange({ ...draft, text: event.target.value })} onKeyDown={event => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); onSave() } }} /></div>
      {draft.html !== undefined && <div className="space-y-1"><Label htmlFor={`${id}-html`}>HTML alternative</Label><p className="text-muted-foreground text-xs">Retained separately. Review or edit this version too.</p><Textarea disabled={disabled || readingFiles} id={`${id}-html`} name="html" className="min-h-32 font-mono text-base" value={draft.html} onChange={event => onChange({ ...draft, html: event.target.value })} /></div>}
      <AttachmentList attachments={draft.attachments} disabled={disabled || readingFiles} onRemove={index => onChange({ ...draft, attachments: draft.attachments.filter((_, position) => position !== index) })} />
      <div className="space-y-1"><Label htmlFor={`${id}-attachments`}>Add attachments</Label><Input disabled={disabled || readingFiles} id={`${id}-attachments`} name="attachments" type="file" multiple className="min-h-11 text-base" onChange={event => { void upload(event.target.files); event.target.value = "" }} /></div>
      {readingFiles && <p role="status" className="text-sm">Reading attachments…</p>}
    </fieldset>
  </form>
}
