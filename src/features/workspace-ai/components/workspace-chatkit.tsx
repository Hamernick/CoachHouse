"use client"

import Maximize2Icon from "lucide-react/dist/esm/icons/maximize-2"
import MinusIcon from "lucide-react/dist/esm/icons/minus"
import { Button } from "@/components/ui/button"
import { useComposerContextCache } from "./use-composer-context-cache"
import { toast } from "sonner"
import Script from "next/script"
import { usePlanningComposer } from "@/components/workspace/planning-composer-context"
import { useSearchParams } from "next/navigation"
import { useTheme } from "next-themes"
import { ChatKit, useChatKit, type CommandsOption } from "@openai/chatkit-react"
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react"
import { COMPOSER_SIGNED_OUT_EVENT, readConversationSelection, writeConversationSelection } from "../lib/conversation-composer-draft"
import { quoteWorkspaceResearch, stopWorkspaceResearch } from "../research-actions"
import type { NewObjectiveTarget } from "../research-types"
import { observeChatKitStream, type ChatKitTurnTransport } from "../lib/chatkit-turn-transport"
import { ChatKitDocumentConsent, type DocumentProcessingApproval } from "./chatkit-document-consent"
import { WorkspaceAiComposer, type ComposerAssistance } from "./workspace-ai-composer"
import { WorkspaceChatKitReview } from "./workspace-chatkit-review"
import { WorkspaceChatSidebar } from "./chat-sidebar"
import { useResearchConversation } from "./use-research-conversation"

import { ManagedChatSession } from "./managed-chat-session"

type Quote = { maximumCredits: number; tariffVersion: string; billingMode?: "staging_allowance"; nativeContext?: boolean }
const endpoint = "/api/workspace-ai/chatkit"

