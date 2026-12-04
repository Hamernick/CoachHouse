"use client"

import { useCallback, useRef, useState, type RefObject } from "react"
import { quoteWorkspaceResearch } from "../research-actions"
import type { NewObjectiveTarget } from "../research-types"

type Quote = {
  maximumCredits: number; tariffVersion: string; billingMode?: "staging_allowance"; availableCredits?: number
  embedding: boolean; nativeContext: boolean; worksheetReport?: boolean
}
export const limitReason = (reason: string | null) =>
  reason === "credits_unavailable" ? "The workspace has insufficient credits for this message. Your draft is preserved."
    : reason === "usage_limit" ? "A spending or usage limit has been reached. Your draft is preserved." : null

export function admissionMessage(reason: string | null) {
  switch (reason) {
    case "pricing_changed": return "Chat pricing changed. Review the current maximum before sending again."
    case "ai_disabled": return "AI is disabled for this organization. Your draft is saved."
    case "staging_not_authorized": return "This chat is not authorized for staging. Your draft is saved."
    default: return null
  }
}

export function useManagedChatQuote(target: NewObjectiveTarget, alive: RefObject<boolean>, setError: (message: string) => void) {
  const [quote, setQuote] = useState<Quote | null>(null), [reason, setReason] = useState<string | null>(null)
  const quoteVersion = useRef(0)
  const invalidateQuote = useCallback(() => { quoteVersion.current++ }, [])
  const quoteUnavailable = useRef(false)
  const refreshQuote = useCallback(async () => {
    const version = ++quoteVersion.current
    try {
      const result = await quoteWorkspaceResearch(target, undefined, true)
      if (!alive.current || version !== quoteVersion.current) return
      if ("error" in result || !("maximumCredits" in result)) {
        setQuote(null)
        const why = "failure" in result ? result.failure?.code ?? "admission_unavailable" : "admission_unavailable"
        setReason(why)
        if (!limitReason(why)) setError(why === "staging_capacity_busy" ? "" : admissionMessage(why) ?? (result.error || "Chat is unavailable."))
        quoteUnavailable.current = true
        return
      }
      if (quoteUnavailable.current) setError("")
      quoteUnavailable.current = false
      const available = "availableCredits" in result ? result.availableCredits : undefined
      setQuote({ maximumCredits: result.maximumCredits, tariffVersion: result.tariffVersion,
        availableCredits: available, billingMode: "billingMode" in result ? result.billingMode : undefined,
        embedding: "embedding" in result && Boolean(result.embedding), worksheetReport: "worksheetReport" in result && result.worksheetReport === true, nativeContext: "nativeContext" in result && Boolean(result.nativeContext) })
      setReason(available !== undefined && available < result.maximumCredits ? "credits_unavailable" : null)
    } catch {
      if (alive.current && version === quoteVersion.current) { setQuote(null); setReason("admission_unavailable"); setError("Chat could not be loaded."); quoteUnavailable.current = true }
    }
  }, [target, alive, setError])
  function handleRefusal(code: string, restoreDraft: () => void) {
    if (code === "managed_profile_changed" || code === "message_not_sent") {
      restoreDraft()
      setReason(code)
      setError(code === "managed_profile_changed"
        ? "This chat uses a different AI configuration. Open a new chat to send your draft."
        : "Your message wasn’t sent. You can edit it and try again.")
      return true
    }
    const message = limitReason(code) ?? admissionMessage(code)
    if (!message) return false
    invalidateQuote()
    quoteUnavailable.current = true
    setReason(code)
    setQuote(null)
    setError(message)
    restoreDraft()
    if (code === "pricing_changed") void refreshQuote()
    return true
  }
  return { quote, reason, handleRefusal, setQuote, setReason, refreshQuote, invalidateQuote, quoteVersion }
}
