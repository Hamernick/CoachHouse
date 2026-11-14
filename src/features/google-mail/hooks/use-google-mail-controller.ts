"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { MailAttachment, MailDraft, MailProviderMessage, MailRecord, MailSummary } from "../types"

export type MailReadResult = {
  message: MailProviderMessage
  unavailableReason?: string
  display?: { subject: string; text: string; from: string[]; to: string[]; cc: string[]; attachments: MailAttachment[]; threadId: string; messageId: string; references?: string[] }
  replyDraft?: MailDraft
}
const emptyDraft = (): MailDraft => ({ to: [], cc: [], bcc: [], subject: "", text: "", attachments: [] })
export function mailErrorMessage(code: string) {
  if (["unauthorized", "forbidden", "workspace_changed", "connection_changed"].includes(code)) return "Your access changed. Reopen Gmail before continuing."
  if (["reconnect_required", "permission_required", "scope_denied"].includes(code)) return "Reconnect Gmail with the required permissions."
  if (["stale_draft", "stale_revision", "revision_conflict", "draft_conflict", "conflict"].includes(code)) return "This draft changed elsewhere. Your edits are still here. Reopen the saved draft to review it."
  if (code === "invalid_draft") return "Check the recipients, subject, reply details and attachment sizes, then save again."
  if (code === "stale_reply") return "The original email changed or is unavailable. Your draft is preserved; reopen the original before reviewing again."
  if (["approval_required", "invalid_approval"].includes(code)) return "Review and approve the saved email again before sending."
  if (code === "dispatch_locked") return "This email was already submitted for sending. Reopen its receipt; sending again is blocked."
  if (code === "send_unknown") return "The send outcome is unknown. Check the receipt; sending again is blocked."
  if (code === "not_configured") return "Gmail is not available yet."
  if (code === "rate_limited") return "Gmail is busy. Try again shortly."
  if (["message_too_large", "thread_too_large"].includes(code)) return "This email exceeds the supported size. No content was truncated."
  return "Gmail could not complete this action. Your draft is preserved. Try again or reopen its receipt."
}

