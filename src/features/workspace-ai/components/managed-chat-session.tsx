"use client"

import { chatRoleRequired } from "../lib/research-conversation"

import { useCallback, useContext, useEffect, useEffectEvent, useId, useMemo, useRef, useState, type ComponentProps } from "react"
import { z } from "zod"
import styles from "./managed-chat-session.module.css"
import type { ComposerCommands } from "@/lib/workspace/composer-commands"
import Minus from "lucide-react/dist/esm/icons/minus"
import Maximize2 from "lucide-react/dist/esm/icons/maximize-2"
import { Button } from "@/components/ui/button"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import type { ComposerContextSelection } from "@/lib/workspace/composer-context"
import { WorkComposerContext } from "@/components/workspace/work-composer-context"
import { getWorkspaceConversation } from "../conversation-actions"
import { quoteWorkspaceResearch, stopWorkspaceResearch } from "../research-actions"
import { COMPOSER_SIGNED_OUT_EVENT, readConversationSelection, writeConversationSelection } from "../lib/conversation-composer-draft"
import { loadManagedChatDraft, removeManagedChatDraft, saveManagedChatDraft, type ManagedChatDraft } from "../lib/managed-chat-draft"
import { readManagedChatStream } from "../lib/managed-chat-stream"
import { parseUploadedCsvBudgetReply } from "../lib/uploaded-csv-budget"
import type { ResearchConversationTurn } from "../lib/research-conversation"
import { parseManagedFundingReply } from "../lib/managed-funding-reply"
import { parseManagedDocumentDraft } from "../lib/managed-document-draft"
import { conversationWorksheets } from "../lib/managed-chat-worksheet"
import { ManagedChatWorksheet } from "./managed-chat-worksheet"
import { threadBudgets } from "../lib/managed-budget-thread"
import { parseManagedWidget } from "../lib/managed-widget"
import { ManagedWidgetReply } from "./managed-widget-reply"
import { ManagedFormQuestionRevision } from "./managed-form-question-revision"
import { isManagedFormQuestionEdit, parseManagedPlanFormPreview } from "../lib/managed-plan-form-preview"
import type { NewObjectiveTarget } from "../research-types"
import { ChatKitDocumentConsent, type DocumentProcessingApproval } from "./chatkit-document-consent"
import { WorkspaceChatSidebar } from "./chat-sidebar"
import { ChatComposerPlaceholder, chatPanelClass } from "@/components/workspace/workspace-chat-loading"
import { PlanningComposerSlot } from "./planning-composer-slot"
import { quotedPrefix, type PassageAnchor } from "../lib/reply-passage"
import { useManagedReplyPassage } from "./use-managed-reply-passage"
import { ManagedChatComposer } from "./managed-chat-composer"
import { ManagedChatCreditStatus } from "./managed-chat-credit-status"
import { ManagedDocumentCard } from "./managed-document-card"
import { ManagedBudgetTablePreview } from "./managed-budget-table-preview"
import { ManagedPlanFormPreview } from "./managed-plan-form-preview"
import { usePlanningComposer } from "@/components/workspace/planning-composer-context"
import { ManagedChatActivity, ManagedChatActivityDetails } from "./managed-chat-activity"
import { ResearchChatReply } from "./research-chat-response"
import { ResearchConversationView } from "./research-conversation-view"
import { useResearchConversation } from "./use-research-conversation"
import { useChatRecovery } from "../hooks/use-chat-recovery"
import { WorkspaceChatKitReview } from "./workspace-chatkit-review"

