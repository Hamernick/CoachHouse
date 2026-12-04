"use client"
import { chatPlanWidgetClass, chatPlanWidgetStyle } from "./chat-plan-widget"
import { useChatRecovery } from "../hooks/use-chat-recovery"
import { isResearchReply } from "../lib/research-response"
import { ResearchChatActivity, ResearchChatReply, type ChatActivityStep } from "./research-chat-response"
import { useResearchChatStream } from "./use-research-chat-stream"
import { ManagedChatQuestionnaire } from "./managed-chat-questionnaire"
import type { ManagedQuestionProjection } from "../managed-conversation-types"
import { ResearchBoardAddButton } from "./research-board-drop"
import type { ResearchPlacement } from "../lib/research-placement"
import { useAiUsageRequest } from "@/features/ai-credits/client"
import { isNativeDocumentContextItem, type ComposerContextReference, type ComposerContextItem } from "@/lib/workspace/composer-context"
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react"
import { ResearchPublicOptions } from "./research-public-brief"
import { useResearchPublicBrief, type ResearchQuote } from "./use-research-public-brief"
import { ParticleButton as Button, ParticleTextarea as Textarea, ParticleSelect } from "@/components/ui/particle-ui"
import { quoteWorkspaceResearch, getWorkspaceResearch, stopWorkspaceResearch } from "../research-actions"
import { type ResearchTarget, type ResearchResult, type ResearchRequest, type ManagedQuestionResponseRequest } from "../research-types"
import { researchSnapshotSchema } from "../lib/research-snapshot"
import { ResearchReview, type ResearchPlanContext } from "./research-review"
import { visibleResearchNotice, researchRecovery, researchRecoveryCodeSchema, type ResearchRecoveryCode } from "../lib/research-recovery"
import { researchPhaseLabels } from "../lib/research-phase"
import type { ResearchItemPreview } from "../lib/research-item-preview"

type Quote = ResearchQuote
import { applyResearchDraft, createResearchDraft, researchDraftError, validateResearchRecoveryDraft, type ResearchDraft } from "../lib/research-draft"
import { ResearchDraftEditor } from "./research-draft-editor"
import { sameResearchDraft, type ResearchDraftCheckpoint } from "../lib/research-draft-checkpoint"
import { useResearchDraftCheckpoint } from "./use-research-draft-checkpoint"
import { useResearchDraftAutosave } from "./use-research-draft-autosave"
import { useResearchNavigationGuard } from "./use-research-navigation-guard"
import { IncomingResearchPreview } from "./research-presentation"
import { useResearchSourceEffects } from "./use-research-source-effects"
import { ResearchSourceEffects } from "./research-source-effects"
import { prepareReviewedResearchSources } from "../lib/research-source-application"
import { ResearchRunReceipt, type ResearchRunReceiptValue } from "./research-run-receipt"

export type ResearchComposer = {
  panel: ReactNode; prompt: string; onChange: (prompt: string) => void
  hasRun?: boolean
  navigationBlocked?: boolean
  followup?: { id: string; prepare: () => Promise<boolean> }
  pending: boolean; inputDisabled: boolean; submitDisabled: boolean; submit: () => Promise<void>
}
type Props = { backgroundReview?: boolean; shownSummary?: string | null; parentRunId?: string; restoreRunId?: string; autoStart?: boolean; onRunChange?: (id: string, status: string) => void; context?: ComposerContextReference[]; contextDetails?: readonly Pick<ComposerContextItem, "id" | "sourceKind">[]; children?: (composer: ResearchComposer) => ReactNode; target: ResearchTarget; userId: string; planContext?: ResearchPlanContext; stale?: boolean; initialPrompt?: string; onPromptChange?: (prompt: string) => void; onProposal?: (result: ResearchResult, draft?: ResearchDraft, placement?: ResearchPlacement) => Promise<boolean>; onClose: () => void }
type RunResponse = { run?: unknown; checkpoint?: ResearchDraftCheckpoint; error?: string; failure?: { code?: unknown } }
const scopeIdentity = (target: ResearchTarget) => target.mode === "new_objective" ? `${target.organizationId}:new_objective:${target.canvasId ?? "default"}` : `${target.organizationId}:${target.objectiveId}:${target.plan?.id ?? "new"}${target.proposalId ? `:proposal:${target.proposalId}` : ""}`
const identity = (target: ResearchTarget) => `${scopeIdentity(target)}:${target.revision}:${target.plan?.revision ?? ""}`
const initialResearchSkill = (target: ResearchTarget): ResearchRequest["skill"] => target.plan || target.mode === "new_objective" ? "planning" : "research"

