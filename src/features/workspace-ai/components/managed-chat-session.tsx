"use client"

import { chatRoleRequired } from "../lib/research-conversation"

import { useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from "react"
import { readSubmittedFile, splitQuotedPrompt } from "../lib/chat-prompt"
import type { ComposerCommands } from "@/lib/workspace/composer-commands"
import Minus from "lucide-react/dist/esm/icons/minus"
import Maximize2 from "lucide-react/dist/esm/icons/maximize-2"
import { Button } from "@/components/ui/button"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import { isNativeDocumentContextItem, type ComposerContextSelection } from "@/lib/workspace/composer-context"
import { ManagedChatConversationFrame, ManagedChatTasksOverlay } from "./managed-chat-conversation-frame"
import { WorkComposerContext, WorkspaceChatPanels } from "@/components/workspace/work-composer-context"
import { canRetryPlainDraft, readSavedChatTurn, useSubmittedChatRecovery, type SavedChatPage } from "./use-submitted-chat-recovery"
import { stopWorkspaceResearch } from "../research-actions"
import { COMPOSER_SIGNED_OUT_EVENT, readConversationSelection, writeConversationSelection } from "../lib/conversation-composer-draft"
import { loadManagedChatDraft, removeManagedChatDraft, saveManagedChatDraft, type ManagedChatDraft } from "../lib/managed-chat-draft"
import { readManagedChatStream } from "../lib/managed-chat-stream"
import { calculateCsvCategorySummary } from "@/features/workspace-data-views/lib/table-analysis"
import { attachmentRowId, SourceRowLink, UploadedCsvCategorySummary } from "./uploaded-csv-category-summary"
import { parseUploadedCsvBudgetReply } from "../lib/uploaded-csv-budget"
import type { ResearchConversationTurn } from "../lib/research-conversation"
import { parseManagedFundingReply } from "../lib/managed-funding-reply"
import { ManagedEmailDraft } from "./managed-email-draft"
import { parseManagedDocumentDraft } from "../lib/managed-document-draft"
import { conversationWorksheets, worksheetFromMarkdownBlock } from "../lib/managed-chat-worksheet"
import { SubmittedCsvSheet } from "./chat-file-sheet"
import { ManagedChatWorksheet } from "./managed-chat-worksheet"
import { threadBudgets } from "../lib/managed-budget-thread"
import { parseManagedWidget } from "../lib/managed-widget"
import { ManagedWidgetReply } from "./managed-widget-reply"
import { ManagedFormQuestionRevision } from "./managed-form-question-revision"
import { isManagedFormQuestionEdit, parseManagedPlanFormPreview } from "../lib/managed-plan-form-preview"
import type { NewObjectiveTarget } from "../research-types"
import { ChatKitDocumentConsent, type DocumentProcessingApproval } from "./chatkit-document-consent"
import { WorkspaceChatSidebar } from "./chat-sidebar"
import { ChatComposerPlaceholder, ChatTranscriptPanel, chatDisclosureClass, chatSessionClass } from "@/components/workspace/workspace-chat-loading"
import { PlanningComposerSlot } from "./planning-composer-slot"
import { quotedPrefix, type PassageAnchor } from "../lib/reply-passage"
import { useManagedReplyPassage } from "./use-managed-reply-passage"
import { ManagedChatComposer } from "./managed-chat-composer"
import { limitReason, useManagedChatQuote } from "./use-managed-chat-quote"
import { ManagedChatCreditStatus } from "./managed-chat-credit-status"
import { ManagedDocumentCard } from "./managed-document-card"
import { WorksheetVarianceReply } from "./worksheet-variance-reply"
import { ManagedBudgetTablePreview } from "./managed-budget-table-preview"
import { ManagedPlanFormPreview } from "./managed-plan-form-preview"
import { usePlanningComposer } from "@/components/workspace/planning-composer-context"
import { ManagedChatActivity, ManagedChatActivityDetails } from "./managed-chat-activity"
import { ResearchChatReply } from "./research-chat-response"
import { ResearchConversationView } from "./research-conversation-view"
import { useResearchConversation } from "./use-research-conversation"
import { useChatRecovery } from "../hooks/use-chat-recovery"
import { ManagedDeliveryStatus } from "./managed-delivery-status"
import { WorkspaceChatKitReview } from "./workspace-chatkit-review"

type Props = Omit<NewObjectiveTarget, "mode"> & {
  userId: string; disabled: boolean; canvasBusy?: boolean; commands?: ComposerCommands; openDocument?: () => void
  onOpenPlan?: (id: string) => void; onWorkAdded?: () => void | Promise<unknown>; onProposal?: ComponentProps<typeof WorkspaceChatKitReview>["onProposal"]
}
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

function budgetReceipt(turn: ResearchConversationTurn, file: ReturnType<typeof readSubmittedFile>) {
  const receipt = parseUploadedCsvBudgetReply(turn.summary ?? "")
  if (!file || !receipt || receipt.name !== file.attachedText.name) return null
  if ("report" in receipt) {
    try {
      const summary = calculateCsvCategorySummary(file.attachedText.content)
      return summary.total === receipt.total ? { ...receipt, ...summary, chart: /\b(chart|graph|plot)\b/i.test(file.message) } : null
    } catch { return null }
  }
  return receipt.rows.some(([, , end]) => end > file.attachedText.content.length) ? null : receipt
}

function renderPrompt(prompt: string, turn: ResearchConversationTurn, organizationId: string, canvasId: string | null) {
  const file = readSubmittedFile(prompt)
  if (!file) {
    const quoted = splitQuotedPrompt(prompt)
    if (!quoted) return prompt
    return <><blockquote className="mb-2 border-s-2 border-muted-foreground/50 ps-2 text-sm text-muted-foreground">
      {quoted.passage}</blockquote><span>{quoted.message}</span></>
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
  </details>{/\.csv$/i.test(name) && <SubmittedCsvSheet key={turn.id} {...{ name, content, organizationId, canvasId }} runId={turn.id} />}</>
}

function UploadedCsvBudgetReply({ runId, organizationId, canvasId, receipt }: { runId: string; organizationId: string; canvasId: string | null; receipt: NonNullable<ReturnType<typeof budgetReceipt>> }) {
  if ("report" in receipt) return <UploadedCsvCategorySummary runId={runId} organizationId={organizationId} canvasId={canvasId} summary={receipt} chart={receipt.chart} />
  return <div className="min-w-0 space-y-1 text-sm">
    <p>{receipt.category} total: ${receipt.total}.</p>
    <div className="break-all text-xs text-muted-foreground">{receipt.name}</div>
    <ul aria-label="Source rows" className="flex flex-wrap gap-x-3">
      {receipt.rows.map(([row]) => <li key={row}><SourceRowLink runId={runId} row={row} /></li>)}
    </ul>
  </div>
}

function renderTurnActivity({ userId, target, current, sending, awaiting, recoveringDraft, activeId, partial, activity, refresh, onNewChat }: {
  userId: string; target: NewObjectiveTarget; current?: ResearchConversationTurn; sending: boolean; awaiting: boolean
  recoveringDraft: boolean; activeId?: string; partial: string; activity: string[]; refresh: () => Promise<void>; onNewChat: () => void
}) {
  if (!sending) {
    if (current?.deliveryState)
      return <ManagedDeliveryStatus userId={userId} runId={current.id} target={target} recoverOnLoad={current.deliveryState === "recoverable"} onResolved={refresh} onNewChat={onNewChat} />
    if (recoveringDraft || awaiting)
      return <ManagedChatActivity steps={[recoveringDraft ? "Checking whether your message was received…" : "Checking the saved reply…"]} />
    return null
  }
  if (current && current.id === activeId && current.summary) return null
  if (partial.trim() && !partial.trimStart().startsWith("{"))
    return <><ManagedChatActivityDetails steps={activity} /><ResearchChatReply text={partial} streaming /></>
  return <ManagedChatActivity steps={activity} />
}

function savedTurnState(current: ResearchConversationTurn | undefined, selection: string | null) {
  const usable = current && !current.unavailable && current.rootId === selection ? current : undefined
  const awaiting = usable?.status === "running" || usable?.status === "reconciling"
  const reviewed = !usable?.applied && usable?.responseKind === "proposal" && usable.status === "succeeded"
  const awaitingRun = awaiting && !usable?.deliveryState
  return { usable, awaiting, awaitingRun, reviewed, canReview: reviewed || awaitingRun }
}

function isConversationVerified(
  conversation: ReturnType<typeof useResearchConversation>,
  checkingAccess: boolean,
  selection: string | null,
  draft: ManagedChatDraft | null,
) {
  if (checkingAccess || !conversation.entriesLoaded || conversation.error) return false
  if (selection === null) {
    return conversation.rootId === null && (!conversation.loading || draft !== null)
  }
  return conversation.rootId === selection && conversation.turns.some(turn => !turn.unavailable)
}

export function ManagedChatSession({ userId, organizationId, canvasId, revision, disabled, canvasBusy = false, commands, openDocument, onOpenPlan, onWorkAdded, onProposal }: Props) {
  const writesDisabled = disabled || canvasBusy
  const panels = useContext(WorkspaceChatPanels)
  const workComposer = useContext(WorkComposerContext)
  const planningComposer = usePlanningComposer()
  const scope = useMemo(() => ({ userId, organizationId, canvasId }), [userId, organizationId, canvasId])
  const target = useMemo(() => ({ mode: "new_objective" as const, organizationId, canvasId, revision }), [organizationId, canvasId, revision])
  const panelId = useId()
  const [checkingAccess, setCheckingAccess] = useState(false)
  const accessVersion = useRef(0)
  const [signedOut, setSignedOut] = useState(false)
  const visibilityKey = `workspace-ai:chat-minimized:${userId}:${organizationId}:${canvasId ?? "default"}`
  const [minimized, setMinimized] = useState(() => {
    try { return localStorage.getItem(visibilityKey) === "true" } catch { return false }
  })
  function minimize(value: boolean) {
    setMinimized(value)
    try { localStorage.setItem(visibilityKey, String(value)) } catch { /* Keep using in-memory state. */ }
  }
  const [error, setError] = useState(""), [reviewBusy, setReviewBusy] = useState(false)
  const [approval, setApproval] = useState<DocumentProcessingApproval | null>(null)
  const [selection, setSelection] = useState<string | null>(null)
  const selectedThread = useRef(selection)
  const [draft, setDraft] = useState<ManagedChatDraft | null>(null)
  const [sending, setSending] = useState(false), [stopping, setStopping] = useState(false)
  const [partial, setPartial] = useState(""), [activity, setActivity] = useState<string[]>([])
  const [lastActivity, setLastActivity] = useState<{ runId: string; steps: string[] } | null>(null)
  const [sourcePickerVersion, setSourcePickerVersion] = useState(0)
  const run = useRef<{ id: string; prompt: string; controller: AbortController; text: string; proof?: string } | null>(null)
  const admissionRequested = useRef(false)
  const alive = useRef(true), submitLock = useRef(false)
  const sessionFrame = useRef<HTMLDivElement>(null)
  const composerField = useRef<HTMLTextAreaElement>(null)
  const restoreFocusAfterStop = useRef(false)
  const draftRef = useRef(draft)
  const { quote, reason, handleRefusal, setQuote, setReason, refreshQuote, invalidateQuote } = useManagedChatQuote(target, alive, setError)
  useEffect(() => {
    alive.current = true
    function leave() { alive.current = false; admissionRequested.current = false; invalidateQuote(); run.current?.controller.abort() }
    function signout() { leave(); setSignedOut(true); setDraft(null) }
    window.addEventListener(COMPOSER_SIGNED_OUT_EVENT, signout)
    return () => { leave(); window.removeEventListener(COMPOSER_SIGNED_OUT_EVENT, signout) }
  }, [invalidateQuote])
  function select(thread: string | null, finishingTurn = false) {
    selectedThread.current = thread
    writeConversationSelection(scope, thread)
    if (thread !== selection && !finishingTurn) { draftRef.current = null; setDraft(null) }
    setSelection(thread); setApproval(null); setError("")
    if (!finishingTurn) { setPartial(""); setActivity([]); if (thread !== selection) setLastActivity(null) }
  }
  const conversation = useResearchConversation(target, !signedOut, (_id, _automatic, _target, thread) => {
    if (thread && !submitLock.current) select(thread)
  }, undefined, () => readConversationSelection(scope), () => { if (!submitLock.current) select(null) })
  useEffect(() => { setApproval(null) }, [revision])
  async function refreshAccess() {
    const version = ++accessVersion.current
    setCheckingAccess(true); setLastActivity(null); setPartial(""); setActivity([]); setApproval(null)
    // Detach the owner before aborting: queued frames, terminal events and
    // finally/retry callbacks must not resurrect data from the old access state.
    const previous = run.current
    run.current = null
    if (previous) { previous.text = ""; previous.proof = undefined; previous.controller.abort() }
    submitLock.current = false
    setSending(false); setStopping(false)
    admissionRequested.current = true
    await Promise.all([conversation.retry(), refreshQuote()])
    if (!alive.current || version !== accessVersion.current) return false
    setCheckingAccess(false)
    return true
  }
  const revalidateAccess = useEffectEvent(refreshAccess)
  useEffect(() => subscribeWorkspaceAccessChanged(organizationId, () => { void revalidateAccess() }), [organizationId])
  const verified = isConversationVerified(conversation, checkingAccess, selection, draft)
  const loadInitialQuote = useEffectEvent(refreshQuote)
  useEffect(() => {
    // Next queues server actions. Restore the transcript before asking what the next send costs.
    if (!verified || admissionRequested.current) return
    admissionRequested.current = true
    void loadInitialQuote()
  }, [verified])
  useLayoutEffect(() => {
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
  const { usable, awaiting, awaitingRun, reviewed, canReview } = savedTurnState(current, selection)
  const retryNewChatAdmission = verified && !selection && !held && Boolean(draft?.text.trim()) && !quote &&
    (reason === "staging_not_authorized" || reason === "admission_unavailable")
  useChatRecovery(!sending && (reason === "staging_capacity_busy" || retryNewChatAdmission), refreshQuote)
  function finishSavedTurn(thread: string, page: SavedChatPage) {
    removeManagedChatDraft(scope, selection)
    void conversation.adoptSavedTurn(thread, page)
    select(thread, true)
    const next = loadManagedChatDraft(scope, thread)
    draftRef.current = next; setDraft(next)
    setSourcePickerVersion(version => version + 1)
    void refreshQuote()
  }
  const receiptMissing = useSubmittedChatRecovery({ enabled: verified && !sending, held, awaiting: awaitingRun, selection, target, alive, accessVersion,
    selectedThread, submitLock, draftRef, refresh: conversation.retry, onRecovered: finishSavedTurn })
  const parent = usable?.id ?? null
  const approved = !quote?.embedding || Boolean(approval && approval.parent === parent && approval.maximumCredits === quote.maximumCredits && approval.tariffVersion === quote.tariffVersion)
  const financialReason = limitReason(reason)
  const composerNotice = financialReason || error || (reason === "staging_capacity_busy"
    ? "New messages are paused while Coach House checks an earlier request for this organization. You can still write a draft." : "")
  const canSubmit = quote !== null && approved && !financialReason && !awaiting && !reviewBusy && !writesDisabled
  async function send(sources: ComposerContextSelection[]) {
    if (!canSubmit || !draft || !verified || !draft.text.trim() || submitLock.current) return
    if (draft.quoted && !passage) return
    if (prefix.length + draft.text.length > 2000) return setError("Shorten your message or remove the quoted passage.")
    if (quote.worksheetReport && sources.length && (sources.length !== 1 || sources[0].sourceKind !== "native_worksheet")) return setError("Choose one native worksheet using @ before requesting the report.")
    if (quote.billingMode && !quote.worksheetReport && sources.length && (!quote.nativeContext || sources.length !== 1 || !isNativeDocumentContextItem(sources[0])))
      return setError("Choose one available workspace document for this chat.")
    const id = draft.attempt ?? (selection ? crypto.randomUUID() : draft.id)
    const active = { id, prompt: prefix + draft.text, controller: new AbortController(), text: "", proof: undefined as string | undefined }
    if (panels?.activePanel) panels[panels.activePanel].toggle()
    run.current = active; submitLock.current = true; setSending(true); setStopping(false)
    setPartial(""); setActivity(["Sending…"]); setError(""); minimize(false)
    change({ attempt: id })
    const rejectChangedSources = () => {
      if (quote.nativeContext && sources.length === 1) {
        const { token } = sources[0]
        change({ attempt: null, text: draft.text.replaceAll(token, "").trimEnd(), refs: draft.refs.filter(ref => ref.token !== token) })
        setSourcePickerVersion(version => version + 1)
      } else change({ attempt: null })
      setError("Selected context changed. Select it again.")
    }
    const showAdmissionRefusal = (code: string) => handleRefusal(code, () => change({ attempt: null }))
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
          if (response.status === 409 && result?.reserved === false && showAdmissionRefusal(result.failure?.code)) {
            denial = result.failure.code
          } else if (response.status === 409 && result?.reserved !== true && result?.failure?.code === "sources_changed") {
            denial = "sources_changed"
            rejectChangedSources()
          } else {
            if (result?.reserved === false || (result?.reserved !== true && [409, 413, 422].includes(response.status))) change({ attempt: null })
            if (result?.reserved !== true && result?.failure?.code === "staging_capacity_busy") {
              denial = "staging_capacity_busy"; setReason(denial); setQuote(null); setError("")
            } else setError(typeof result?.error === "string" ? result.error : "Message unavailable. Check the saved chat.")
          }
        }
        return
      }
      if (response.ok && alive.current && run.current === active) setActivity(["Waiting for a reply…"])
      await readManagedChatStream(response, id, event => {
        if (!alive.current || run.current !== active) return
        if (event.kind === "partial") {
          active.text += event.text; active.proof = event.proof
          if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (run.current === active) setPartial(active.text) })
        } else if (event.kind === "activity") {
          if (steps.at(-1) !== event.text) { steps = [...steps.slice(-7), event.text]; setActivity(steps) }
        }
        else if (event.kind === "denied") {
          denial = event.reason
          if (showAdmissionRefusal(event.reason)) return
          setReason(event.reason)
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
          const currentAccess = await refreshAccess()
          if (currentAccess && !run.current && selectedThread.current === selection)
            setError("This message wasn’t sent because the conversation changed.")
        }
        if (!denial) {
          // An interrupted transport may still have charged or saved the turn.
          // Resolve by this exact identity. A retry retains it if no receipt is visible.
          const persisted = await readSavedChatTurn(target, selection ?? id, id)
          if (confirmed && typeof persisted === "string" && alive.current && run.current === active) {
            setError("The reply arrived. Checking your saved chat…")
          }
          if (alive.current && run.current === active && typeof persisted !== "string") finishSavedTurn(selection ?? id, persisted)
        }
        if (alive.current && run.current === active) { setSending(false); setStopping(false); setActivity([]); setPartial(""); run.current = null; submitLock.current = false }
      }
    }
  }
  useEffect(() => {
    if (sending || !restoreFocusAfterStop.current) return
    restoreFocusAfterStop.current = false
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
  const recoveringDraft = Boolean(verified && held && !sending)
  // A plain message can be retried under its original idempotency key. Source-bound
  // messages require their original references and stay in read-only recovery.
  const retryMissing = receiptMissing && canRetryPlainDraft(draft) && canSubmit
  const submitted = sending || recoveringDraft
  const hasTranscript = sending || (verified && (selection !== null || recoveringDraft))
  const unavailable = !sending && !verified && conversation.entriesLoaded && !conversation.loading && !checkingAccess
  const historyError = conversation.error === chatRoleRequired
    ? <p role="status" className="px-3 py-2 text-sm">{chatRoleRequired}</p>
    : conversation.error ? <Button variant="link" type="button" onClick={() => void conversation.retry()}>Retry chat history</Button>
    : unavailable && <p role="status" className="text-sm text-muted-foreground">Chat unavailable.</p>
  function openNewChat() { minimize(false); conversation.clear(); select(null) }
  const showHistoryStatus = checkingAccess || Boolean(conversation.error) || (!verified && !sending)
  const loadingChat = showHistoryStatus && !historyError
  const review = verified && !sending && usable && canReview
    ? { id: usable.id, content: <WorkspaceChatKitReview key={usable.id} userId={userId} runId={usable.id} target={usable.target ?? target}
      inline={reviewed} shownSummary={usable.summary} disabled={writesDisabled} onBusy={setReviewBusy} onProposal={onProposal}
      onStatus={(id, status) => { if (status !== usable.status) { void conversation.record(id, status); void refreshQuote() } }} /> }
    : undefined
  if (signedOut) return null
  return <div ref={sessionFrame} data-workspace-chatkit data-workspace-chat-session="true" className={`${chatSessionClass} nodrag nopan nowheel`}>
    <WorkspaceChatSidebar conversation={{ ...conversation, show: id => { minimize(false); return conversation.show(id) } }} disabled={disabled || sending || reviewBusy || conversation.error === chatRoleRequired}
      onNew={openNewChat} onDeleted={() => { removeManagedChatDraft(scope, selection); conversation.clear(); select(null) }} />
    <ManagedChatConversationFrame>
      {(hasTranscript || (loadingChat && minimized)) ? <Button type="button" variant="ghost" size="icon" className={chatDisclosureClass} data-chatkit-disclosure
        aria-label={minimized ? "Open chat" : "Minimize chat"} aria-controls={panelId} aria-expanded={!minimized} onClick={() => minimize(!minimized)}>
        {minimized ? <Maximize2 aria-hidden /> : <Minus aria-hidden />}
      </Button> : loadingChat && <div aria-hidden data-chat-disclosure-placeholder className={chatDisclosureClass} />}
      <ChatTranscriptPanel id={panelId} hidden={minimized && !empty}
        state={loadingChat ? "loading" : historyError ? "unavailable" : empty ? "welcome" : "conversation"}>
          {historyError ? <div className="grid h-full place-items-center">{historyError}</div> : (
          <ResearchConversationView turnReview={reviewed ? review : undefined}
            conversation={conversation} currentPrompt={run.current?.prompt ?? (prefix + (draft?.text ?? ""))} pending={submitted} pendingId={held ?? run.current?.id} onOpenPlan={onOpenPlan} renderPrompt={(prompt, turn) => renderPrompt(prompt, turn, organizationId, canvasId)}
            renderActivity={turn => turn.id === lastActivity?.runId && <ManagedChatActivityDetails steps={lastActivity.steps} />}
            renderReply={turn => {
              const summary = turn.summary ?? ""
              if (turn.varianceReport) return <WorksheetVarianceReply key={turn.id + turn.varianceReport.sourceRevision}
                report={turn.varianceReport} target={target} runId={turn.id} />
              const budget = budgetReceipt(turn, readSubmittedFile(turn.prompt))
              if (budget) return <UploadedCsvBudgetReply runId={turn.id} organizationId={organizationId} canvasId={canvasId} receipt={budget} />
              if (budgets.has(turn.id)) {
                const budget = budgets.get(turn.id)
                return budget ? <ManagedBudgetTablePreview draft={budget.versions[budget.versions.length - 1].table}
                  versions={budget.versions} organizationId={organizationId} canvasId={canvasId} runId={budget.sourceRunId} /> : null
              }
              const funding = parseManagedFundingReply(summary)
              if (funding) return <ResearchChatReply text={funding.text} sources={turn.sources} quoteTurnId={turn.id} onQuote={canQuote ? (text, anchor) => quoteReply(turn.id, text, anchor) : undefined} />
              const documentDraft = parseManagedDocumentDraft(summary)
              if (documentDraft?.kind === "email_draft") return <ManagedEmailDraft key={[organizationId, canvasId, turn.id].join("/")}
                runId={turn.id} organizationId={organizationId} canvasId={canvasId} title={documentDraft.title} body={documentDraft.body} starter={documentDraft.origin === "starter_template"}
                hasSources={Boolean(turn.sources?.length)} disabled={writesDisabled || sending} />
              if (documentDraft) return <ManagedDocumentCard key={turn.id} runId={turn.id} organizationId={organizationId}
                canvasId={canvasId} draft={documentDraft} disabled={writesDisabled || sending} />
              const form = parseManagedPlanFormPreview(summary)
              if (form && turn.turn > 1 && isManagedFormQuestionEdit(turn.prompt))
                return <ManagedFormQuestionRevision key={turn.id} runId={turn.id} organizationId={organizationId} canvasId={canvasId} question={form.question} />
              if (form)
                return <ManagedPlanFormPreview runId={turn.id} organizationId={organizationId} canvasId={canvasId} summary={summary} />
              const widget = parseManagedWidget(summary)
              if (widget) return <ManagedWidgetReply widget={widget} sources={turn.sources} />
              const worksheet = worksheets.get(turn.id)
              const worksheetScope = [userId, organizationId, canvasId ?? "default", turn.rootId].join(":")
              return <ResearchChatReply text={summary} renderSheetBlock={(start, end) => {
                const sheet = worksheetFromMarkdownBlock(turn.id, summary, start, end)
                return sheet && <ManagedChatWorksheet {...{ sheet, organizationId, canvasId }} scope={worksheetScope} />
              }} worksheet={worksheet && { ...worksheet,
                content: worksheet.sheet && <ManagedChatWorksheet organizationId={organizationId} canvasId={canvasId} sheet={worksheet.sheet} scope={worksheetScope} />,
              }} sources={turn.sources} quoteTurnId={turn.id} onQuote={canQuote ? (text, anchor) => quoteReply(turn.id, text, anchor) : undefined} />
            }}
            panel={retryMissing ? <div className="flex flex-wrap items-center gap-2">
              <span role="status" className="text-sm text-muted-foreground">No saved reply yet. You can retry this message.</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void send([])}>Retry message</Button>
            </div> : renderTurnActivity({ userId, target, current: usable, sending, awaiting, recoveringDraft,
              activeId: run.current?.id, partial, activity, refresh: conversation.retry, onNewChat: openNewChat })} />)}

          {!reviewed && review?.content}
      </ChatTranscriptPanel>
    </ManagedChatConversationFrame>
    {minimized && historyError}
    {conversation.error !== chatRoleRequired && composerNotice && !recoveringDraft && <p role="status" className="rounded-xl border bg-card px-3 py-2 text-sm text-card-foreground">{composerNotice}</p>}
    {(!quote?.billingMode && (quote || financialReason)) && <ManagedChatCreditStatus organizationId={organizationId} maximum={quote?.maximumCredits ?? 0} reason={reason} onRefresh={() => void refreshQuote()} />}
    {quote?.embedding && !sending && !awaiting && <ChatKitDocumentConsent key={JSON.stringify([parent, revision, quote.tariffVersion])} target={target} parent={parent} approved={approved} onApprove={setApproval} />}
    <div className="relative min-w-0">
      <ManagedChatTasksOverlay />
      <PlanningComposerSlot inlineObjective={Boolean(verified && draft)} disabled={writesDisabled || sending || reviewBusy}>
        {verified && draft ? <ManagedChatComposer placeholder="Let's get to work..." field={composerField} passage={passage} key={draft.id} target={target} root={selection} draft={draft} change={change}
          commands={canvasBusy ? undefined : commands} openDocument={openDocument} canvasBusy={canvasBusy} frozen={disabled || sending || reviewBusy || !verified}
          sources={quote?.worksheetReport ? "worksheet" : quote?.billingMode ? (quote.nativeContext ? "native" : "none") : "all"} sendDisabled={!canSubmit || Boolean(draft.quoted && !passage)}
          submitted={submitted} running={sending} stopping={stopping} sourcePickerVersion={sourcePickerVersion} onStop={() => void stop()} onSend={refs => void send(refs)} error={setError} /> : <ChatComposerPlaceholder unavailable={Boolean(historyError)} contextBar={Boolean(workComposer)} panels={panels} />}
      </PlanningComposerSlot>
    </div>
  </div>
}
