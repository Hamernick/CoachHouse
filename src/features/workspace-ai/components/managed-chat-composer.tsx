"use client"

import { usePrivateChatUpload } from "./use-private-chat-upload"
import { privateFileCoverage } from "../lib/private-chat-file"
import { ComposerTooltip } from "@/components/workspace/composer-tooltip"
import { useContext, useImperativeHandle, useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react"
import { objectiveCommand, objectiveTitleLimit, readObjectiveCommand, type ComposerCommands } from "@/lib/workspace/composer-commands"
import { ChatFileSheet } from "./chat-file-sheet"
import { ComposerAddMenu } from "./composer-add-menu"
import { useLibraryChatDestination } from "./use-library-chat-destination"
import { ComposerContextBar } from "./composer-context-bar"
import { toast } from "sonner"
import ArrowUp from "lucide-react/dist/esm/icons/arrow-up"
import X from "lucide-react/dist/esm/icons/x"
import Square from "lucide-react/dist/esm/icons/square"
import { Button } from "@/components/ui/button"
import { ParticleTextarea } from "@/components/ui/particle-ui"
import { isNativeDocumentContextItem, type ComposerContextItem, type ComposerContextSelection } from "@/lib/workspace/composer-context"
import type { NewObjectiveTarget } from "../research-types"
import { quotedPrefix } from "../lib/reply-passage"
import { draftSegments, sourceParts, type ManagedChatDraft } from "../lib/managed-chat-draft"
import { listWorksheetReportSources, restoreWorkspaceComposerSources } from "../context-actions"
import { ComposerPanelButtons, chatComposerClass, chatComposerFrameClass } from "@/components/workspace/workspace-chat-loading"
import { usePlanningComposer } from "@/components/workspace/planning-composer-context"
import { ParticleChatDestination, type AddParticleToChat, WorkspaceChatPanels, WorkComposerContext, useWorkObjectiveCommand } from "@/components/workspace/work-composer-context"
import { useComposerContext } from "./use-composer-context"

type Props = {
  passage: string | null; placeholder: string
  field: RefObject<HTMLTextAreaElement | null>
  target: NewObjectiveTarget; root: string | null; draft: ManagedChatDraft; change: (next: Partial<ManagedChatDraft>) => void
  commands?: ComposerCommands; openDocument?: () => void; frozen: boolean; canvasBusy: boolean; sendDisabled: boolean; submitted?: boolean; running: boolean; stopping: boolean
  sources: "native" | "worksheet" | "all" | "none"; sourcePickerVersion: number; onSend: (sources: ComposerContextSelection[]) => void
  onStop: () => void; error: (text: string) => void
}
type MenuItem = { id: string; label: string; choose: () => void }

export function ManagedChatComposer({ passage, placeholder, field, target, root, draft, change, commands, openDocument, sources, frozen, canvasBusy, sendDisabled, submitted, running, stopping, sourcePickerVersion, onSend, onStop, error }: Props) {
  const attachmentPicker = useRef<(() => void) | null>(null)
  const panels = useContext(WorkspaceChatPanels)
  const work = useContext(WorkComposerContext)
  const planning = usePlanningComposer()
  const inlineObjective = planning?.intent?.command === objectiveCommand
  const text = inlineObjective ? planning.draft : draft.text
  const textLimit = 2000 - quotedPrefix(passage).length
  const objectiveTitle = readObjectiveCommand(text)
  const objectiveMode = inlineObjective || Boolean(work && objectiveTitle !== null)
  const typedObjective = objectiveMode && !inlineObjective
  const continueObjective = useWorkObjectiveCommand(typedObjective ? text : undefined)
  const objectiveReady = !canvasBusy && Boolean(work?.createObjective && objectiveTitle && objectiveTitle.length <= objectiveTitleLimit)
  const savingObjectiveRef = useRef(false)
  const [savingObjective, setSavingObjective] = useState(false)
  const [objectiveError, setObjectiveError] = useState("")
  useEffect(() => () => { savingObjectiveRef.current = false }, [])
  const focusVersion = planning?.focusVersion
  useEffect(() => {
    if (!inlineObjective) return
    const input = field.current
    input?.focus({ preventScroll: true })
    if (input) input.setSelectionRange(input.value.length, input.value.length)
  }, [field, focusVersion, inlineObjective])
  const picker = useRef<HTMLInputElement>(null)
  const [spreadsheet, setSpreadsheet] = useState<{ file: File; viewId: string; open: boolean } | null>(null)
  const [restoreVersion, retryRestore] = useState(0), [restoreError, setRestoreError] = useState(false)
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
  const pickerVersion = useRef(sourcePickerVersion)
  const resetSourcePicker = useEffectEvent(() => context.reset())
  useEffect(() => {
    if (pickerVersion.current === sourcePickerVersion) return
    pickerVersion.current = sourcePickerVersion
    resetSourcePicker()
  }, [sourcePickerVersion])
  const match = objectiveMode ? null : /(?:^|\s)([@/])([^@/\n{}]*)$/.exec(text)
  const [pickerKind, setPickerKind] = useState<"@" | "/" | null>(null)
  const [pickerQuery, setPickerQuery] = useState("")
  const filter = useRef<HTMLInputElement>(null)
  const symbol = pickerKind ?? match?.[1], query = pickerKind ? pickerQuery : match?.[2] ?? ""
  useEffect(() => { if (pickerKind) filter.current?.focus({ preventScroll: true }) }, [pickerKind])
  const live = useRef({ context, change, commands, openDocument, error, text, frozen })
  live.current = { context, change, commands, openDocument, error, text, frozen }
  const search = context.control.search
  useEffect(() => {
    const parts = draft.parts
    if (!parts) return
    let current = true
    setRestoreError(false)
    const refs = sourceParts(parts)
    void (sources === "worksheet" ? (refs.length === 1 ? listWorksheetReportSources(target,"",refs[0]).then(value => value.items) : Promise.resolve([])) : restoreWorkspaceComposerSources(target, refs, sources === "native")).then(authorized => {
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
  }, [draft.parts, target, restoreVersion, sources])
  useEffect(() => {
    let current = true
    setItems([]); setIndex(0)
    if ((!pickerKind && dismissed === text) || frozen || !symbol || (symbol === "@" && sources === "none")) return
    function removeQuery() { return pickerKind ? text : text.slice(0, -(query.length + 1)) }
    function selectSource(item: ComposerContextItem) {
      try {
        const selected = live.current.context.control.select(item)
        const prefix = removeQuery()
        const next = prefix + (prefix && !/\s$/.test(prefix) ? " " : "") + selected.token + " "
        if (next.length > textLimit) {
          live.current.context.control.remove(selected.id)
          live.current.error("Shorten your message before adding this source.")
          return
        }
        live.current.change({ text: next, refs: [...draft.refs.filter(ref => ref.id !== selected.id), selected] })
        field.current?.focus()
      } catch { live.current.error("Context changed. Select the source again.") }
    }
    async function load() {
      const options: MenuItem[] = []
      if (symbol === "@") {
        const result = sources === "worksheet" ? await listWorksheetReportSources(target,query) : await search(query)
        options.push(...result.items.filter(item => item.available && (sources !== "worksheet" || !draft.refs.length) && (sources !== "native" || isNativeDocumentContextItem(item)))
          .map(item => ({ id: item.id, label: item.title, choose: () => selectSource(item) })))
      } else {
        const values = await live.current.commands?.onSearch(query) ?? []
        for (const value of values) options.push({ id: value.id, label: value.label, choose: () => {
          live.current.change({ text: removeQuery() })
          void live.current.commands?.onSelect(value).catch(() => live.current.error("Command unavailable."))
        } })
        if (live.current.openDocument && "work on a document".includes(query.toLowerCase())) options.push({
          id: "work-on-document", label: "Work on a document…", choose: () => { live.current.change({ text: removeQuery() }); live.current.openDocument?.() },
        })
      }
      if (current) setItems(options)
    }
    void load().catch(() => { if (current) live.current.error("Suggestions could not be loaded.") })
    return () => { current = false }
  }, [text, symbol, query, pickerKind, dismissed, sources, search, frozen, draft.refs, field, textLimit, target])
  const locked = frozen || Boolean(draft.attempt) || Boolean(draft.parts) || savingObjective
  const { busy, attachForQuestion } = usePrivateChatUpload({ target, root, draftId: draft.id,
    disabled: locked || Boolean(draft.attachment), change, error })
  async function upload(files: FileList | null) {
    if (!files?.length || locked || busy) return
    if (files.length !== 1 || draft.attachment) return error("Attach one file at a time.")
    const file = files[0]
    if (/\.(csv|xlsx)$/i.test(file.name)) {
      if (!file.size || file.size > 1_000_000) return error("Choose a nonempty spreadsheet under 1 MB.")
      setSpreadsheet({ file, viewId: crypto.randomUUID(), open: false }); error("")
      return
    }
    await attachForQuestion(file)
  }
  function attachWorkspaceSource(file: ComposerContextItem) {
    const nativeDocument = file.id.startsWith("document:")
    if (locked || busy || sources === "none" || sources === "worksheet" || (sources === "native" && !nativeDocument))
      return "This file is unavailable for this chat."
    if (typedObjective && !continueObjective) return "Finish or clear the objective before adding a file."
    const message = typedObjective ? "" : draft.text
    const current = draft.refs.filter(ref => message.includes(ref.token))
    if (current.some(ref => ref.id === file.id)) return null
    if (sources === "native" && current.length) return "Remove the selected document before adding another."
    try {
      const fileRef = context.control.select(file)
      const separator = message && !/\s$/.test(message) ? " " : ""
      const next = message + separator + fileRef.token + " "
      if (next.length > textLimit) {
        context.control.remove(fileRef.id)
        return "Shorten your message before adding this source."
      }
      if (typedObjective) continueObjective?.()
      setDismissed(next)
      change({ text: next, refs: [...current, fileRef] })
      if (objectiveMode) toast.success("File added to your chat draft.")
      return null
    } catch (cause) {
      return cause instanceof Error ? cause.message : "This file could not be added."
    }
  }
  const particleChat = useContext(ParticleChatDestination)
  useImperativeHandle(particleChat, (): AddParticleToChat => particle => {
    if (sources !== "all" && (!("groupTitle" in particle) || particle.particles.length > 0)) return "This chat only accepts the sources offered in its source picker."
    if (locked || busy || objectiveMode) return "Finish the current chat action before adding a particle."
    if ("groupTitle" in particle) {
      const current = draft.refs.filter(ref => draft.text.includes(ref.token))
      const added: ComposerContextSelection[] = []
      try {
        for (const member of particle.particles) {
          const id = `particle:${member.id}`
          if (current.some(ref => ref.id === id)) continue
          added.push(context.control.select({ id, revision: String(member.revision), title: member.title,
            group: member.type === "objective" ? "Objectives" : "Particles", available: true }))
        }
        const members = [...particle.widgets, ...particle.particles.map(member =>
          [...current, ...added].find(ref => ref.id === `particle:${member.id}`)!.token)]
        const label = members.length ? `${particle.groupTitle} (${members.join(", ")})` : particle.groupTitle
        if (!draft.text.includes(label)) {
          const separator = draft.text && !/\s$/.test(draft.text) ? " " : ""
          const text = `${draft.text}${separator}${label} `
          if (text.length > textLimit) throw new Error("Shorten your message before adding this group.")
          change({ text, refs: [...current, ...added] })
        }
        field.current?.focus({ preventScroll: true })
        return null
      } catch (cause) {
        for (const ref of added) context.control.remove(ref.id)
        return cause instanceof Error ? cause.message : "This group could not be added."
      }
    }
    const problem = attachWorkspaceSource({ id: `particle:${particle.id}`, revision: String(particle.revision),
      title: particle.title, group: particle.type === "objective" ? "Objectives" : "Particles", available: true })
    if (!problem) field.current?.focus({ preventScroll: true })
    return problem
  })
  useLibraryChatDestination({ target, scope: work?.fileLibraryScope, mode: sources === "worksheet" ? "none" : sources, locked: locked || busy,
    canUpload: !draft.attachment && !objectiveMode, attachReference: attachWorkspaceSource, attachFile: attachForQuestion,
    focus: () => field.current?.focus({ preventScroll: true }) })
  function edit(value: string) {
    setPickerKind(null)
    setDismissed(null)
    setObjectiveError("")
    if (inlineObjective) {
      if (!value) planning.clear()
      else planning.setDraft(value)
      return
    }
    context.retain(value)
    change({ text: value, refs: draft.refs.filter(ref => value.includes(ref.token)) })
  }
  async function saveObjective() {
    if (canvasBusy || locked || busy || savingObjectiveRef.current || !work?.createObjective) return
    if (!objectiveTitle) {
      if (text.toLowerCase() === objectiveCommand) edit(text + " ")
      return
    }
    if (!objectiveReady) return
    savingObjectiveRef.current = true
    setSavingObjective(true)
    setObjectiveError("")
    try {
      const saved = await (inlineObjective ? planning.submit() : work.createObjective(objectiveTitle))
      if (!savingObjectiveRef.current) return
      if (!saved) setObjectiveError("Objective could not be saved. Try again.")
      else if (!inlineObjective) edit("")
    } catch {
      if (savingObjectiveRef.current) setObjectiveError("Objective could not be saved. Try again.")
    } finally {
      if (savingObjectiveRef.current) {
        savingObjectiveRef.current = false
        setSavingObjective(false)
      }
    }
  }
  function submit() {
    if (objectiveMode) { void saveObjective(); return }
    if (spreadsheet || sendDisabled || frozen || draft.parts || busy || draft.text.length > textLimit || !draft.text.trim() || context.control.access?.checking) return
    const selected = context.control.selected.filter(item => draft.text.includes(item.token) && context.control.access?.allows(item))
    onSend(selected)
  }
  function choose(item: MenuItem) {
    setPickerKind(null)
    setDismissed(text)
    field.current?.focus({ preventScroll: true })
    item.choose()
  }
  function openPicker(kind: "@" | "/") {
    setDismissed(null)
    setPickerQuery("")
    setPickerKind(kind)
  }
  function onFieldKeyDown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (event.key === "Escape" && (items.length || pickerKind)) { event.preventDefault(); event.stopPropagation(); setPickerKind(null); setDismissed(text); field.current?.focus({ preventScroll: true }); return }
    if (event.key === "Escape" && objectiveMode && !locked) {
      event.preventDefault()
      event.stopPropagation()
      edit("")
      return
    }
    if (items.length && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault(); setIndex(i => (i + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length); return
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault()
      if (objectiveMode && !pickerKind) submit()
      else if (items.length) choose(items[index])
      else if (!pickerKind) submit()
    }
  }
  return <>{spreadsheet?.open && <ChatFileSheet file={spreadsheet.file}
    organizationId={target.organizationId} canvasId={target.canvasId} viewId={spreadsheet.viewId} onClose={() => setSpreadsheet(null)} />}
    <form onBlur={event => {
    if (pickerKind && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setPickerKind(null)
  }} data-managed-composer aria-label="Chat composer" className={chatComposerFrameClass}
    onSubmit={event => { event.preventDefault(); submit() }}
    onDragOver={event => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.stopPropagation() } }}
    onDrop={event => { if (event.dataTransfer.files.length) { event.preventDefault(); event.stopPropagation(); void upload(event.dataTransfer.files) } }}
    onPaste={event => { if (event.clipboardData.files.length) { event.preventDefault(); void upload(event.clipboardData.files) } }}>
    <div data-composer-surface className={`${chatComposerClass} z-10 ${work ? "border-b-transparent" : ""}`}>
      {(items.length > 0 || pickerKind) && <div className="absolute inset-x-0 bottom-full z-20 max-h-52 overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground">
        {pickerKind && <input ref={filter} type="search" aria-label={pickerKind === "@" ? "Search workspace sources" : "Search commands"}
          placeholder={pickerKind === "@" ? "Search workspace sources…" : "Search commands…"} value={pickerQuery}
          role="combobox" aria-expanded aria-controls={menuId} aria-activedescendant={items.length ? menuId + index : undefined}
          onChange={event => setPickerQuery(event.target.value)} onKeyDown={onFieldKeyDown}
          className="w-full rounded-md bg-transparent px-3 py-2 text-sm" />}
        <div id={menuId} role="listbox" aria-label={symbol === "@" ? "Context" : "Commands"}>
        {items.map((item, i) => <Button key={item.id} id={menuId + i} role="option" type="button" variant="ghost" aria-selected={i === index}
          className="flex min-h-10 w-full justify-start truncate aria-selected:bg-muted" onMouseDown={event => event.preventDefault()} onClick={() => choose(item)}>{item.label}</Button>)}
        </div>
      </div>}
      {draft.parts && <div className="text-xs" role="status">{restoreError ? <>Selected context could not be verified.
        <Button variant="link" type="button" onClick={() => retryRestore(v => v + 1)}>Retry context</Button>
        <Button variant="link" type="button" onClick={() => { context.clear(); change({ text: draft.parts!.filter(part => typeof part === "string").join(""), parts: null, refs: [] }); field.current?.focus() }}>Remove selected context</Button>
      </> : "Checking selected context…"}</div>}
      {spreadsheet && !spreadsheet.open && <div className="flex flex-wrap items-center gap-1 px-1 text-xs">
        <span className="max-w-full truncate">{spreadsheet.file.name}</span>
        <Button type="button" size="sm" variant="outline" disabled={locked} onClick={() => setSpreadsheet({ ...spreadsheet, open: true })}>Open as sheet</Button>
        {/\.csv$/i.test(spreadsheet.file.name) && spreadsheet.file.size <= 8000 && <Button type="button" size="sm" variant="ghost" disabled={locked}
          onClick={() => { setSpreadsheet(null); void attachForQuestion(spreadsheet.file) }}>Ask about file</Button>}
        <Button type="button" size="sm" variant="ghost" onClick={() => setSpreadsheet(null)}>Cancel</Button>
      </div>}
      {!submitted && draft.attachment && <Button variant="ghost" size="sm" type="button" className="max-w-full self-start" disabled={locked}
        aria-label={`Remove ${draft.fileName || "attached file"}`} onClick={() => { change({ attachment: null, fileName: null }) }}>
        <span className="truncate">{draft.fileName || "Attached file"}</span><span aria-hidden>×</span>
      </Button>}
      {!submitted && draft.attachment && draft.fileName && privateFileCoverage(draft.fileName) &&
        <p className="px-1 text-xs text-muted-foreground">{privateFileCoverage(draft.fileName)}</p>}
      {!submitted && passage && !objectiveMode && <div role="group" aria-label="Quoted passage" className="mx-1 mb-1 flex min-w-0 items-start gap-1 rounded-md bg-muted/60 ps-2 py-1">
        <blockquote className="my-0 min-w-0 flex-1 max-h-20 overflow-y-auto whitespace-pre-wrap break-words border-s-2 border-muted-foreground/50 ps-2 py-1 text-xs leading-5 text-muted-foreground">{passage}</blockquote>
        <Button type="button" variant="ghost" size="icon" aria-label="Remove quoted passage" disabled={locked}
          className="size-7 shrink-0" onClick={() => { change({ quoted: null }); field.current?.focus({ preventScroll: true }) }}>
          <X aria-hidden className="size-3.5" />
        </Button>
      </div>}
      <ParticleTextarea ref={field} rows={1} autoResize maxRows={7} maxLength={objectiveMode ? 2000 : textLimit} placeholder={placeholder} aria-label="Message"
        aria-controls={items.length ? menuId : undefined} aria-activedescendant={items.length ? menuId + index : undefined}
        className={`min-w-0 border-0 bg-transparent shadow-none ${objectiveTitle !== null && objectiveMode ? "text-blue-700 dark:text-blue-300" : ""}`}
        value={submitted ? "" : text} readOnly={locked} onChange={event => edit(event.target.value)}
        onKeyDown={onFieldKeyDown} />
      {objectiveMode && (objectiveError || (objectiveTitle?.length ?? 0) > objectiveTitleLimit) &&
        <p role="status" className="px-1 text-xs text-muted-foreground">{objectiveError || `Keep the title to ${objectiveTitleLimit} characters.`}</p>}
      <div data-composer-toolbar className="flex flex-wrap items-center justify-end gap-1">
        <input ref={picker} type="file" hidden accept=".txt,.md,.csv,.json,.pdf,.docx,.xlsx" onChange={event => { void upload(event.target.files); event.target.value = "" }} />
        <div data-composer-start className="me-auto flex max-w-full flex-wrap items-center gap-1">
          <ComposerAddMenu workspaceFileOnly={objectiveMode} workspaceFile={work?.fileLibraryScope ? () => attachmentPicker.current?.() : undefined}
            disabled={busy || locked || (objectiveMode && !work?.fileLibraryScope)} hasAttachment={Boolean(draft.attachment)}
            upload={() => picker.current?.click()} context={sources === "none" ? undefined : () => openPicker("@")}
            commands={commands ? () => openPicker("/") : undefined} document={openDocument} />
          <ComposerPanelButtons panels={panels} />
          {work?.toolbarRef && (!planning?.intent || inlineObjective) && <div ref={work.toolbarRef} data-work-toolbar />}
        </div>
        {busy && <span role="status" className="text-xs text-muted-foreground">Uploading…</span>}
        <ComposerTooltip label={running ? "Stop" : objectiveMode ? "Create" : "Send"}>
        {running ? <Button type="button" size="icon" className="size-9 rounded-full disabled:pointer-events-auto [@media(pointer:coarse)]:size-11" aria-label="Stop response" disabled={stopping} onClick={onStop}><Square aria-hidden /></Button>
          : <Button size="icon" type="submit" className="size-9 rounded-full disabled:pointer-events-auto [@media(pointer:coarse)]:size-11"
            aria-label={objectiveMode ? "Add objective" : "Send message"}
            disabled={Boolean(spreadsheet) || locked || busy || (objectiveMode ? !objectiveReady : !text.trim() || text.length > textLimit || sendDisabled || context.control.access?.checking)}><ArrowUp aria-hidden /></Button>}
        </ComposerTooltip>
      </div>
    </div>
    {work && <ComposerContextBar attachmentPicker={attachmentPicker} disabled={locked || busy} objectiveMode={objectiveMode} mode={sources === "worksheet" ? "none" : sources} target={target} search={search}
      attach={attachWorkspaceSource} focusMessage={() => field.current?.focus({ preventScroll: true })}
      upload={draft.attachment ? undefined : () => picker.current?.click()} />}
  </form></>
}
