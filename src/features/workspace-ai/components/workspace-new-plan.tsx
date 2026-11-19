"use client"

import { prepareWorkspaceConversationTurn } from "../conversation-actions"
import { toast } from "sonner"
import type { ResearchPlacement } from "../lib/research-placement"
import { useComposerContext } from "./use-composer-context"
import type { ComposerContextControl, ComposerContextSelection } from "@/lib/workspace/composer-context"
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react"
import { claimConversationComposerActor, clearConversationComposerActor, clearConversationComposerDraft, clearConversationComposerScope, COMPOSER_SIGNED_OUT_EVENT, composerDraftStorage, readConversationComposerDraft, writeConversationComposerDraft } from "../lib/conversation-composer-draft"
import type { ResearchTarget, ResearchResult } from "../research-types"
import type { ResearchDraft } from "../lib/research-draft"
import { WorkspaceResearch, type ResearchComposer } from "./workspace-research"
import { useResearchConversation } from "./use-research-conversation"
import { WorkspaceChatSidebar } from "./chat-sidebar"
import { ResearchConversationView } from "./research-conversation-view"

type Planner = {
  context: ComposerContextControl
  active: boolean
  input: string
  onInputChange: (value: string) => void
  focusVersion: number
  request?: ResearchComposer
  submit: (prompt: string, onReturn: (draft: string, saved: boolean) => void) => void
}
type Props = {
  organizationId: string; userId: string; canvasId: string | null; revision: number
  reviewDocumentProcessing?: boolean
  initialThread?: string | null
  enabled?: boolean; children: (planner: Planner | undefined) => ReactNode
  onOpenPlan?: (id: string) => void
  disabled: boolean; onProposal: (result: ResearchResult, draft?: ResearchDraft, placement?: ResearchPlacement) => Promise<boolean>
}

