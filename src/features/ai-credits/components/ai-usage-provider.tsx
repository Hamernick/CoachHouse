"use client"

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react"
import { loadCurrentAiUsage } from "../usage-summary-actions"
import type { AiCreditAccount } from "../types"

type Quote = {
  organizationId: string
  maximumCredits: number
  provider?: string
  model?: string
  billingMode?: "staging_allowance"
  stagingAllowance?: {
    maximumSubmissions: 2 | 3 | 20
    remainingSubmissions: number
    expiresAt: string
    memberBilling: "disabled"
  }
}
type Usage = {
  data: { organizationId: string; account: AiCreditAccount } | null
  error: string | null; loading: boolean; refresh: () => void
  manageRequest: number; openManage: () => void
  quote: (Quote & { owner: string }) | null
  setQuote: React.Dispatch<React.SetStateAction<(Quote & { owner: string }) | null>>
}
const UsageContext = createContext<Usage | null>(null)
export const useAiUsage = () => useContext(UsageContext)

export function AiUsageProvider({ children, enabled, scope }: { children: ReactNode; enabled: boolean; scope: string }) {
  const [data, setData] = useState<Usage["data"]>(null)
  const [dataScope, setDataScope] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [quoteRecord, setQuoteRecord] = useState<{ scope: string; value: NonNullable<Usage["quote"]> } | null>(null)
  const setQuote = useCallback<Usage["setQuote"]>(next => {
    setQuoteRecord(current => {
      // A former surface's cleanup cannot clear another surface's quote.
      if (typeof next === "function" && current && current.scope !== scope) return current
      const previous = current?.scope === scope ? current.value : null
      const value = typeof next === "function" ? next(previous) : next
      return value ? { scope, value } : null
    })
  }, [scope])
  const quote = quoteRecord?.scope === scope ? quoteRecord.value : null
  const [manageRequest, setManageRequest] = useState(0)
  const openManage = useCallback(() => setManageRequest(value => value + 1), [])
  const generation = useRef(0)
  const pending = useRef(false)
  const refresh = useCallback(() => {
    if (!enabled || pending.current) return
    pending.current = true
    const version = ++generation.current
    setLoading(true)
    void loadCurrentAiUsage().then(next => {
      if (generation.current === version) { setData(next); setDataScope(scope); setError(null) }
    }).catch(() => { if (generation.current === version) { setDataScope(scope); setError("Unable to refresh usage.") } })
      .finally(() => { if (generation.current === version) { pending.current = false; setLoading(false) } })
  }, [enabled, scope])
  useEffect(() => {
    generation.current += 1; pending.current = false; setData(null); setError(null)
    refresh()
    window.addEventListener("focus", refresh)
    return () => { generation.current += 1; pending.current = false; window.removeEventListener("focus", refresh) }
  }, [refresh, scope])
  return <UsageContext.Provider value={enabled ? { data: dataScope === scope ? data : null, error: dataScope === scope ? error : null, loading, refresh, quote, setQuote, manageRequest, openManage } : null}>{children}</UsageContext.Provider>
}

/** Moves the current request estimate to usage without changing authorization. */
export function useAiUsageRequest(quote: Quote | null, status?: string) {
  const usage = useAiUsage(), owner = useId()
  const setQuote = usage?.setQuote, refresh = usage?.refresh
  const organizationId = quote?.organizationId, maximumCredits = quote?.maximumCredits, provider = quote?.provider, model = quote?.model
  const billingMode = quote?.billingMode
  const maximumSubmissions = quote?.stagingAllowance?.maximumSubmissions
  const remainingSubmissions = quote?.stagingAllowance?.remainingSubmissions
  const expiresAt = quote?.stagingAllowance?.expiresAt
  const memberBilling = quote?.stagingAllowance?.memberBilling
  useEffect(() => {
    if (!setQuote || !organizationId || maximumCredits === undefined) return
    setQuote({ owner, organizationId, maximumCredits, provider, model, billingMode,
      ...(maximumSubmissions !== undefined && remainingSubmissions !== undefined && expiresAt && memberBilling
        ? { stagingAllowance: { maximumSubmissions, remainingSubmissions, expiresAt, memberBilling } } : {}) })
    return () => setQuote(previous => previous?.owner === owner ? null : previous)
  }, [setQuote, owner, organizationId, maximumCredits, provider, model, billingMode, maximumSubmissions, remainingSubmissions, expiresAt, memberBilling])
  useEffect(() => { if (status) refresh?.() }, [status, refresh])
  return usage !== null
}