type Props = Omit<NewObjectiveTarget, "mode"> & {
  userId: string; disabled: boolean; commands?: ComposerCommands; openDocument?: () => void
  onOpenPlan?: (id: string) => void; onWorkAdded?: () => void | Promise<unknown>; onProposal?: ComponentProps<typeof WorkspaceChatKitReview>["onProposal"]
}
type Quote = {
  maximumCredits: number; tariffVersion: string; billingMode?: "staging_allowance"; availableCredits?: number
  embedding: boolean; nativeContext: boolean
}
const limitReason = (reason: string | null) =>
  reason === "credits_unavailable" ? "The workspace has insufficient credits for this message. Your draft is preserved."
    : reason === "usage_limit" ? "A spending or usage limit has been reached. Your draft is preserved." : null

function messageContent(text: string, sources: ComposerContextSelection[], prefix: string) {
  const content: Array<{ type: "input_text"; text: string } | { type: "input_tag"; id: string; data: { revision?: string } }> = []
  for (const token of text.split(/(@\{[^}]*\})/g)) {
    if (!token) continue
    const source = sources.find(item => item.token === token)
    if (source) content.push({ type: "input_tag", id: source.id, data: { revision: source.revision ?? undefined } })
    else content.push({ type: "input_text", text: token })
  }
  if (prefix) {
    const first = content[0]
    if (first?.type === "input_text") first.text = prefix + first.text
    else content.unshift({ type: "input_text", text: prefix })
  }
  return content
}

const submittedFile = z.strictObject({
  message: z.string(), attachedText: z.strictObject({ name: z.string(), content: z.string() }),
})

function readSubmittedFile(prompt: string) {
  if (prompt.length > 2000 || !prompt.startsWith('{"message":')) return null
  try {
    return submittedFile.safeParse(JSON.parse(prompt)).data ?? null
  } catch {
    return null
  }
}

const attachmentRowId = (run: string, row: number) => `chat-attachment-${run}-row-${row}`

function budgetReceipt(turn: ResearchConversationTurn, file: ReturnType<typeof readSubmittedFile>) {
  const receipt = parseUploadedCsvBudgetReply(turn.summary ?? "")
  if (!file || !receipt || receipt.name !== file.attachedText.name ||
      receipt.rows.some(([, , end]) => end > file.attachedText.content.length)) return null
  return receipt
}

function renderPrompt(prompt: string, turn: ResearchConversationTurn) {
  const file = readSubmittedFile(prompt)
  if (!file) {
    const quoted = /^((?:> [^\n]*\n)+)\n([\s\S]+)$/.exec(prompt)
    if (!quoted) return prompt
    return <><blockquote className="mb-2 border-s-2 border-muted-foreground/50 ps-2 text-sm text-muted-foreground">
      {quoted[1].trimEnd().replace(/^> /gm, "")}</blockquote><span>{quoted[2]}</span></>
  }
  const { name, content } = file.attachedText
  const receipt = budgetReceipt(turn, file)
  let cursor = 0
  const rows = receipt?.rows.map(([row, start, end]) => {
    const before = content.slice(cursor, start)
    cursor = end
    return <span key={row}>{before}<span id={attachmentRowId(turn.id, row)} tabIndex={-1}
      className="scroll-my-3 rounded-sm target:bg-accent focus:bg-accent focus:outline focus:outline-offset-1">{content.slice(start, end)}</span></span>
  })
  return <>{file.message}<details className="mt-1 max-w-full text-xs">
    <summary className="cursor-pointer break-all">{name}</summary>
    <pre className="max-h-32 overflow-auto whitespace-pre-wrap">{rows}{content.slice(cursor)}</pre>
  </details></>
}

function UploadedCsvBudgetReply({ runId, receipt }: { runId: string; receipt: NonNullable<ReturnType<typeof budgetReceipt>> }) {
  return <div className="min-w-0 space-y-1 text-sm">
    <p>{receipt.category} total: ${receipt.total}.</p>
    <div className="break-all text-xs text-muted-foreground">{receipt.name}</div>
    <ul aria-label="Source rows" className="flex flex-wrap gap-x-3">
      {receipt.rows.map(([row]) => <li key={row}><a href={`#${attachmentRowId(runId, row)}`}
        className="inline-flex min-h-6 items-center rounded-sm text-sm text-primary underline underline-offset-2 focus-visible:outline [@media(pointer:coarse)]:min-h-11"
        onClick={event => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
          const target = document.getElementById(attachmentRowId(runId, row))
          const details = target?.closest("details")
          if (!target || !details) return
          event.preventDefault()
          details.open = true
          target.focus()
        }}>Row {row}</a></li>)}
    </ul>
  </div>
}