/** Planning uses the dock's input; only the review sits above it. */
export function WorkspaceNewPlan(props: Props) {
  return <NewPlanSession key={`${props.userId}:${props.organizationId}:${props.canvasId ?? "default"}`} {...props} />
}
function NewPlanSession({ organizationId, userId, canvasId, revision, disabled, onProposal, onOpenPlan, children, initialThread, reviewDocumentProcessing, enabled = true }: Props) {
  const [target, setTarget] = useState<ResearchTarget | null>(() => reviewDocumentProcessing && !initialThread ? { mode: "new_objective", organizationId, canvasId, revision } : null)
  const [boardRevision, setBoardRevision] = useState(revision)
  const [input, updateInput] = useState("")
  const [followup, setFollowup] = useState("")
  // This component remounts at actor/organization/canvas boundaries. Drafts stay
  // in that private session; browser storage is not a source-access boundary.
  const drafts = useRef(new Map<string, { text: string; context: ComposerContextSelection[] }>())
  const showingFollowup = useRef(false)
  const composerScope = { userId, organizationId, canvasId }
  const inputRevision = useRef(0), signedOut = useRef(false)
  const pendingRestore = useRef<{ id: string; revision: number } | null>(null)
  const submittedDraft = useRef<{ rootId: string; editId: string } | null>(null)
  const contextVersion = useRef(0)
  const context = useComposerContext({ mode: "new_objective", organizationId, canvasId, revision }, sanitize => {
    contextVersion.current += 1
    updateInput(sanitize); setFollowup(sanitize)
    for (const [id, draft] of drafts.current) {
      const text = sanitize(draft.text)
      drafts.current.set(id, { text, context: draft.context.filter(item => text.includes(item.token)) })
    }
  })
  const setInput = (prompt: string) => { updateInput(prompt); context.retain(prompt) }
  const [focusVersion, setFocusVersion] = useState(reviewDocumentProcessing && !initialThread ? 1 : 0)
  const saved = useRef(false), opened = useRef(false), sessionVersion = useRef(0)
  const [turn, setTurn] = useState<{ key: number; parentRunId?: string; restoreRunId?: string; autoStart?: boolean }>({ key: 0 })
  const [preparing, setPreparing] = useState(false)
  const advancing = useRef(false), activeTurn = useRef<string | null>(null)
  const rememberDraft = () => {
    if (activeTurn.current) drafts.current.set(activeTurn.current, { text: showingFollowup.current ? followup : input, context: context.control.selected })
  }
  const conversation = useResearchConversation({ mode: "new_objective", organizationId, canvasId, revision }, enabled, (id, automatic, restoredTarget) => {
    if (signedOut.current || advancing.current || (automatic && (opened.current || input))) return
    if (!automatic && opened.current && activeTurn.current === id) { setFocusVersion(version => version + 1); return }
    rememberDraft()
    const draft = drafts.current.get(id)
    pendingRestore.current = draft ? null : { id, revision: inputRevision.current }
    submittedDraft.current = null
    activeTurn.current = id
    opened.current = true; saved.current = false; sessionVersion.current += 1
    // Recovery can move between initial and follow-up inputs. Keep the same
    // unsent text/context visible throughout that transition.
    const text = context.control.access?.sanitize(draft?.text ?? "") ?? ""
    updateInput(text); setFollowup(text)
    context.control.reconcile(draft?.context ?? [])
    if (!automatic || initialThread) setFocusVersion(version => version + 1)
    setBoardRevision(revision)
    const restoreTurn = () => {
      setTarget(restoredTarget ?? { mode: "new_objective", organizationId, canvasId, revision })
      setTurn(previous => ({ key: previous.key + 1, restoreRunId: id }))
    }
    if (automatic && reviewDocumentProcessing && initialThread) {
      const version = sessionVersion.current
      void prepareWorkspaceConversationTurn({ mode: "new_objective", organizationId, canvasId, revision }, id).then(next => {
        if (signedOut.current || version !== sessionVersion.current || activeTurn.current !== id) return
        if ("error" in next) { restoreTurn(); toast.error(next.error); return }
        setTarget(next.target)
        setTurn(previous => ({ key: previous.key + 1, parentRunId: id }))
      }).catch(() => {
        if (!signedOut.current && version === sessionVersion.current) restoreTurn()
      })
    } else restoreTurn()
  }, initialThread, () => initialThread === null ? "" : undefined)
  const clearSignedOutDrafts = useEffectEvent(() => {
    signedOut.current = true; pendingRestore.current = null; submittedDraft.current = null
    clearConversationComposerActor(composerDraftStorage(), userId); drafts.current.clear()
    activeTurn.current = null; opened.current = false; sessionVersion.current += 1
    setTarget(null); conversation.clear()
    updateInput(""); setFollowup(""); context.clear()
  })
  useEffect(() => {
    claimConversationComposerActor(composerDraftStorage(), userId)
    const clear = () => clearSignedOutDrafts()
    window.addEventListener(COMPOSER_SIGNED_OUT_EVENT, clear)
    return () => window.removeEventListener(COMPOSER_SIGNED_OUT_EVENT, clear)
  }, [userId])
  const rootForTurn = (id: string | null) => conversation.entries.find(entry => entry.id === id)?.rootId ?? conversation.turns.find(entry => entry.id === id)?.rootId
  const persistInput = (text: string) => {
    inputRevision.current += 1
    if (signedOut.current) return
    const id = activeTurn.current, rootId = rootForTurn(id)
    if (id && rootId) writeConversationComposerDraft(composerDraftStorage(), composerScope, rootId, id, text)
  }
  const restoreStoredDraft = useEffectEvent(() => {
    if (!enabled || signedOut.current || conversation.error) {
      clearConversationComposerScope(composerDraftStorage(), composerScope); pendingRestore.current = null
      return
    }
    if (conversation.loading) return
    for (const entry of conversation.turns) if (entry.unavailable) {
      clearConversationComposerDraft(composerDraftStorage(), composerScope, entry.rootId); drafts.current.delete(entry.id)
    }
    const pending = pendingRestore.current, latest = conversation.turns.at(-1)
    if (!pending || !latest || latest.id !== pending.id || latest.id !== activeTurn.current || latest.rootId !== conversation.rootId) return
    pendingRestore.current = null
    if (latest.unavailable || pending.revision !== inputRevision.current) return
    const savedDraft = readConversationComposerDraft(composerDraftStorage(), composerScope, latest.rootId)
    if (!savedDraft) return
    if (savedDraft.turnId !== latest.id) { clearConversationComposerDraft(composerDraftStorage(), composerScope, latest.rootId); return }
    updateInput(savedDraft.text); setFollowup(savedDraft.text); context.clear()
    drafts.current.set(latest.id, { text: savedDraft.text, context: [] })
  })
  useEffect(() => { restoreStoredDraft() }, [conversation.turns, conversation.loading, conversation.error, conversation.rootId, enabled])
  const chatNavigation = { ...conversation, update: async (change: Parameters<typeof conversation.update>[0]) => {
    const error = await conversation.update(change)
    if (!error && change.action === "delete") {
      clearConversationComposerDraft(composerDraftStorage(), composerScope, change.rootId)
      for (const entry of conversation.entries) if (entry.rootId === change.rootId) drafts.current.delete(entry.id)
    }
    return error
  } }
  const close = () => {
    setTarget(null); opened.current = false; sessionVersion.current += 1
    if (saved.current) setInput("")
    setFocusVersion(version => version + 1)
  }
  const open = (prompt: string) => {
    if (!enabled || disabled || opened.current || context.control.access?.checking) return
    activeTurn.current = null
    conversation.clear()
    opened.current = true; saved.current = false; sessionVersion.current += 1
    setInput(prompt); setFocusVersion(version => version + 1)
    setBoardRevision(revision)
    setTarget({ mode: "new_objective", organizationId, canvasId, revision })
    setTurn(previous => ({ key: previous.key + 1 }))
  }
  const newChat = () => {
    rememberDraft()
    pendingRestore.current = null; submittedDraft.current = null
    activeTurn.current = null
    conversation.clear(); setInput(""); setFollowup("")
    opened.current = true; saved.current = false; sessionVersion.current += 1
    setBoardRevision(revision)
    setTarget({ mode: "new_objective", organizationId, canvasId, revision })
    setTurn(previous => ({ key: previous.key + 1, autoStart: false }))
    setFocusVersion(version => version + 1)
  }
  const changeInput = (text: string) => { persistInput(text); setInput(text) }
  const planner: Planner = { context: context.control, active: Boolean(target), input, onInputChange: changeInput, focusVersion, submit: open }
  if (!enabled || !target || signedOut.current) return <>{enabled && !signedOut.current && <WorkspaceChatSidebar conversation={chatNavigation} disabled={disabled} onNew={newChat} />}{children(enabled && !signedOut.current ? planner : undefined)}</>
  return <WorkspaceResearch key={turn.key} parentRunId={turn.parentRunId} restoreRunId={turn.restoreRunId} autoStart={turn.autoStart} target={target} userId={userId} stale={disabled || revision !== boardRevision}
    onRunChange={(id, status) => {
      if (!turn.restoreRunId && status === "succeeded" && submittedDraft.current) {
        clearConversationComposerDraft(composerDraftStorage(), composerScope, submittedDraft.current.rootId, submittedDraft.current.editId)
        submittedDraft.current = null
      }
      activeTurn.current = id; void conversation.record(id, status)
    }}
    context={context.control.selected.map(({id,revision}) => ({id,revision}))}
    contextDetails={context.control.selected.map(({id,detail}) => ({id,detail}))}
    initialPrompt={input} onPromptChange={changeInput}
    onProposal={async (result, edits, placement) => {
      const version = sessionVersion.current
      const applied = await onProposal(result, edits, placement)
      if (version === sessionVersion.current) saved.current = applied
      return applied
    }} onClose={close}>
    {request => {
      showingFollowup.current = Boolean(request.hasRun)
      const ready = Boolean(request.followup)
      const blocked = request.pending || disabled || preparing || Boolean(context.control.access?.checking)
      return <><WorkspaceChatSidebar conversation={chatNavigation} disabled={disabled || preparing || Boolean(request.navigationBlocked)} onNew={newChat} onDeleted={() => { if (activeTurn.current) drafts.current.delete(activeTurn.current); activeTurn.current = null; pendingRestore.current = null; setInput(""); setFollowup(""); close() }} />{children({ ...planner, request: {
        ...request,
        panel: <ResearchConversationView onOpenPlan={onOpenPlan} conversation={conversation} currentId={request.followup?.id} currentPrompt={turn.restoreRunId ? "" : input} pending={request.pending} panel={request.panel} />,
        ...(request.hasRun ? { prompt: followup, inputDisabled: request.inputDisabled || disabled || preparing, submitDisabled: !ready || blocked || !followup.trim() || followup.length > 2000,
          onChange: (value: string) => { persistInput(value); setFollowup(value); context.retain(value) },
          submit: async () => {
            if (advancing.current || !request.followup || !followup.trim() || blocked) return
            advancing.current = true; setPreparing(true)
            const version = sessionVersion.current
            const accessVersion = contextVersion.current
            try {
              if (!await request.followup.prepare()) return
              if (version !== sessionVersion.current || accessVersion !== contextVersion.current) return
              const next = await prepareWorkspaceConversationTurn({ mode: "new_objective", organizationId, canvasId, revision }, request.followup.id)
              if (version !== sessionVersion.current || accessVersion !== contextVersion.current) return
              if ("error" in next) { toast.error(next.error); return }
              const rootId = rootForTurn(request.followup.id)
              const checkpoint = rootId ? writeConversationComposerDraft(composerDraftStorage(), composerScope, rootId, request.followup.id, followup) : null
              submittedDraft.current = checkpoint ? { rootId: checkpoint.rootId, editId: checkpoint.editId } : null
              drafts.current.delete(request.followup.id)
              setBoardRevision(revision); setTarget(next.target)
              setInput(followup); setFollowup("")
              setTurn(previous => ({ key: previous.key + 1, parentRunId: request.followup!.id, autoStart: true }))
              setFocusVersion(version => version + 1)
            } finally { advancing.current = false; setPreparing(false) }
          },
        } : {}),
      } })}</>
    }}
  </WorkspaceResearch>
}
