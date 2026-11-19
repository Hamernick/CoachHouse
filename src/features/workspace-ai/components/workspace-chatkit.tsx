"use client"

import Script from "next/script"
import { useTheme } from "next-themes"
import { ChatKit, useChatKit } from "@openai/chatkit-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { COMPOSER_SIGNED_OUT_EVENT } from "../lib/conversation-composer-draft"
import { Button } from "@/components/ui/button"
import { quoteWorkspaceResearch, stopWorkspaceResearch } from "../research-actions"
import type { NewObjectiveTarget } from "../research-types"
import { WorkspaceChatSidebar } from "./chat-sidebar"
import { useResearchConversation } from "./use-research-conversation"

type Quote = { maximumCredits: number; tariffVersion: string; billingMode?: "staging_allowance" }
const endpoint = "/api/workspace-ai/chatkit"

export function WorkspaceChatKit({ organizationId, canvasId, revision, disabled }: Omit<NewObjectiveTarget, "mode"> & { disabled: boolean }) {
  const target = useMemo(() => ({ mode: "new_objective" as const, organizationId, canvasId, revision }), [organizationId, canvasId, revision])
  const [quote, setQuote] = useState<Quote | null>(null)
  const [failure, setFailure] = useState("")
  const [active, setActive] = useState<string | null>(null)
  const [signedOut, setSignedOut] = useState(false)
  const [version, setVersion] = useState(0)
  const alive = useRef(false)
  const lastRun = useRef<string | null>(null)
  const { resolvedTheme } = useTheme()
  const domainKey = process.env.NEXT_PUBLIC_CHATKIT_DOMAIN_KEY || (process.env.NODE_ENV === "development" ? "local-dev" : "")
  useEffect(() => {
    const clear = () => setSignedOut(true)
    window.addEventListener(COMPOSER_SIGNED_OUT_EVENT, clear)
    return () => window.removeEventListener(COMPOSER_SIGNED_OUT_EVENT, clear)
  }, [])
  useEffect(() => {
    let current = true
    alive.current = true
    setQuote(null)
    setFailure("")
    quoteWorkspaceResearch(target).then(result => {
      if (!current) return
      if ("error" in result || !("maximumCredits" in result)) setFailure("Chat is unavailable for this workspace.")
      else if ("embedding" in result && result.embedding) setFailure("Use the workspace composer to review the document processing agreement.")
      else setQuote({ maximumCredits: result.maximumCredits, tariffVersion: result.tariffVersion,
        ...("billingMode" in result ? { billingMode: result.billingMode } : {}) })
    }).catch(() => { if (current) setFailure("Chat could not be loaded.") })
    return () => { current = false; alive.current = false }
  }, [target, version])

  const transport = useCallback<typeof fetch>(async (url, init) => {
    const request = new Request(url instanceof Request ? url : new URL(String(url), location.href), init)
    if (request.url !== new URL(endpoint, location.href).href) throw new Error("Unexpected chat endpoint.")
    const headers = new Headers(request.headers)
    headers.set("x-chat-scope", JSON.stringify(target))
    const message = await request.clone().json()
    if (["threads.create", "threads.add_user_message"].includes(message.type)) {
      if (disabled || signedOut) throw new Error("This workspace is unavailable for editing.")
      if (!quote) throw new Error("Chat pricing is unavailable.")
      const id = crypto.randomUUID()
      lastRun.current = id
      setActive(id)
      headers.set("x-chat-run", id)
      headers.set("x-chat-quote", JSON.stringify(quote))
    }
    return fetch(request, { headers, credentials: "same-origin" })
  }, [target, quote, disabled, signedOut])

  const [selected, setSelected] = useState<string | null>(null)
  const conversation = useResearchConversation(target, !signedOut, (_id, _automatic, _target, threadId) => {
    if (threadId) setSelected(threadId)
  })
  const finish = () => {
    if (!alive.current) return
    setActive(null)
    if (lastRun.current) void conversation.record(lastRun.current, "complete")
  }
  const kit = useChatKit({
    initialThread: selected,
    api: { url: endpoint, domainKey, fetch: transport },
    theme: { colorScheme: resolvedTheme === "dark" ? "dark" : "light", radius: "round" },
    header: { enabled: false }, history: { enabled: false },
    composer: { placeholder: "Message Coach House" },
    threadItemActions: { feedback: false, retry: false },
    disclaimer: { text: quote?.billingMode === "staging_allowance" ? "Staging allowance · No member credits" : `Up to ${quote?.maximumCredits ?? 0} credits per message` },
    onResponseEnd: finish,
    onError: ({ error }) => { finish(); setFailure(error.message || "Chat could not be loaded.") },
  })
  const fresh = () => {
    conversation.clear()
    setSelected(null)
    if (kit.ref.current?.setThreadId) void kit.setThreadId(null)
  }
  if (signedOut) return null
  return <div className="nodrag nopan nowheel w-full">
    <WorkspaceChatSidebar conversation={conversation} disabled={disabled || Boolean(active)} onNew={fresh} onDeleted={fresh} />
    <Script src="https://cdn.platform.openai.com/deployments/chatkit/chatkit.js" onError={() => setFailure("ChatKit could not load.")} />
    {failure && <div role="alert" className="flex items-center gap-2 p-3 text-sm">{failure}
      <Button variant="ghost" size="sm" onClick={() => setVersion(value => value + 1)}>Reload chat</Button>
      <a href="?chat=workspace" className="underline">Workspace composer</a></div>}
    {conversation.error && <p role="alert" className="p-3 text-sm">{conversation.error}</p>}
    {quote && domainKey && !conversation.error ? <ChatKit key={selected ?? "new"} control={kit.control} className="block h-[min(34rem,70dvh)] w-full" />
      : !failure && !conversation.error && <p role="status" className="p-3 text-sm">{domainKey ? "Loading chat…" : "Chat domain is unavailable."}</p>}
    {active && <Button variant="ghost" size="sm" onClick={async () => {
      const stopped = await stopWorkspaceResearch(active, target)
      if ("error" in stopped) setFailure(stopped.error ?? "Check the saved chat for the current run status.")
    }}>Stop response</Button>}
  </div>
}