export function WorkspaceResearch(props: Props) {
  // A target change owns a new session; late responses cannot reach its state or storage.
  return <WorkspaceProposalSession key={`${props.userId}:${identity(props.target)}`} {...props} />
}
function WorkspaceProposalSession({ backgroundReview = false, shownSummary, parentRunId, restoreRunId, autoStart, onRunChange, context, contextDetails, children, target, userId, planContext, stale: targetStale, initialPrompt = "", onPromptChange, onProposal, onClose }: Props) {
  const { send: sendChat, activity } = useResearchChatStream(userId)
  const [prompt, setPrompt] = useState(initialPrompt), [skill, setSkill] = useState<ResearchRequest["skill"]>(initialResearchSkill(target))
  const [quote, setQuote] = useState<Quote | null>(null), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const alive=useRef(true)
  const {publicResearch,publicAvailable,setPublicAvailable,updatePublicResearch}=useResearchPublicBrief(target,alive,setQuote,setError)
  const [runId, setRunId] = useState<string | null>(null), [result, setResult] = useState<ResearchResult | null>(null), [message, setMessage] = useState("")
  const [pendingQuestion, setPendingQuestion] = useState<ManagedQuestionProjection | null>(null)
  const [questionBusy, setQuestionBusy] = useState(false)
  const [applied, setApplied] = useState(false)
  const [receipt, setReceipt] = useState<ResearchRunReceiptValue | null>(null)
  const sourceEffects = useResearchSourceEffects(runId, target, result)
  const sidebarUsage = useAiUsageRequest(quoteForUsage(quote, runId, target.organizationId), receipt ? `${receipt.id}:${receipt.status}` : undefined)
  const [unsavedPreview, setUnsavedPreview] = useState<ResearchResult | null>(null)
  const [partialItems, setPartialItems] = useState<ResearchItemPreview[]>([])
  const clearPreviews = () => { setUnsavedPreview(null); setPartialItems([]) }
  const [checking, setChecking] = useState(false)
  const [draft, setDraft] = useState<{ runId: string; base: string; value: ReturnType<typeof createResearchDraft> } | null>(null)
  const [editing, setEditing] = useState(false), [attempted, setAttempted] = useState(false)
  const [leaving, setLeaving] = useState<"close" | "discard" | { href: string } | null>(null)
  const leaveTrigger = useRef<HTMLElement | null>(null), keepEditing = useRef<HTMLButtonElement>(null)
  const leaveIntent = useRef(leaving); leaveIntent.current = leaving
  useEffect(() => { if (leaving) keepEditing.current?.focus() }, [leaving])
  const recovery = useResearchDraftCheckpoint(researchArtifact(result), target, (value, frozen) => {
    if (!result || draft) return
    setDraft({ runId: result.runId, base: JSON.stringify(result), value }); setAttempted(frozen); setEditing(!frozen)
  })
  const dirty = Boolean(draft && !sameResearchDraft(draft.value, recovery.checkpoint.draft ?? createResearchDraft(JSON.parse(draft.base))))
  const navigate = useResearchNavigationGuard(dirty, (href, trigger) => {
    leaveTrigger.current = trigger; setLeaving({ href })
  })
  const [failure, setFailure] = useState<ResearchRecoveryCode | null>(null)
  const checkingRun = useRef<string | null>(null), readVersion = useRef(0)
  const working = useRef(false), activeRun = useRef<string | null>(null)
  const streamAbort = useRef<AbortController | null>(null)
  const key = target.mode === "new_objective" ? `workspace-research:${userId}:${scopeIdentity(target)}` : `workspace-research:${userId}:${target.organizationId}:${target.objectiveId}${target.plan ? `:plan:${target.plan.id}${target.proposalId ? `:proposal:${target.proposalId}` : ""}` : ""}`
  const { organizationId, objectiveId, revision } = target
  const planId = target.plan?.id, planRevision = target.plan?.revision, proposalId = target.proposalId
  const mode = target.mode, canvasId = target.mode === "new_objective" ? target.canvasId : null
  const retain = (id: string | null) => {
    if (!alive.current) return
    readVersion.current += 1; checkingRun.current = null; setChecking(false)
    activeRun.current = id; setRunId(id)
    try { if (id) sessionStorage.setItem(key, id); else sessionStorage.removeItem(key) } catch { /* Keep recovery in memory. */ }
  }
  const fail = (value: Pick<RunResponse, "error" | "failure">) => {
    setReceipt(null)
    clearPreviews()
    const parsed = researchRecoveryCodeSchema.safeParse(value.failure?.code)
    setFailure(parsed.success ? parsed.data : null)
    setResult(null); setMessage("")
    setError(parsed.success ? researchRecovery[parsed.data].message : value.error ?? researchRecovery.verification_unavailable.message)
  }
  const consume = (value: RunResponse, expectedRun: string) => {
    if (!alive.current || activeRun.current !== expectedRun) return
    clearPreviews()
    if (value.error) { fail(value); return }
    const snapshot = researchSnapshotSchema.safeParse(value.run)
    if (!snapshot.success || snapshot.data.id !== expectedRun) {
      setPendingQuestion(null); fail({ failure: { code: "invalid_result" } }); return
    }
    const run = snapshot.data
    setPendingQuestion(run.status === "running" || run.status === "reconciling" ? run.pendingQuestion ?? null : null)
    onRunChange?.(run.id, run.status)
    setReceipt({ id: run.id, status: run.status, credits: run.credits, processing: run.processing })
    setFailure(null)
    setApplied(Boolean(run.appliedObjectiveId))
    if (run.appliedObjectiveId) {
      setDraft(null); setEditing(false); setAttempted(false); setLeaving(null)
      setResult(null); setError(null); setMessage("Added to board."); retain(null)
      return
    }
    if (run.result) {
      const saved = run.result
      if (scopeIdentity(saved.target) !== scopeIdentity(target)) {
        setReceipt(null)
        setResult(null); setMessage("")
        setError("This research belongs to a different plan. Discard it and research the current plan.")
        return
      }
      if (draft && (draft.runId !== expectedRun || draft.base !== JSON.stringify(saved))) {
        fail({ error: "Saved research changed. Discard this preview and reopen it." }); return
      }
      recovery.restoreWithResult(saved, value.checkpoint)
      setResult(saved); setError(null); setMessage(isResearchReply(saved) ? "" : "Research ready. Review the proposed changes.")
    } else {
      setResult(null)
      if (["failed", "canceled"].includes(run.status)) {
        setMessage(run.status === "canceled" ? "Research stopped." : "Research did not produce a valid proposal."); retain(null)
      } else setMessage("Research is still running or recovering. Check status shortly.")
    }
  }
  const [approvedEmbeddingTariff, setApprovedEmbeddingTariff] = useState<string | null>(null)
  async function respondToQuestion(request: ManagedQuestionResponseRequest) {
    if (working.current || activeRun.current !== request.id || !pendingQuestion || pendingQuestion.id !== request.questionId || pendingQuestion.revision !== request.revision)
      throw new Error("Question changed. Check status.")
    working.current = true; setBusy(true)
    const version = ++readVersion.current
    const controller = new AbortController(); streamAbort.current = controller
    try {
      const reply = await sendChat(request, controller.signal, () => {})
      if (!alive.current || activeRun.current !== request.id || readVersion.current !== version) return
      if (reply) consume(reply, request.id)
      else setError("Connection interrupted. Check status to recover this run.")
    } finally {
      if (streamAbort.current === controller) {
        streamAbort.current = null; working.current = false
        if (alive.current) setBusy(false)
      }
    }
  }
  const embeddingApproved = !quote?.embedding || approvedEmbeddingTariff === quote.tariffVersion
  const start = async () => {
    if (!quote || researchSubmitDisabled({ quote, embeddingApproved, busy: working.current, checking: false, runId, result, stale: Boolean(targetStale), prompt, failure })) return
    const contextError = stagingContextError(quote, context, contextDetails)
    if (contextError) {
      setError(contextError)
      return
    }
    working.current = true; setBusy(true); setError(null); setFailure(null); setResult(null); setReceipt(null); clearPreviews(); setMessage("Researching workspace context and relevant sources…")
    const id = crypto.randomUUID(); retain(id)
    const generationVersion = readVersion.current
    const controller = new AbortController(); streamAbort.current = controller
    const payload: ResearchRequest = { id, target, prompt, skill, ...(parentRunId ? { parentRunId } : {}), ...(context?.length ? { context } : {}), maximumCredits: quote.maximumCredits, tariffVersion: quote.tariffVersion, ...(quote.billingMode === "staging_allowance" ? { billingMode: quote.billingMode } : {}), ...(quote.embedding ? {embeddingApproval:approvedEmbeddingTariff!} : {}), ...(publicResearch ? { publicResearch } : {}) }
    try {
      if (children) {
        const reply = await sendChat(payload, controller.signal, event => {
          if (!alive.current || activeRun.current !== id || readVersion.current !== generationVersion || controller.signal.aborted) return
          if (event.kind === "phase.changed") setMessage(researchPhaseLabels[event.payload.phase])
          if (document.visibilityState !== "visible") return
          if (event.kind === "preview.updated") { setPartialItems([]); setUnsavedPreview(event.payload.result) }
          if (event.kind === "preview.item") setPartialItems(items => [...items, event.payload.item])
          if (event.kind === "preview.cleared") setPartialItems([])
        })
        if (!alive.current || activeRun.current !== id || readVersion.current !== generationVersion) return
        if (reply) { consume(reply, id); if (reply.error && !reply.reserved) retain(null) }
        else { clearPreviews(); const snapshot = await getWorkspaceResearch(id, target); if (readVersion.current === generationVersion) consume(snapshot, id) }
        return
      }
      const response = await fetch("/api/workspace-ai/research", { method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json", Accept: "text/event-stream, application/json" }, body: JSON.stringify(payload) })
      if (!alive.current || activeRun.current !== id || readVersion.current !== generationVersion) { await response.body?.cancel(); return }
      if (response.headers.get("content-type")?.startsWith("text/event-stream")) {
        const { readResearchProgress } = await import("../lib/research-progress-client")
        if (!alive.current || activeRun.current !== id || readVersion.current !== generationVersion) { await response.body?.cancel(); return }
        const savedSnapshot = await readResearchProgress(response,{runId:id,target,userId},phase=>{
          if (alive.current && activeRun.current === id && readVersion.current === generationVersion && !controller.signal.aborted) setMessage(researchPhaseLabels[phase])
        },controller.signal, preview => {
          if (alive.current && activeRun.current === id && readVersion.current === generationVersion && !controller.signal.aborted && document.visibilityState === "visible") { setPartialItems([]); setUnsavedPreview(preview) }
        }, item => {
          if (alive.current && activeRun.current === id && readVersion.current === generationVersion && !controller.signal.aborted && document.visibilityState === "visible") setPartialItems(items => item ? [...items, item] : [])
        })
        if (!alive.current || activeRun.current !== id || readVersion.current !== generationVersion) return
        // A validated terminal snapshot is already an authorized saved read.
        // Older, interrupted or oversized streams fall back to one fresh read.
        if (savedSnapshot) { consume({ run: savedSnapshot.payload.run }, id); return }
        // Never repeat generation or treat readiness alone as acceptance.
        clearPreviews(); setMessage("Checking saved research…")
        const snapshot = await getWorkspaceResearch(id,target)
        if (readVersion.current === generationVersion) consume(snapshot,id)
        return
      }
      const value = await response.json()
      if (!alive.current || activeRun.current !== id || readVersion.current !== generationVersion) return
      consume(value, id)
      if (value.error && !value.reserved) retain(null)
    } catch { if (alive.current && activeRun.current === id && readVersion.current === generationVersion) setError("Connection interrupted. Check status to recover this run.") }
    finally {
      if (streamAbort.current === controller) {
        streamAbort.current = null; working.current = false
        if (alive.current) setBusy(false)
      }
    }
  }
  const recover = async (stop = false, expectedRun = runId, reconnect = false) => {
    if (!expectedRun || (working.current && !stop && !(reconnect && streamAbort.current)) || (!stop && checkingRun.current === expectedRun)) return
    const version = ++readVersion.current
    clearPreviews()
    if ((stop || reconnect) && streamAbort.current) {
      // End presentation only. The same run is read below; no replay, model
      // restart or stale generation finally may replace the recovered session.
      streamAbort.current.abort(); streamAbort.current = null
      working.current = false; setBusy(false)
    }
    checkingRun.current = expectedRun; setChecking(true)
    setResult(current => children && !stop ? current : null); setReceipt(current => children && !stop ? current : null); setError(null); setFailure(null); setMessage(stop ? "Stopping research…" : "Checking research sources…")
    try {
      const value = await (stop ? stopWorkspaceResearch(expectedRun, target) : getWorkspaceResearch(expectedRun, target, backgroundReview && !result))
      if (!alive.current || activeRun.current !== expectedRun || readVersion.current !== version) return
      if ("error" in value) fail(value)
      else if (stop) setMessage("Stop requested. Finishing usage accounting.")
      else consume(value, expectedRun)
    } catch {
      if (alive.current && activeRun.current === expectedRun && readVersion.current === version) {
        fail({ failure: { code: "verification_unavailable" } })
      }
    } finally {
      if (alive.current && activeRun.current === expectedRun && readVersion.current === version) {
        checkingRun.current = null; setChecking(false)
      }
    }
  }
  // Restore once per mounted scope through the existing authorized reader.
  const restoreSavedRun = useEffectEvent((id: string) => { void recover(false, id) })
  useEffect(() => {
    alive.current = true
    let current = true
    try {
      const stored = restoreRunId ?? (parentRunId || autoStart !== undefined ? null : sessionStorage.getItem(key))
      const parsed = researchSnapshotSchema.shape.id.safeParse(stored)
      if (parsed.success) { activeRun.current = parsed.data; setRunId(parsed.data); restoreSavedRun(parsed.data) }
      else if (stored) sessionStorage.removeItem(key)
    } catch { /* Browser storage is optional. */ }
    if (!restoreRunId) void quoteWorkspaceResearch(mode === "new_objective" ? {mode, organizationId, revision, canvasId} : {organizationId, objectiveId:objectiveId!, revision, ...(proposalId ? {proposalId} : {}), ...(planId !== undefined && planRevision !== undefined ? {plan:{id:planId,revision:planRevision}} : {})}).then(value => {
      if (!current) return
      if ("error" in value) setError(value.error ?? "Research unavailable.")
      else {setQuote(value);setPublicAvailable("publicResearchAvailable" in value && Boolean(value.publicResearchAvailable))}
    }).catch(() => { if (current) setError("Research pricing could not be loaded. Reopen research to retry.") })
    return () => { current = false; alive.current = false; activeRun.current = null; streamAbort.current?.abort() }
  }, [key, organizationId, objectiveId, revision, planId, planRevision, proposalId, mode, canvasId, setPublicAvailable, restoreRunId, parentRunId, autoStart])
  const autoStarted = useRef(false)
  const submitInitialTurn = useEffectEvent(() => { void start() })
  useEffect(() => {
    if (autoStart && quote && embeddingApproved && !restoreRunId && !autoStarted.current) {
      autoStarted.current = true; submitInitialTurn()
    }
  }, [autoStart, quote, restoreRunId, embeddingApproved])
  useResearchSessionRecovery({ backgroundReview, runId, result, pendingQuestion, targetStale, receipt, failure, recover, clearPreviews })
  const stale = Boolean(targetStale || (result && identity(result.target) !== identity(target)))
  const add = async (placement?: ResearchPlacement) => {
    if (!onProposal || !result || isResearchReply(result) || working.current || checkingRun.current || stale || !recovery.ready || recovery.busy || recovery.uncertain) return
    working.current = true; setBusy(true); setError(null)
    try {
      setAttempted(true)
      // Freeze the exact retry payload durably before any canonical save attempt.
      const prepared = await prepareReviewedResearchSources({ result, preserveDraft: Boolean(children) || target.mode === "new_objective", draft: draft?.value, saveDraft: recovery.save,
        applySources: async () => {
          const ready = await sourceEffects.apply()
          if (!ready && alive.current && activeRun.current === result.runId)
            setError("The plan couldn’t be added because a data view could not be confirmed. Retry adding this plan.")
          return ready
        }, isCurrent: () => alive.current && activeRun.current === result.runId })
      if (!prepared.ready) return
      if (!alive.current || activeRun.current !== result.runId) return
      const saved = await onProposal(result, prepared.draft, placement)
      sourceEffects.markPlan(saved)
      if (!alive.current) return
      if (saved) { retain(null); onClose() }
      else { setMessage(""); setError("Plan was not confirmed. Retry adding it to check the saved result.") }
    } catch (error) { if (alive.current) { setMessage(""); setError(error instanceof Error ? error.message : "Plan was not confirmed. Retry adding it.") } }
    finally { working.current = false; if (alive.current) setBusy(false) }
  }
  const discard = () => { setDraft(null); setEditing(false); setAttempted(false); setLeaving(null); setResult(null); setReceipt(null); clearPreviews(); retain(null); setMessage(""); setError(null); setFailure(null) }
  const leave = (action: "close" | "discard") => {
    if (dirty || (action === "discard" && recovery.checkpoint.draft)) { leaveTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setLeaving(action); return }
    if (action === "close") onClose()
    else void discardSaved()
  }
  const discardSaved = async () => {
    if (recovery.checkpoint.revision && !recovery.conflict && !await recovery.save(null)) return false
    discard(); return true
  }
  const draftError = result && draft ? researchDraftError(result, draft.value) : null
  const validDraft = !draftError
  let recoverableDraft = false
  if (result && draft) {
    try { validateResearchRecoveryDraft(result, draft.value); recoverableDraft = true } catch { /* Unsafe structures cannot be checkpointed. */ }
  }
  const autosaving = useResearchDraftAutosave(draft?.value ?? null,
    { dirty, recoverable: recoverableDraft, attempted, busy, stale, checking, leaving: Boolean(leaving) }, recovery)
  const preview = result && draft && validDraft ? applyResearchDraft(result, draft.value) : result
  const saveAndLeave = async () => {
    const action = leaving
    if (!action || action === "discard" || !draft || !result || !recoverableDraft || attempted || busy || recovery.busy || recovery.uncertain || !recovery.ready) return
    const saved = !dirty || await recovery.save(draft.value)
    // A late acknowledgement may save the checkpoint, but cannot close a newer
    // scope or override Keep editing / a different navigation destination.
    if (!saved || !alive.current || activeRun.current !== result.runId || leaveIntent.current !== action) return
    if (action === "close") onClose()
    else navigate(action.href)
  }
  const addDisabled = busy || checking || stale || !validDraft || !recovery.ready || recovery.busy || recovery.uncertain || !hasResearchPlanPayload(preview)
  const canCheck = !failure || researchRecovery[failure].action === "check_status"
  const panel = <form {...proposalPanelAppearance(Boolean(children), result, unsavedPreview)} aria-label={target.mode === "new_objective" ? "Plan a new objective" : target.plan ? "Revise plan with AI" : "Research objective"} inert={Boolean(children) ? checking : undefined} onSubmit={event => { event.preventDefault(); void start() }}>
    {!result && <>{!children && <Textarea aria-label="Research request" placeholder={target.mode === "new_objective" ? "What do you want to accomplish?" : target.plan ? "What should change in this plan?" : "What should we find or develop?"} value={prompt} onChange={event => { setPrompt(event.target.value); onPromptChange?.(event.target.value) }} maxLength={2000} required rows={3} disabled={busy || Boolean(runId)} className="rounded-xl px-3 py-2" />}
      {!children && target.mode !== "new_objective" && <ParticleSelect aria-label="Research approach" value={skill} onChange={event => setSkill(event.target.value as ResearchRequest["skill"])} disabled={busy || Boolean(runId)}><option value="research">Research</option><option value="partnerships">Find partners &amp; resources</option><option value="planning">Develop the plan</option></ParticleSelect>}
      {nativeContextNotice(quote)}
      <ResearchPublicOptions available={publicAvailable} disabled={busy || Boolean(runId)} quote={quote} embeddingApproved={embeddingApproved} onApproveEmbedding={()=>setApprovedEmbeddingTariff(quote?.tariffVersion ?? null)} publicResearch={publicResearch} hasRun={Boolean(runId)} onChange={(value,awaitingReview)=>void updatePublicResearch(value,awaitingReview)} /></>}
    {showVerifiedPreview(Boolean(preview), stale, checking, Boolean(children)) && <>
      {editing && draft ? <ResearchDraftEditor result={result!} draft={draft.value} disabled={busy || attempted || (recovery.busy && !autosaving) || recovery.uncertain || !recovery.ready} onChange={value => setDraft({ ...draft, value })} />
        : <><p className="text-sm font-medium">{preview!.title}</p><ResearchReview result={preview!} shownSummary={shownSummary} plan={planContext} compact={Boolean(children)} /></>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <ResearchDraftStatus dirty={dirty} autosaving={autosaving} saved={Boolean(recovery.checkpoint.draft)} attempted={attempted} busy={busy} />
        {draft && dirty && !attempted && <Button color="secondary" type="button" variant="ghost" size="md" disabled={!dirty || !recoverableDraft || busy || recovery.busy || recovery.uncertain || !recovery.ready} onClick={() => void recovery.save(draft.value)}>Save draft</Button>}
        {!validDraft && <p role="alert" className="text-xs text-destructive">{draftError}</p>}
        {!attempted && <Button color="secondary" type="button" variant="ghost" size="md" disabled={busy || !validDraft || recovery.busy || recovery.uncertain || !recovery.ready} onClick={() => {
          if (!draft && result) setDraft({ runId: result.runId, base: JSON.stringify(result), value: createResearchDraft(result) })
          setEditing(!editing)
        }}>{editing ? "Review changes" : "Edit preview"}</Button>}
      </div>
    </>}
    <ResearchSourceEffects key={`${runId}:${scopeIdentity(target)}`} available={showSourceEffects(sourceEffects.available, Boolean(children))} organizationId={target.organizationId} effects={sourceEffects.effects}
      error={sourceEffects.error} pending={sourceEffects.pending} plan={sourceEffects.plan} onCheck={() => { void sourceEffects.check() }} />
    {partialItems.length > 0 && !unsavedPreview && !result && !targetStale && !checking && <section aria-label="Plan taking shape" className="space-y-2">
      <p className="text-xs text-muted-foreground">Unconfirmed items. Connections pending.</p>
      <IncomingResearchPreview items={partialItems} />
    </section>}
    {unsavedPreview && !result && !targetStale && !checking && <section aria-label="Unsaved plan preview" className="space-y-2">
      <p className="text-xs text-muted-foreground">Unsaved preview. Waiting for confirmation.</p>
      <p className="text-sm font-medium">{unsavedPreview.title}</p>
      <ResearchReview result={unsavedPreview} plan={planContext} compact={Boolean(children)} />
    </section>}
    {stale && !applied && <p role="status" className="text-xs text-muted-foreground">This plan or objective changed. Discard this research and research the current plan.</p>}
    {showResearchMessage(message, Boolean(children)) && !preview && !stale && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
    {!children && <ResearchRunReceipt run={receipt} hidden={stale || checking} />}
    {visibleResearchNotice(recovery.error) && <div role="alert" className="text-xs text-destructive">{visibleResearchNotice(recovery.error)} {!recovery.conflict && <Button color="secondary" type="button" variant="ghost" size="md" disabled={busy || recovery.busy} onClick={recovery.retry}>Retry draft</Button>}</div>}
    {visibleResearchNotice(error) && <p role="alert" className="text-xs text-destructive">{visibleResearchNotice(error)}</p>}
    {leaving && <div role="group" aria-label="Unsaved preview edits" className="space-y-2 rounded-xl border border-border p-3">
      <p className="text-sm">{leaving === "discard" ? "Discard this draft? Saved AI research stays available." : dirty ? "Save your edits before leaving?" : "Edits saved. Ready to leave."}</p>
      <div className="flex flex-wrap gap-2">
        {leaving !== "discard" && draft && <Button color="secondary" type="button" size="md" disabled={!recoverableDraft || attempted || busy || recovery.busy || recovery.uncertain || !recovery.ready} onClick={() => void saveAndLeave()}>{dirty ? leaving === "close" ? "Save and close" : "Save and leave" : leaving === "close" ? "Close saved draft" : "Leave with saved draft"}</Button>}
        <Button color="secondary" type="button" size="md" variant="outline" ref={keepEditing} onClick={() => { setLeaving(null); leaveTrigger.current?.focus() }}>Keep editing</Button>
        <Button color="secondary" type="button" size="md" variant="ghost" disabled={(busy && attempted) || recovery.busy} onClick={async () => {
          const action = leaving
          if (typeof action === "object" && action) { navigate(action.href); return }
          if (action === "close") { onClose(); return }
          await discardSaved()
        }}>Discard edits</Button>
      </div>
    </div>}
    <div className="flex flex-wrap items-center justify-end gap-2 empty:hidden">
      {showRunActions(runId, message) && !result && canCheck && <><Button color="secondary" type="button" variant="ghost" size="md" disabled={checking} onClick={() => void recover(true)}>Stop</Button><Button color="secondary" type="button" variant="outline" size="md" disabled={busy || checking || stale} onClick={() => void recover()}>Check status</Button></>}
      {!children && showRunActions(runId, message) && <Button color="secondary" type="button" variant="ghost" size="md" disabled={busy || recovery.busy || recovery.uncertain} onClick={() => leave("discard")}>Discard</Button>}
      {result && onProposal && <ResearchBoardAddButton disabled={addDisabled} newObjective={target.mode === "new_objective"} onAdd={add} />}
      {!children && !runId && !result && <Button color="primary" type="submit" size="md" disabled={busy || !quote || !embeddingApproved || !prompt.trim() || Boolean(failure && researchRecovery[failure].action === "reopen")}>{target.mode === "new_objective" ? "Generate plan" : "Research"}</Button>}
    </div>
  </form>
  const quietReview = hideEmptyReview(backgroundReview && !error, result, Boolean(children), Boolean(sidebarUsage), target.mode, [publicAvailable, quote?.embedding, runId, result, error, message, receipt, leaving, checking])
  const followup = researchFollowupReady({ target, applied, receipt, busy, checking, stale, error, attempted, result, recovery, validDraft })
    ? { id: receipt!.id, prepare: async () => {
      if (working.current || checkingRun.current) return false
      if (dirty && draft && !await recovery.save(draft.value)) return false
      return alive.current && (!result || activeRun.current === result.runId)
    } } : undefined
  const questionPanel = renderQuestionPanel({ question: pendingQuestion, runId, target, userId, onResponse: respondToQuestion,
    onRefreshRun: async () => { await recover(false, runId, true) }, onBusyChange: setQuestionBusy })
  return renderResearchSession({ children, activity, navigationBlocked: [busy, dirty, recovery.uncertain, questionBusy].some(Boolean), followup, panel: questionPanel ?? (hideResearchPanel(quietReview, Boolean(children), checking, Boolean(result)) ? null : replyOrProposal(result, error, panel)), prompt, setPrompt, onPromptChange, busy: questionInputBusy(busy, pendingQuestion), checking, runId, result, stale, quote, embeddingApproved, failure, start })
}

function proposalPanelAppearance(embedded: boolean, result: ResearchResult | null, unsavedPreview: ResearchResult | null) {
  const widget = embedded && hasResearchPlanPayload(result ?? unsavedPreview)
  const layout = widget ? chatPlanWidgetClass : "min-w-0 space-y-3 p-1"
  return {
    style: widget ? chatPlanWidgetStyle : undefined,
    className: `particle-ui text-left [&_button]:touch-manipulation [@media(pointer:coarse)]:[&_button]:min-h-11 ${layout}`,
  }
}

function hideEmptyReview(background: boolean, result: ResearchResult | null, embedded: boolean, sidebar: boolean, mode: ResearchTarget["mode"], content: unknown[]) {
  return (background && !result) || (embedded && sidebar && mode === "new_objective" && !content.some(Boolean))
}

function useResearchSessionRecovery({ backgroundReview, runId, result, pendingQuestion, targetStale, receipt, failure, recover, clearPreviews }: {
  backgroundReview: boolean; runId: string | null; result: ResearchResult | null; pendingQuestion: ManagedQuestionProjection | null
  targetStale?: boolean; receipt: ResearchRunReceiptValue | null; failure: ResearchRecoveryCode | null
  recover: (stop: boolean, id: string | null, reconnect?: boolean) => Promise<void>; clearPreviews: () => void
}) {
  const pendingReview = backgroundReview && Boolean(runId) && !result && !pendingQuestion && !targetStale &&
    (!receipt || ["reserved", "running", "reconciling"].includes(receipt.status)) &&
    (!failure || researchRecovery[failure].action === "check_status")
  useChatRecovery(pendingReview, () => recover(false, runId))
  const recheckVisibleResult = useEffectEvent((reconnect: boolean) => {
    clearPreviews()
    if (pendingQuestion) return
    const resumable = reconnect && runId && (!failure || researchRecovery[failure].action === "check_status")
    if (document.visibilityState === "visible" && (result || resumable) && !targetStale) void recover(false, runId, reconnect)
  })
  useEffect(() => {
    const recheck = (event: Event) => {
      recheckVisibleResult(event.type === "online" || event.type === "visibilitychange")
    }
    window.addEventListener("focus", recheck)
    window.addEventListener("online", recheck)
    document.addEventListener("visibilitychange", recheck)
    return () => {
      window.removeEventListener("focus", recheck)
      window.removeEventListener("online", recheck)
      document.removeEventListener("visibilitychange", recheck)
    }
  }, [])
}

function renderQuestionPanel(props: {
  question: ManagedQuestionProjection | null; runId: string | null; target: ResearchTarget; userId: string
  onResponse: (request: ManagedQuestionResponseRequest) => Promise<void>; onRefreshRun: () => Promise<void>; onBusyChange: (busy: boolean) => void
}) {
  if (!props.question || !props.runId || props.target.mode !== "new_objective") return null
  return <ManagedChatQuestionnaire {...props} question={props.question} runId={props.runId} target={props.target} />
}

function questionInputBusy(busy: boolean, question: ManagedQuestionProjection | null) { return busy || Boolean(question) }

function stagingContextError(quote: Quote, context: ComposerContextReference[] | undefined, details: Props["contextDetails"]) {
  if (quote.billingMode !== "staging_allowance" || !context?.length) return null
  if (!quote.nativeContext) return "Staging chat supports messages without attachments. Remove the attached context and try again."
  return context.length > quote.nativeContext.maximumSources || context.some(reference => !isNativeDocumentContextItem(details?.find(item => item.id === reference.id) ?? reference))
    ? "Select at most one Coach House native document. Uploaded files, Google Drive and other context are not supported." : null
}

function nativeContextNotice(quote: Quote | null) {
  if (quote?.billingMode !== "staging_allowance" || !quote.nativeContext) return null
  return <p className="text-xs text-muted-foreground">Native document context: at most {quote.nativeContext.maximumSources} Coach House document, up to {quote.nativeContext.maximumCharacters.toLocaleString()} characters of native text. Linked files and Google Drive are not supported. Removing a selection keeps earlier chat context; access is checked before use.</p>
}

function quoteForUsage(quote: Quote | null, runId: string | null, organizationId: string) {
  return quote && (!runId || quote.billingMode === "staging_allowance")
    ? { ...quote, organizationId } : null
}

type ComposerState = { embeddingApproved?: boolean; prompt: string; busy: boolean; checking: boolean; runId: string | null; result: ResearchResult | null; stale: boolean; quote: Quote | null; failure: ResearchRecoveryCode | null }
function researchSubmitDisabled(state: ComposerState) {
  return Boolean(state.quote?.embedding && !state.embeddingApproved) || state.busy || state.checking || Boolean(state.runId) || Boolean(state.result) || state.stale || !state.quote || !state.prompt.trim() || state.prompt.length > 2000 || Boolean(state.failure && researchRecovery[state.failure].action === "reopen")
}
function renderResearchSession({ children, activity, navigationBlocked, followup, panel, setPrompt, onPromptChange, start, ...state }: ComposerState & {
  children: Props["children"]; activity: readonly ChatActivityStep[]; navigationBlocked?: boolean; followup?: ResearchComposer["followup"]; panel: ReactNode; setPrompt: (value: string) => void; onPromptChange: Props["onPromptChange"]; start: () => Promise<void>
}) {
  if (!children) return panel
  const chatPanel = panel && <div className="space-y-2">
    {state.runId && activity.length > 0 && <ResearchChatActivity key={state.runId} steps={activity} />}
    {panel}
  </div>
  return children({ panel: chatPanel, navigationBlocked, followup, hasRun: Boolean(state.runId || state.result || followup), prompt: state.prompt, onChange: value => { setPrompt(value); onPromptChange?.(value) },
    pending: state.busy || state.checking,
    inputDisabled: state.busy,
    submitDisabled: researchSubmitDisabled(state), submit: start,
  })
}

function ResearchDraftStatus({ dirty, autosaving, saved, attempted, busy }: {
  dirty: boolean; autosaving: boolean; saved: boolean; attempted: boolean; busy: boolean
}) {
  const status = attempted ? (busy ? "Saving plan…" : "Retry will use these edits.")
    : dirty ? (autosaving ? "Saving private draft…" : "Unsaved edits.")
      : saved ? "Draft saved · not added to plan" : null
  return status && <p role="status" className="text-xs text-muted-foreground">{status}</p>
}

function researchFollowupReady(state: {
  target: ResearchTarget; applied: boolean; receipt: ResearchRunReceiptValue | null; busy: boolean; checking: boolean;
  stale: boolean; error: string | null; attempted: boolean; result: ResearchResult | null;
  recovery: ReturnType<typeof useResearchDraftCheckpoint>; validDraft: boolean
}) {
  const { applied, receipt, busy, stale, error, attempted, result, recovery, validDraft } = state
  if (applied && receipt && !busy && !error) return true
  if (!receipt || [busy, stale, error, attempted].some(Boolean)) return false
  if (["failed", "canceled"].includes(receipt.status)) return true
  if (isResearchReply(result)) return receipt.status === "succeeded"
  return Boolean(result && recovery.ready && !recovery.busy && !recovery.uncertain && !recovery.conflict && validDraft)
}

function showRunActions(runId: string | null, message: string) { return Boolean(runId && !message.startsWith("Added to board")) }

function showSourceEffects(available: boolean, embedded: boolean) {
  return available && !embedded
}

function showResearchMessage(message: string, chat: boolean) { return Boolean(message && !(chat && message === "Added to board.")) }

function hideResearchPanel(quiet: boolean, embedded: boolean, checking: boolean, hasResult: boolean) { return quiet || (embedded && checking && !hasResult) }

function showVerifiedPreview(hasPreview: boolean, stale: boolean, checking: boolean, embedded: boolean) { return hasPreview && !stale && (!checking || embedded) }

function replyOrProposal(result: ResearchResult | null, error: string | null, proposal: ReactNode) {
  if (!result || !isResearchReply(result)) return proposal
  return <div className="space-y-2">
    <ResearchChatReply key={result.runId} text={result.summary} sources={result.sources} />
    {visibleResearchNotice(error) && <p role="alert" className="text-xs text-destructive">{visibleResearchNotice(error)}</p>}
  </div>
}

function researchArtifact(result: ResearchResult | null) { return isResearchReply(result) ? null : result }

function hasResearchPlanPayload(result: ResearchResult | null) {
  return Boolean(result && (result.items.length || result.removeReferences?.length || result.target.plan))
}