type Result = { record?: MailRecord; url?: string; code?: string }
export function useGoogleMailController() {
  const [mounted, setMounted] = useState(false)
  const [summary, setSummary] = useState<MailSummary | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [record, setRecord] = useState<MailRecord | null>(null)
  const [draft, setDraft] = useState<MailDraft | null>(null)
  const [dirty, setDirty] = useState(false)
  const [editorVersion, setEditorVersion] = useState(0)
  const [query, setQuery] = useState("")
  const [messages, setMessages] = useState<{ id: string; threadId: string }[]>([])
  const [nextPageToken, setNextPageToken] = useState<string | undefined>()
  const [read, setRead] = useState<MailReadResult | null>(null)
  const busy = useRef(false)
  const alive = useRef(false)
  const draftId = useRef<string | null>(null)
  const draftScope = useRef<{ orgId: string; email: string | null } | null>(null)
  const mailboxScope = useRef<{ orgId: string; email: string | null } | null>(null)
  const unsafeSend = useRef(false)
  const [sendUncertain, setSendUncertain] = useState(false)
  const activeRequest = useRef<AbortController | null>(null)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const summaryRef = useRef(summary)
  summaryRef.current = summary

  const clearMailDisclosure = useCallback(() => {
    setRead(null); setMessages([]); setQuery(""); setNextPageToken(undefined)
    setRecord(current => current?.state === "approved" ? { ...current, state: "draft", digest: null } : current)
    if (draftRef.current) setDirty(true)
  }, [])
  const request = useCallback(async <T,>(operation: string, body?: Record<string, unknown>, queryParams?: Record<string, string>): Promise<T> => {
    const abort = new AbortController()
    activeRequest.current = abort
    const orgId = summaryRef.current?.orgId
    const params = new URLSearchParams({ ...(orgId && (operation !== "summary" || queryParams?.cursor) ? { organizationId: orgId } : {}), ...queryParams })
    const response = await fetch(`/api/integrations/google-mail/${operation}?${params}`, {
      method: body ? "POST" : "GET", cache: "no-store", signal: abort.signal,
      ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, organizationId: orgId }) } : {}),
    })
    const result = await response.json().catch(() => null)
    if (!response.ok || !result) {
      const code = result?.code ?? "provider_unavailable"
      if (["unauthorized", "forbidden", "workspace_changed", "connection_changed", "reconnect_required", "permission_required"].includes(code)) {
        clearMailDisclosure()
        setSummary(current => current ? { ...current, connected: false, email: null, records: [], nextCursor: null } : current)
      }
      throw new Error(code)
    }
    return result as T
  }, [clearMailDisclosure])
  const perform = useCallback(async (operation: string, action: () => Promise<void>) => {
    if (busy.current) return
    busy.current = true; setPending(operation); setError(null)
    try { await action() } catch (failure) {
      if (alive.current) setError(mailErrorMessage(failure instanceof Error ? failure.message : "provider_unavailable"))
    } finally { busy.current = false; if (alive.current) setPending(null) }
  }, [])
  const refresh = useCallback(() => perform("refresh", async () => {
    const current = await request<MailSummary>("summary")
    if (!alive.current) return
    const previous = mailboxScope.current
    const scopeChanged = previous && (previous.orgId !== current.orgId || (current.connected && previous.email !== current.email))
    if (!current.connected || scopeChanged) clearMailDisclosure()
    if (draftScope.current && (draftScope.current.orgId !== current.orgId || (current.connected && draftScope.current.email !== current.email))) {
      setRecord(null); setDraft(null); setDirty(false); setRead(null); setMessages([]); draftId.current = null
      draftScope.current = null; unsafeSend.current = false; setSendUncertain(false)
    }
    if (current.connected) mailboxScope.current = { orgId: current.orgId, email: current.email }
    setSummary(current)
  }), [perform, request, clearMailDisclosure])
  useEffect(() => {
    alive.current = true; setMounted(true)
    let current = true
    queueMicrotask(() => { if (current) void refresh() })
    return () => { current = false; alive.current = false; activeRequest.current?.abort() }
  }, [refresh])
  useEffect(() => {
    if (!dirty) return
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = "" }
    window.addEventListener("beforeunload", prevent)
    return () => window.removeEventListener("beforeunload", prevent)
  }, [dirty])
  function acceptRecord(next: MailRecord) {
    draftScope.current = { orgId: next.identity.orgId, email: next.identity.email }
    setRecord(next); setDraft(structuredClone(next.draft)); setDirty(false); setEditorVersion(value => value + 1); draftId.current = next.id
    setSummary(current => current ? { ...current, records: [{ id: next.id, revision: next.revision, state: next.state, subject: next.draft.subject, updatedAt: next.updatedAt }, ...current.records.filter(item => item.id !== next.id)].slice(0, 25) } : current)
    unsafeSend.current = ["dispatching", "unknown"].includes(next.state)
    setSendUncertain(unsafeSend.current)
  }
  function replaceDraft(next: MailDraft) {
    if (busy.current || record && !["draft", "approved"].includes(record.state) || unsafeSend.current) return
    setDraft(next); setDirty(true)
  }
  function newDraft(value = emptyDraft()) {
    if (busy.current || dirty && !window.confirm("Discard your unsaved email edits?")) return
    draftScope.current = summaryRef.current ? { orgId: summaryRef.current.orgId, email: summaryRef.current.email } : null
    draftId.current = crypto.randomUUID(); setEditorVersion(value => value + 1); setRecord(null); setDraft(structuredClone(value)); setDirty(true)
    unsafeSend.current = false; setSendUncertain(false); setError(null)
  }
  const openRecord = (id: string) => {
    if (dirty && !window.confirm("Discard your unsaved edits and reopen the saved draft?")) return
    return perform("open", async () => { const next = await request<Result>("get", undefined, { id }); if (next.record) acceptRecord(next.record) })
  }
  const save = () => perform("save", async () => {
    if (!draft || unsafeSend.current) return
    if (!draftId.current) draftId.current = crypto.randomUUID()
    const result = await request<Result>(record ? "edit" : "create", { id: draftId.current, ...(record ? { revision: record.revision } : {}), draft })
    if (result.record) acceptRecord(result.record)
  })
  const approve = () => perform("approve", async () => {
    if (!record || dirty || unsafeSend.current) return
    const result = await request<Result>("approve", { id: record.id, revision: record.revision })
    if (result.record) acceptRecord(result.record)
  })
  const send = () => perform("send", async () => {
    if (!record || dirty || record.state !== "approved" || !record.digest || unsafeSend.current) return
    unsafeSend.current = true; setSendUncertain(true)
    try {
      const result = await request<Result>("send", { id: record.id, revision: record.revision, digest: record.digest })
      if (!result.record) throw new Error("send_unknown")
      acceptRecord(result.record)
    } catch (failure) {
      setRecord(current => current ? { ...current, state: "unknown" } : current)
      setSummary(current => current ? { ...current, records: current.records.map(item => item.id === record.id ? { ...item, state: "unknown" } : item) } : current)
      throw failure
    }
  })
  const recover = () => perform("recover", async () => {
    if (!record) return
    const result = await request<Result>("recover", { id: record.id })
    if (result.record) acceptRecord(result.record)
  })
  const search = (pageToken?: string) => perform("search", async () => {
    const result = await request<{ messages: typeof messages; nextPageToken?: string }>("search", undefined, { query, ...(pageToken ? { pageToken } : {}) })
    setMessages(result.messages); setNextPageToken(result.nextPageToken); setRead(null)
  })
  const nextHistory = () => perform("history", async () => {
    if (!summary?.nextCursor) return
    const page = await request<MailSummary>("summary", undefined, { cursor: summary.nextCursor })
    setSummary(page)
  })
  const openMessage = (id: string) => perform("read", async () => { setRead(await request<MailReadResult>("read", undefined, { id })) })
  const connect = () => perform("connect", async () => {
    if (dirty && !window.confirm("Reconnect Gmail and leave unsaved edits? Copy any edits you need before continuing.")) return
    const result = await request<Result>("connect", {})
    if (result.url) {
      const target = new URL(result.url)
      if (target.origin !== "https://accounts.google.com" || target.username || target.password) throw new Error("invalid_connection")
      window.location.assign(target.toString())
    }
  })
  const disconnect = () => {
    if (!window.confirm(dirty ? "Discard unsaved edits and disconnect Gmail? Saved drafts and receipts remain private." : "Disconnect Gmail? Saved drafts and receipts remain private, and require reconnection to reopen.")) return
    return perform("disconnect", async () => {
      await request("disconnect", {}); clearMailDisclosure()
      setSummary(current => current ? { ...current, connected: false, email: null, records: [], nextCursor: null } : current)
      setDraft(null); setRecord(null); setDirty(false); setMessages([]); setRead(null)
    })
  }
  return { mounted, summary, pending, error, setError, record, draft, dirty, editorVersion, query, setQuery, messages, nextPageToken, read, sendUncertain,
    refresh, newDraft, replaceDraft, openRecord, save, approve, send, recover, search, nextHistory, openMessage, connect, disconnect }
}