function NativeWorkspaceChat({ userId, organizationId, canvasId, revision, disabled, commands, onOpenPlan, openDocument, onProposal }: Omit<NewObjectiveTarget, "mode"> & { disabled: boolean; userId: string; commands?: CommandsOption; onProposal?: ComponentProps<typeof WorkspaceChatKitReview>["onProposal"]; openDocument?: () => void; onOpenPlan?: (id: string) => void }) {
  const target = useMemo(() => ({ mode: "new_objective" as const, organizationId, canvasId, revision }), [organizationId, canvasId, revision])
  const scope = useMemo(() => ({ userId, organizationId, canvasId }), [userId, organizationId, canvasId])
  const { search } = useComposerContextCache(target)
  const panelId = useId()
  const lookup = useRef(0)
  useLayoutEffect(() => () => {
    lookup.current += 1
    toast.dismiss(panelId)
  }, [panelId, search])
  const [minimized, setMinimized] = useState(false)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [reviewBusy, setReviewBusy] = useState(false)
  const [failure, setFailure] = useState("")
  const [active, setActive] = useState<string | null>(null)
  const [signedOut, setSignedOut] = useState(false)
  const [approval, setApproval] = useState<DocumentProcessingApproval | null>(null)
  const [requiresAgreement, setRequiresAgreement] = useState(false)
  const alive = useRef(false)
  const [handoffThread, setHandoffThread] = useState<string | null>(null)
  const params = useSearchParams()
  const lastRun = useRef<({ id: string; text: string; proof?: string } & ChatKitTurnTransport) | null>(null)
  useLayoutEffect(() => {
    const leaving = () => { lastRun.current = null; alive.current = false }
    const restored = () => { alive.current = true }
    alive.current = true
    window.addEventListener("pagehide", leaving)
    window.addEventListener("pageshow", restored)
    return () => {
      leaving()
      window.removeEventListener("pagehide", leaving)
      window.removeEventListener("pageshow", restored)
    }
  }, [])
  const { resolvedTheme } = useTheme()
  const domainKey = process.env.NEXT_PUBLIC_CHATKIT_DOMAIN_KEY || (process.env.NODE_ENV === "development" ? "local-dev" : "")
  useEffect(() => {
    const clear = () => { lastRun.current = null; setSignedOut(true) }
    window.addEventListener(COMPOSER_SIGNED_OUT_EVENT, clear)
    return () => window.removeEventListener(COMPOSER_SIGNED_OUT_EVENT, clear)
  }, [])
  useEffect(() => {
    let current = true
    setQuote(null)
    setApproval(null)
    setRequiresAgreement(false)
    setFailure("")
    quoteWorkspaceResearch(target).then(result => {
      if (!current || "error" in result || !("maximumCredits" in result)) return
      if ("embedding" in result && result.embedding) setRequiresAgreement(true)
      setQuote({ maximumCredits: result.maximumCredits, tariffVersion: result.tariffVersion,
        ...("billingMode" in result ? { billingMode: result.billingMode, nativeContext: Boolean(result.nativeContext) } : {}) })
    }).catch(() => { if (current) setFailure("Chat could not be loaded.") })
    return () => { current = false }
  }, [target])

  const [selected, setSelected] = useState<string | null>(null)
  const conversation = useResearchConversation(target, !signedOut, (_id, _automatic, _target, threadId) => {
    if (threadId && !lastRun.current) {
      setApproval(null)
      writeConversationSelection(scope, threadId)
      setHandoffThread(threadId)
      setSelected(threadId)
    }
  }, undefined, () => readConversationSelection(scope))
  const latest = conversation.turns.at(-1)
  const current = latest && latest.rootId === handoffThread && !latest.unavailable ? latest : null
  const awaitingResponse = current?.status === "running" || current?.status === "reconciling"
  const reviewing = current && !current.applied && (awaitingResponse ||
    (current.status === "succeeded" && current.responseKind === "proposal"))
  const savedPlan = current?.savedPlan
  const needsWorkspaceComposer = current?.status === "succeeded" && (savedPlan ? !onOpenPlan : !onProposal && current.responseKind === "proposal")
  const reviewAgreement = requiresAgreement && !awaitingResponse
  const parent = current?.id ?? null
  const approved = approval !== null && approval.parent === parent && approval.tariffVersion === quote?.tariffVersion && approval.maximumCredits === quote?.maximumCredits
  const transport = useCallback<typeof fetch>(async (url, init) => {
    const request = new Request(url instanceof Request ? url : new URL(String(url), location.href), init)
    if (request.url !== new URL(endpoint, location.href).href) throw new Error("Unexpected chat endpoint.")
    const headers = new Headers(request.headers)
    headers.set("x-chat-scope", JSON.stringify(target))
    const message = await request.clone().json()
    if (["threads.create", "threads.add_user_message"].includes(message.type)) {
      if (disabled || signedOut) throw new Error("This workspace is unavailable for editing.")
      setMinimized(false)
      if (conversation.error) throw new Error(conversation.error)
      if (awaitingResponse) throw new Error("Finish the current turn before sending another message.")
      if (reviewBusy) throw new Error("Finish saving your changes before sending a message.")
      if (!quote) throw new Error("New messages are unavailable.")
      if (requiresAgreement && (!approved || conversation.loading || (message.params.thread_id ?? null) !== handoffThread)) throw new Error("Review and approve document processing before sending.")
      const tags = message.params.input.content.filter((part: { type: string }) => part.type === "input_tag")
      const sourceIds = new Set(tags.map((tag: { id: string }) => tag.id))
      if (sourceIds.size > 10) throw new Error("Choose up to 10 context items.")
      if (tags.length && quote.billingMode) {
        if (!quote.nativeContext) throw new Error("This chat cannot use selected sources.")
        if (sourceIds.size !== 1 || !tags[0].id.startsWith("document:")) throw new Error("Choose one workspace document for this chat.")
      }
      const id = crypto.randomUUID()
      const turn = { id, text: "", interrupted: false, ended: false }
      setHandoffThread(message.params?.thread_id ?? id)
      lastRun.current = turn
      setActive(id)
      headers.set("x-chat-run", id)
      headers.set("x-chat-quote", JSON.stringify({ ...quote, ...(requiresAgreement ? { embeddingApproval: approval!.tariffVersion, approvalParent: parent } : {}) }))
      const response = await fetch(request, { headers, credentials: "same-origin" })
      if (response.status === 409 && tags.length)
        throw new Error("Selected context changed. Select it again.")
      if (response.ok && requiresAgreement) setApproval(null)
      if (response.ok && alive.current) writeConversationSelection(scope, message.params?.thread_id ?? id)
      return observeChatKitStream(response, request.signal, turn)
    }
    return fetch(request, { headers, credentials: "same-origin" })
  }, [target, scope, quote, disabled, signedOut, reviewBusy, awaitingResponse, requiresAgreement, approved, approval, parent, conversation.error, conversation.loading, handoffThread])

  const finish = async (allowStop: boolean) => {
    if (!alive.current) return
    setActive(null)
    const run = lastRun.current
    lastRun.current = null
    if (!run) return
    if (run.interrupted && allowStop) {
      try {
        const result = await stopWorkspaceResearch(run.id, target, run.proof && run.text.trim() ? { text: run.text, proof: run.proof } : undefined)
        if ("error" in result && alive.current) setFailure(result.error || "Check the saved chat for the current run status.")
      } catch { if (alive.current) setFailure("Stop could not be confirmed. Check the saved chat.") }
    }
    if (alive.current) await conversation.record(run.id, "refresh")
  }
  const documentOnly = quote?.billingMode === "staging_allowance"
  const visibleThread = conversation.error ? null : selected
  const kit = useChatKit({
    initialThread: visibleThread,
    api: { url: endpoint, domainKey, fetch: transport },
    theme: { colorScheme: resolvedTheme === "dark" ? "dark" : "light" },
    header: { enabled: false }, history: { enabled: false }, thread: { autoScroll: true },
    entities: disabled || !quote || (documentOnly && !quote.nativeContext) ? undefined : {
      showComposerMenu: true,
      onTagSearch: async query => {
        const request = ++lookup.current
        try {
          const result = await search(query)
          if (request !== lookup.current) return []
          const matches = result.items.filter(item => item.available && (!documentOnly || item.id.startsWith("document:")))
          const unavailable = documentOnly ? result.unavailable.includes("Documents") : result.unavailable.length > 0
          if (!matches.length && unavailable) toast.error("Context could not be loaded.", { id: panelId })
          else if (!matches.length && !query.trim()) toast("No matches", { id: panelId })
          else toast.dismiss(panelId)
          return matches.map(({ id, title, group, revision }) => ({
            id, title, group, data: revision === null ? undefined : { revision },
          }))
        } catch (error) {
          if (request === lookup.current && !(error instanceof DOMException && error.name === "AbortError")) {
            toast.error("Context could not be loaded.", { id: panelId })
          }
          return []
        }
      },
    },
    commands: disabled ? undefined : openDocument ? {
      enabled: true,
      async onSearch(query) {
        const items = await commands?.onSearch?.(query) ?? []
        const label = "Work on a document…"
        return label.toLowerCase().includes(query.trim().toLowerCase()) ? [...items, { id: "work-on-document", label, icon: "document" }] : items
      },
      async onSelect(command) {
        if (command.id === "work-on-document") return openDocument()
        return commands?.onSelect?.(command)
      },
    } : commands,
    composer: { placeholder: "Plan anything…", attachments: { enabled: false } },
    threadItemActions: { feedback: false, retry: false },
    disclaimer: quote && !quote.billingMode && quote.maximumCredits > 0 ? { text: `Up to ${quote.maximumCredits} credits per message` } : undefined,
    onEffect: ({ name, data }) => {
      const run = lastRun.current
      if (name === "questionnaire_ready" && run && data?.run === run.id) void conversation.record(run.id, "refresh")
      if (name === "interrupted_reply" && run && data?.run === run.id && typeof data.delta === "string"
        && typeof data.proof === "string" && run.text.length + data.delta.length <= 1500) {
        run.text += data.delta
        run.proof = data.proof
      }
    },
    onResponseEnd: () => { void finish(true) },
    onError: ({ error }) => { void finish(false); setFailure(error.message || "Chat could not be loaded.") },
  })
  const fresh = () => {
    setApproval(null)
    writeConversationSelection(scope, null)
    setHandoffThread(null)
    conversation.clear()
    setSelected(null)
    if (kit.ref.current?.setThreadId) void kit.setThreadId(null)
  }
  const handoffHref = useMemo(() => {
    const handoff = new URLSearchParams(params.toString())
    handoff.set("chat", "workspace")
    handoff.delete("review")
    if (handoffThread) handoff.set("thread", handoffThread)
    else handoff.delete("thread")
    return `?${handoff}`
  }, [params, handoffThread])
  if (signedOut) return null
  return <div data-workspace-chatkit data-workspace-chat-session="true" className="nodrag nopan nowheel w-full">
    <WorkspaceChatSidebar conversation={conversation} disabled={disabled || Boolean(active) || reviewBusy} onNew={fresh} onDeleted={fresh} />
    <Script src="https://cdn.platform.openai.com/deployments/chatkit/chatkit.js" onError={() => setFailure("ChatKit could not load.")} />
    <div className="flex justify-end">
      <Button type="button" variant="ghost" size="icon" className="size-7 rounded-full [@media(pointer:coarse)]:size-11"
        data-chatkit-disclosure aria-label={minimized ? "Open chat" : "Minimize chat"} aria-expanded={!minimized} aria-controls={panelId}
        onClick={() => setMinimized(value => !value)}>
        {minimized ? <Maximize2Icon aria-hidden /> : <MinusIcon aria-hidden />}
      </Button>
    </div>
    <div id={panelId}>
      <div className={minimized ? "flex h-20 flex-col" : "flex h-[var(--workspace-chat-panel-height,min(34rem,70dvh))] flex-col"}>
        {!minimized && failure && <p role="alert" className="p-3 text-sm">{failure}</p>}
        {domainKey ? <ChatKit key={conversation.error && handoffThread ? "unavailable" : visibleThread ?? "new"} control={kit.control} className="block min-h-0 w-full flex-1 overflow-hidden rounded-2xl" />
          : <p role="status" className="p-3 text-sm">Chat domain is unavailable.</p>}

        <div hidden={minimized} className={minimized ? undefined : "contents"}>
          {!active && reviewing && !conversation.error && <WorkspaceChatKitReview key={current.id}
            runId={current.id} userId={userId} target={current.target ?? target} disabled={disabled}
            onBusy={setReviewBusy} onProposal={onProposal} onStatus={(id, status) => {
              if (status === current.status) return
              void conversation.record(id, status)
              if (kit.ref.current?.fetchUpdates) void kit.fetchUpdates().catch(() => setFailure("Chat could not be refreshed."))
            }} />}
        </div>
      </div>
      <div hidden={minimized}>
        {savedPlan && onOpenPlan && <Button type="button" variant="ghost" aria-label={`Open ${savedPlan.title} on board`} onClick={() => onOpenPlan(savedPlan.id)}>
          {savedPlan.title}
        </Button>}
        {!active && !conversation.loading && !conversation.error && reviewAgreement && <ChatKitDocumentConsent
          key={JSON.stringify([parent, handoffThread, revision, quote?.tariffVersion])} target={target} parent={parent}
          approved={approved} onApprove={setApproval} />}
        {!active && !conversation.loading && !conversation.error && needsWorkspaceComposer && <a href={handoffHref} className="inline-block px-3 py-1 text-sm text-muted-foreground underline">
          Continue to board review
        </a>}
      </div>
    </div>
  </div>
}


export function WorkspaceChatKit(props: ComponentProps<typeof NativeWorkspaceChat>) {
  const params = useSearchParams()
  if (["native", "chatkit"].includes(params.get("chat") ?? "")) return <NativeWorkspaceChat {...props} />
  return <ManagedChatSession key={JSON.stringify([props.userId, props.organizationId, props.canvasId])} {...props} />
}

export function WorkspaceChatKitDocuments({ children, organizationName, ...chat }: ComponentProps<typeof WorkspaceChatKit> & {
  children: (assistant: ComposerAssistance) => ReactNode
  organizationName?: string
}) {
  const intent = usePlanningComposer()?.intent
  return <WorkspaceAiComposer sourceScope={chat} organizationName={organizationName}>{assistant => <>
    <div hidden={assistant.active && !intent}><WorkspaceChatKit {...chat} openDocument={assistant.openDocument} /></div>
    {!intent && (assistant.active ? children(assistant) : assistant.panel)}
  </>}</WorkspaceAiComposer>
}