export function ManagedChatSession({ userId, organizationId, canvasId, revision, disabled, commands, openDocument, onOpenPlan, onWorkAdded, onProposal }: Props) {
  const workComposer = useContext(WorkComposerContext)
  const planningComposer = usePlanningComposer()
  const scope = useMemo(() => ({ userId, organizationId, canvasId }), [userId, organizationId, canvasId])
  const target = useMemo(() => ({ mode: "new_objective" as const, organizationId, canvasId, revision }), [organizationId, canvasId, revision])
  const panelId = useId()
  const [checkingAccess, setCheckingAccess] = useState(false)
  const accessVersion = useRef(0)
  const [signedOut, setSignedOut] = useState(false), [minimized, minimize] = useState(false)
  const [quote, setQuote] = useState<Quote | null>(null), [reason, setReason] = useState<string | null>(null)
  const [error, setError] = useState(""), [reviewBusy, setReviewBusy] = useState(false)
  const [approval, setApproval] = useState<DocumentProcessingApproval | null>(null)
  const [selection, setSelection] = useState<string | null>(null)
  const [draft, setDraft] = useState<ManagedChatDraft | null>(null)
  const [sending, setSending] = useState(false), [stopping, setStopping] = useState(false)
  const [partial, setPartial] = useState(""), [activity, setActivity] = useState<string[]>([])
  const [lastActivity, setLastActivity] = useState<{ runId: string; steps: string[] } | null>(null)
  const [sourcePickerVersion, setSourcePickerVersion] = useState(0)
  const run = useRef<{ id: string; controller: AbortController; text: string; proof?: string } | null>(null)
  const alive = useRef(true), submitLock = useRef(false), quoteVersion = useRef(0)
  const sessionFrame = useRef<HTMLDivElement>(null)
  const composerField = useRef<HTMLTextAreaElement>(null)
  const restoreFocusAfterStop = useRef(false)
  const draftRef = useRef(draft)
  const quoteUnavailable = useRef(false)
  const refreshQuote = useCallback(async () => {
    const version = ++quoteVersion.current
    try {
      const result = await quoteWorkspaceResearch(target, undefined, true)
      if (!alive.current || version !== quoteVersion.current) return
      if ("error" in result || !("maximumCredits" in result)) {
        setQuote(null)
        const why = "failure" in result ? result.failure?.code ?? null : null
        setReason(why)
        if (!limitReason(why)) setError(why === "ai_disabled" || why === "staging_capacity_busy" ? "" : result.error || "Chat is unavailable.")
        quoteUnavailable.current = true
        return
      }
      if (quoteUnavailable.current) setError("")
      quoteUnavailable.current = false
      const available = "availableCredits" in result ? result.availableCredits : undefined
      setQuote({ maximumCredits: result.maximumCredits, tariffVersion: result.tariffVersion,
        availableCredits: available, billingMode: "billingMode" in result ? result.billingMode : undefined,
        embedding: "embedding" in result && Boolean(result.embedding), nativeContext: "nativeContext" in result && Boolean(result.nativeContext) })
      setReason(available !== undefined && available < result.maximumCredits ? "credits_unavailable" : null)
    } catch {
      if (alive.current && version === quoteVersion.current) { setQuote(null); setError("Chat could not be loaded."); quoteUnavailable.current = true }
    }
  }, [target])
  useEffect(() => {
    alive.current = true
    function leave() { alive.current = false; run.current?.controller.abort() }
    function signout() { leave(); setSignedOut(true); setDraft(null) }
    window.addEventListener(COMPOSER_SIGNED_OUT_EVENT, signout)
    return () => { leave(); window.removeEventListener(COMPOSER_SIGNED_OUT_EVENT, signout) }
  }, [])
  useEffect(() => { setQuote(null); setApproval(null); void refreshQuote() }, [refreshQuote])
  const conversation = useResearchConversation(target, !signedOut, (_id, _automatic, _target, thread) => {
    if (thread && !submitLock.current) select(thread)
  }, undefined, () => readConversationSelection(scope), () => { if (!submitLock.current) select(null) })
  async function refreshAccess() {
    const version = ++accessVersion.current
    setCheckingAccess(true); setLastActivity(null); setPartial(""); setActivity([]); setApproval(null)
    run.current?.controller.abort()
    await Promise.all([conversation.retry(), refreshQuote()])
    if (alive.current && version === accessVersion.current) setCheckingAccess(false)
  }
  const revalidateAccess = useEffectEvent(refreshAccess)
  useEffect(() => subscribeWorkspaceAccessChanged(organizationId, () => { void revalidateAccess() }), [organizationId])
  function select(thread: string | null, finishingTurn = false) {
    if (thread === null) minimize(false)
    writeConversationSelection(scope, thread)
    if (thread !== selection) { draftRef.current = null; setDraft(null) }
    setSelection(thread); setApproval(null); setError("")
    if (!finishingTurn) { setPartial(""); setActivity([]); if (thread !== selection) setLastActivity(null) }
  }
  const verified = !checkingAccess && conversation.entriesLoaded && !conversation.error &&
    (selection === null ? conversation.rootId === null && (!conversation.loading || draft !== null) : conversation.rootId === selection && conversation.turns.some(turn => !turn.unavailable))
  useEffect(() => {
    if (!verified) { setDraft(null); draftRef.current = null; return }
    const next = loadManagedChatDraft(scope, selection)
    draftRef.current = next; setDraft(next)
  }, [scope, selection, verified])
  function change(next: Partial<ManagedChatDraft>) {
    if (!draftRef.current) return
    const value = { ...draftRef.current, ...next }
    draftRef.current = value; setDraft(value); saveManagedChatDraft(scope, selection, value)
    if (!selection) writeConversationSelection(scope, null)
  }
  // A reload may race the terminal stream event. An immutable private history
  // receipt for the held request is sufficient to recover without resubmission.
  const held = draft?.attempt
  const receipt = held && conversation.entries.find(entry => entry.id === held && entry.rootId === (selection ?? held))
  useEffect(() => {
    if (!verified || !receipt || !draftRef.current || submitLock.current || draftRef.current.attempt !== receipt.id) return
    let current = true
    void getWorkspaceConversation(target, receipt.rootId).then(history => {
      if (!current || submitLock.current || draftRef.current?.attempt !== receipt.id ||
        !history.turns?.some(turn => turn.id === receipt.id && !turn.unavailable)) return
      removeManagedChatDraft(scope, selection)
      select(receipt.rootId)
      const fresh = loadManagedChatDraft(scope, receipt.rootId)
      draftRef.current = fresh; setDraft(fresh)
      void conversation.show(receipt.rootId)
    }).catch(() => {})
    return () => { current = false }
    // The receipt identity and target own recovery; rendering the chat must not start another read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receipt && receipt.id, verified, scope, selection, target])
  const passage = useManagedReplyPassage(sessionFrame, draft?.quoted, verified, conversation, () => {
    change({ quoted: null })
    setError("The quoted passage is no longer available.")
  })
  const prefix = quotedPrefix(passage)
  const canQuote = verified && Boolean(selection && draft && !draft.attempt && !draft.parts) &&
    !disabled && !sending && !reviewBusy && !planningComposer?.intent
  function quoteReply(turnId: string, text: string, anchor: PassageAnchor) {
    const current = draftRef.current
    if (!canQuote || !current || !text.trim()) return
    if (quotedPrefix(text).length + Math.max(1, current.text.length) > 2000) {
      setError("Select a shorter passage to fit your message.")
      return
    }
    change({ quoted: { turnId, anchor } })
    setError("")
    requestAnimationFrame(() => {
      const field = composerField.current
      if (!field) return
      field.focus({ preventScroll: true })
      field.setSelectionRange(field.value.length, field.value.length)
    })
  }
  const worksheets = useMemo(() => conversationWorksheets(conversation.turns), [conversation.turns])
  const budgets = useMemo(() => threadBudgets(conversation.turns), [conversation.turns])
  const current = conversation.turns.at(-1)
  const lastWorkReceipt = useRef<string | undefined>(undefined)
  const workReceipt = current && !current.unavailable && parseManagedFundingReply(current.summary ?? "")?.workAdded ? current.id : undefined
  useEffect(() => {
    if (!verified || !workReceipt || !onWorkAdded || lastWorkReceipt.current === workReceipt) return
    lastWorkReceipt.current = workReceipt
    void Promise.resolve().then(onWorkAdded).catch(() => {})
  }, [verified, workReceipt, onWorkAdded])
  const usable = current && !current.unavailable && current.rootId === selection ? current : undefined
  const awaiting = usable?.status === "running" || usable?.status === "reconciling"
  useChatRecovery(!sending && reason === "staging_capacity_busy", refreshQuote)
  useChatRecovery(Boolean(held && !receipt && !sending && verified), conversation.retry)
  const reviewed = !usable?.applied && usable?.responseKind === "proposal" && usable.status === "succeeded"
  const parent = usable?.id ?? null
  const approved = !quote?.embedding || Boolean(approval && approval.parent === parent && approval.maximumCredits === quote.maximumCredits && approval.tariffVersion === quote.tariffVersion)
  const financialReason = limitReason(reason)
  async function send(sources: ComposerContextSelection[]) {
    if (!draft || !verified || !approved || !quote || disabled || !draft.text.trim() || awaiting || reviewBusy || submitLock.current || financialReason) return
    if (draft.quoted && !passage) return
    if (prefix.length + draft.text.length > 2000) return setError("Shorten your message or remove the quoted passage.")
    if (quote.billingMode && sources.length && (!quote.nativeContext || sources.length !== 1 || !sources[0].id.startsWith("document:")))
      return setError("Choose one available workspace document for this chat.")
    const id = draft.attempt ?? (selection ? crypto.randomUUID() : draft.id)
    const active = { id, controller: new AbortController(), text: "", proof: undefined as string | undefined }
    run.current = active; submitLock.current = true; setSending(true); setStopping(false)
    setPartial(""); setActivity([]); setError(""); minimize(false)
    change({ attempt: id })
    const rejectChangedSources = () => {
      if (quote.nativeContext && sources.length === 1) {
        const { token } = sources[0]
        change({ attempt: null, text: draft.text.replaceAll(token, "").trimEnd(), refs: draft.refs.filter(ref => ref.token !== token) })
        setSourcePickerVersion(version => version + 1)
      } else change({ attempt: null })
      setError("Selected context changed. Select it again.")
    }
    let steps: string[] = []
    let confirmed = false, denial: string | null = null, frame = 0
    try {
      const response = await fetch("/api/workspace-ai/chatkit", { method: "POST", credentials: "same-origin", signal: active.controller.signal,
        headers: { "content-type": "application/json", "x-chat-client": "managed", "x-chat-upload-scope": draft.id, "x-chat-scope": JSON.stringify(target), "x-chat-run": id,
          "x-chat-quote": JSON.stringify({ maximumCredits: quote.maximumCredits, tariffVersion: quote.tariffVersion, billingMode: quote.billingMode,
            ...(quote.embedding ? { embeddingApproval: approval!.tariffVersion, approvalParent: parent } : {}) }) },
        body: JSON.stringify({ type: selection ? "threads.add_user_message" : "threads.create", params: {
          ...(selection ? { thread_id: selection } : {}), input: { content: messageContent(draft.text, sources, prefix), attachments: draft.attachment ? [draft.attachment] : [], inference_options: {} } } }),
      })
      if ([400, 403, 409, 413, 422].includes(response.status)) {
        const result = await response.json().catch(() => null)
        if (alive.current && run.current === active) {
          if (response.status === 409 && result?.failure?.code === "sources_changed") {
            denial = "sources_changed"
            rejectChangedSources()
          } else {
            if ([409, 413, 422].includes(response.status)) change({ attempt: null })
            if (result?.failure?.code === "staging_capacity_busy") {
              denial = "staging_capacity_busy"; setReason(denial); setQuote(null); setError("")
            } else setError(typeof result?.error === "string" ? result.error : "Message unavailable. Check the saved chat.")
          }
        }
        return
      }
      await readManagedChatStream(response, id, event => {
        if (!alive.current || run.current !== active) return
        if (event.kind === "partial") {
          active.text += event.text; active.proof = event.proof
          if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (run.current === active) setPartial(active.text) })
        } else if (event.kind === "activity") {
          if (steps.at(-1) !== event.text) { steps = [...steps.slice(-7), event.text]; setActivity(steps) }
        }
        else if (event.kind === "denied") {
          denial = event.reason; setReason(event.reason)
          if (event.reason === "sources_changed") rejectChangedSources()
          else change({ attempt: null })
          if (event.reason === "staging_capacity_busy") { setQuote(null); setError("") }
        } else {
          confirmed = true
          cancelAnimationFrame(frame); frame = 0
          if (event.kind === "complete") { setPartial(event.text); setLastActivity({ runId: id, steps }) }
        }
      })
    } catch (cause) {
      if (alive.current && run.current === active && !active.controller.signal.aborted)
        setError(cause instanceof Error ? cause.message : "The reply was interrupted. Checking for a saved response…")
    } finally {
      cancelAnimationFrame(frame)
      if (alive.current && run.current === active) {
        if (denial === "conversation_changed") {
          await refreshAccess()
          if (alive.current && run.current === active) setError("This message wasn’t sent because the conversation changed.")
        }
        if (!denial) {
          // An interrupted transport may still have charged or saved the turn.
          // Resolve by this exact identity. A retry retains it if no receipt is visible.
          let persisted = confirmed
          if (!persisted) {
            const history = await getWorkspaceConversation(target, selection ?? id).catch(() => null)
            persisted = Boolean(history && "turns" in history && history.turns?.some(turn => turn.id === id && !turn.unavailable))
          }
          if (alive.current && run.current === active && persisted) {
            removeManagedChatDraft(scope, selection)
            select(selection ?? id, true); await conversation.record(id, "refresh", selection ?? id)
            if (alive.current && run.current === active) { const fresh = loadManagedChatDraft(scope, selection ?? id); setDraft(fresh); draftRef.current = fresh; void refreshQuote() }
          }
        }
        if (alive.current && run.current === active) { setSending(false); setStopping(false); setActivity([]); setPartial(""); run.current = null; submitLock.current = false }
      }
    }
  }
  useEffect(() => {
    if (sending || !restoreFocusAfterStop.current) return
    restoreFocusAfterStop.current = false
    // A saved first turn remounts the composer under its new thread ID.
    if (document.activeElement === document.body && document.hasFocus()) composerField.current?.focus({ preventScroll: true })
  }, [sending])
  async function stop() {
    const active = run.current
    if (!active || stopping) return
    composerField.current?.focus({ preventScroll: true })
    restoreFocusAfterStop.current = document.activeElement === composerField.current
    setStopping(true)
    try {
      const result = await stopWorkspaceResearch(active.id, target, active.text.trim() && active.proof ? { text: active.text, proof: active.proof } : undefined)
      if (!alive.current || run.current !== active) return
      if ("error" in result) setError(result.error || "Stop could not be confirmed.")
      else active.controller.abort()
    } catch { if (alive.current && run.current === active) setError("Stop could not be confirmed. Check the saved chat.") }
    finally { if (alive.current && run.current === active) setStopping(false) }
  }
  const empty = verified && !selection && !conversation.turns.length && !sending && !draft?.attempt
  const hasTranscript = sending || (verified && selection !== null)
  const unavailable = !verified && conversation.entriesLoaded && !conversation.loading && !checkingAccess
  const historyError = conversation.error === chatRoleRequired
    ? <p role="status" className="px-3 py-2 text-sm">{chatRoleRequired}</p>
    : conversation.error ? <Button variant="link" type="button" onClick={() => void conversation.retry()}>Retry chat history</Button>
    : unavailable && <p role="status" className="text-sm text-muted-foreground">Chat unavailable.</p>
  const showHistoryStatus = checkingAccess || Boolean(conversation.error) || (!verified && !sending)
  const loadingChat = showHistoryStatus && !historyError
  if (signedOut) return null
  return <div ref={sessionFrame} data-workspace-chatkit data-workspace-chat-session="true" className={`${styles.session} nodrag nopan nowheel flex w-full min-w-0 flex-col gap-2`}>
    <WorkspaceChatSidebar conversation={conversation} disabled={disabled || sending || reviewBusy || conversation.error === chatRoleRequired}
      onNew={() => { conversation.clear(); select(null) }} onDeleted={() => { removeManagedChatDraft(scope, selection); conversation.clear(); select(null) }} />
    {hasTranscript && <Button type="button" variant="ghost" size="icon" className="size-7 self-end rounded-full [@media(pointer:coarse)]:size-11" data-chatkit-disclosure
      aria-label={minimized ? "Open chat" : "Minimize chat"} aria-controls={panelId} aria-expanded={!minimized} onClick={() => minimize(value => !value)}>
      {minimized ? <Maximize2 aria-hidden /> : <Minus aria-hidden />}
    </Button>}
    {(hasTranscript || !verified) && !loadingChat && <div id={panelId} className="border border-transparent text-foreground" hidden={minimized}>
      <div className={chatPanelClass}>
        {showHistoryStatus ? <div className="grid h-full place-items-center">{historyError}</div> : (
        <ResearchConversationView conversation={conversation} currentPrompt={prefix + (draft?.text ?? "")} pending={sending} onOpenPlan={onOpenPlan} renderPrompt={renderPrompt}
          renderActivity={turn => turn.id === lastActivity?.runId && <ManagedChatActivityDetails steps={lastActivity.steps} />}
          renderReply={turn => {
            const summary = turn.summary ?? ""
            const budget = budgetReceipt(turn, readSubmittedFile(turn.prompt))
            if (budget) return <UploadedCsvBudgetReply runId={turn.id} receipt={budget} />
            if (budgets.has(turn.id)) {
              const budget = budgets.get(turn.id)
              return budget ? <ManagedBudgetTablePreview draft={budget.versions[budget.versions.length - 1].table}
                versions={budget.versions} organizationId={organizationId} canvasId={canvasId} runId={budget.sourceRunId} /> : null
            }
            const funding = parseManagedFundingReply(summary)
            if (funding) return <ResearchChatReply text={funding.text} sources={turn.sources} quoteTurnId={turn.id} onQuote={canQuote ? (text, anchor) => quoteReply(turn.id, text, anchor) : undefined} />
            const documentDraft = parseManagedDocumentDraft(summary)
            if (documentDraft) return <ManagedDocumentCard key={turn.id} runId={turn.id} organizationId={organizationId}
              canvasId={canvasId} draft={documentDraft} disabled={disabled || sending} />
            const form = parseManagedPlanFormPreview(summary)
            if (form && turn.turn > 1 && isManagedFormQuestionEdit(turn.prompt))
              return <ManagedFormQuestionRevision key={turn.id} runId={turn.id} organizationId={organizationId} canvasId={canvasId} question={form.question} />
            if (form)
              return <ManagedPlanFormPreview runId={turn.id} organizationId={organizationId} canvasId={canvasId} summary={summary} />
            const widget = parseManagedWidget(summary)
            if (widget) return <ManagedWidgetReply widget={widget} sources={turn.sources} />
            const worksheet = worksheets.get(turn.id)
            return <ResearchChatReply text={summary} worksheet={worksheet && { ...worksheet,
              content: worksheet.sheet && <ManagedChatWorksheet sheet={worksheet.sheet} scope={[userId, organizationId, canvasId ?? "default", turn.rootId].join(":")} />,
            }} sources={turn.sources} quoteTurnId={turn.id} onQuote={canQuote ? (text, anchor) => quoteReply(turn.id, text, anchor) : undefined} />
          }}
          panel={sending && !(current && current.id === run.current?.id && current.summary) && (partial.trim() && !partial.trimStart().startsWith("{")
            ? <><ManagedChatActivityDetails steps={activity} /><ResearchChatReply text={partial} streaming /></>
            : <ManagedChatActivity steps={activity} />)} />)}
        {verified && !sending && usable && (awaiting || reviewed) && <WorkspaceChatKitReview key={usable.id} userId={userId} runId={usable.id} target={usable.target ?? target}
          disabled={disabled} onBusy={setReviewBusy} onProposal={onProposal} onStatus={(id, status) => { if (status !== usable.status) { void conversation.record(id, status); void refreshQuote() } }} />}
      </div>
    </div>}
    {minimized && historyError}
    {conversation.error !== chatRoleRequired && (financialReason || error) && <p role="status" className="rounded-xl border bg-card px-3 py-2 text-sm text-card-foreground">{financialReason || error}</p>}
    {(!quote?.billingMode && (quote || financialReason)) && <ManagedChatCreditStatus organizationId={organizationId} maximum={quote?.maximumCredits ?? 0} reason={reason} onRefresh={() => void refreshQuote()} />}
    {quote?.embedding && !sending && !awaiting && <ChatKitDocumentConsent key={JSON.stringify([parent, revision, quote.tariffVersion])} target={target} parent={parent} approved={approved} onApprove={setApproval} />}
    {(empty || loadingChat) && <div id={loadingChat ? panelId : undefined} role="region" aria-label="Chat conversation"
      data-chat-welcome hidden={loadingChat && minimized} className="px-4 pb-5 text-center">
      <p role={loadingChat ? "status" : undefined} className={loadingChat ? "text-sm leading-7 text-muted-foreground" : "text-xl font-medium"}>
        {loadingChat ? "Loading chat…" : "What should we work on?"}
      </p>
    </div>}
    <PlanningComposerSlot inlineObjective={Boolean(verified && draft)} disabled={disabled || sending || reviewBusy}>
    {verified && draft ? <ManagedChatComposer placeholder="Let's get to work..." field={composerField} passage={passage} key={selection ?? "new"} target={target} root={selection} draft={draft} change={change}
      commands={commands} openDocument={openDocument} frozen={disabled || sending || reviewBusy || !verified}
      sources={quote?.billingMode ? (quote.nativeContext ? "native" : "none") : "all"} sendDisabled={Boolean(draft.quoted && !passage) || !quote || !approved || Boolean(financialReason) || Boolean(awaiting)}
      running={sending} stopping={stopping} sourcePickerVersion={sourcePickerVersion} onStop={() => void stop()} onSend={refs => void send(refs)} error={setError} /> : <ChatComposerPlaceholder unavailable={Boolean(historyError)} contextBar={Boolean(workComposer)} />}
    </PlanningComposerSlot>
  </div>
}
