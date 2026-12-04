"use client"

import { useEffect, useRef, useState } from "react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { loadAiCreditLimits, saveAiCreditLimit, saveAiCreditMemberDefault } from "../limit-actions"
import type { AiCreditLimit, AiCreditLimits } from "../limit-types"

export function CreditSpendingLimits({ organizationId }: { organizationId: string }) {
  return <CreditSpendingLimitsForOrganization key={organizationId} organizationId={organizationId} />
}

function CreditSpendingLimitsForOrganization({ organizationId }: { organizationId: string }) {
  const [limits, setLimits] = useState<AiCreditLimits | null>(null)
  const [subject, setSubject] = useState("organization")
  const [value, setValue] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const request = useRef<{ signature: string; id: string } | null>(null)
  const mounted = useRef(true)
  const inFlight = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    mounted.current = true
    let active = true
    void loadAiCreditLimits(organizationId).then(result => { if (active) setLimits(result) }).catch(() => { if (active) setError("Spending limits are unavailable.") })
    return () => { active = false; mounted.current = false }
  }, [organizationId])
  const selected = subject === "organization" ? limits?.organization : subject === "default" ? limits?.default : limits?.members.find(member => member.memberId === subject)
  useEffect(() => { setValue(selected?.limit?.toString() ?? "") }, [selected])
  async function reload() {
    if (inFlight.current) return
    inFlight.current = true; setPending(true); setSaved(false)
    try { const result = await loadAiCreditLimits(organizationId); if (mounted.current) { setLimits(result); setError(null) } }
    catch { if (mounted.current) setError("Spending limits are unavailable.") }
    finally { inFlight.current = false; if (mounted.current) setPending(false) }
  }
  async function save() {
    if (!selected || !limits?.canManage || inFlight.current) return
    const amount = value.trim() === "" ? null : Number(value)
    if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0 || amount > 100000000)) { setError("Enter a whole number from 0 to 100,000,000."); input.current?.focus(); return }
    const signature = JSON.stringify([subject, amount, selected.revision])
    if (request.current?.signature !== signature) request.current = { signature, id: crypto.randomUUID() }
    inFlight.current = true; setPending(true); setError(null); setSaved(false)
    try {
      const change = { organizationId, limit: amount, revision: selected.revision, operationId: request.current.id }
      const result = subject === "default" ? await saveAiCreditMemberDefault(change) : await saveAiCreditLimit({ ...change, memberId: subject === "organization" ? null : subject })
      if (mounted.current) { setLimits(result); setSaved(true) }
    } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : "Unable to save this limit.") }
    finally { inFlight.current = false; if (mounted.current) setPending(false) }
  }
  if (!limits) return error ? <div className="text-xs text-muted-foreground"><p role="status">{error}</p><Button variant="link" onClick={() => void reload()} disabled={pending}>Retry limits</Button></div> : null
  const own = limits.members[0]
  const summary = limits.canManage ? limits.organization : own
  const reset = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }).format(new Date(limits.resetsAt))
  return <Collapsible className="flex flex-col gap-2 border-t border-border/60 pt-3">
    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>{summary?.used.toLocaleString() ?? 0}{summary?.limit != null ? ` / ${summary.limit.toLocaleString()}` : ""} credits this month</span>
      {limits.canManage ? <CollapsibleTrigger asChild><Button variant="ghost" size="sm" className="h-8 rounded-full px-2 text-xs">Spending limits</Button></CollapsibleTrigger> : null}
    </div>
    {limits.canManage ? <CollapsibleContent className="space-y-3">
      <ul aria-label="Team credit budgets" className="max-h-64 space-y-3 overflow-auto">
        {limits.members.map(member => <li key={member.memberId} className="flex min-w-0 items-center gap-2">
          <Avatar presenceKey={`user:${member.memberId}`}><AvatarFallback>{member.name.trim().slice(0, 1).toLocaleUpperCase()}</AvatarFallback></Avatar>
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{member.name}</p><MemberUsage limit={member} /></div>
        </li>)}
      </ul>
      <Select value={subject} onValueChange={next => { setSubject(next); setError(null); setSaved(false) }} disabled={pending}>
        <SelectTrigger aria-label="Spending limit for" className="w-full rounded-full shadow-none"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="organization">Organization</SelectItem>{limits.default ? <SelectItem value="default">New members</SelectItem> : null}{limits.members.map(member => <SelectItem key={member.memberId} value={member.memberId}>{member.name}</SelectItem>)}</SelectContent>
      </Select>
      <form noValidate className="flex items-end gap-2" onSubmit={event => { event.preventDefault(); void save() }}>
        <div className="min-w-0 flex-1 space-y-1"><div className="flex items-center justify-between gap-2"><Label htmlFor={`credit-limit-${organizationId}`} className="text-xs">Monthly credit limit</Label><span className="text-xs text-muted-foreground tabular-nums">{selected && "used" in selected && typeof selected.used === "number" ? `${selected.used.toLocaleString()} used or in flight` : ""}</span></div>
          <Input ref={input} name="monthly-credit-limit" aria-invalid={Boolean(error)} aria-describedby={`credit-limit-help-${organizationId}`} id={`credit-limit-${organizationId}`} type="number" min={0} max={100000000} step={1} inputMode="numeric" value={value} onChange={event => { setValue(event.target.value); setSaved(false) }} placeholder="No added cap" disabled={pending} className="rounded-full text-base shadow-none" /></div>
        <Button type="submit" variant="secondary" className="min-h-11 shrink-0 rounded-full shadow-none" disabled={pending || !selected || (value === (selected.limit?.toString() ?? "") && !(subject === "default" && selected.revision === null))}>{pending ? "Saving…" : "Save limit"}</Button>
      </form>
      {subject === "default" ? <p className="text-xs text-muted-foreground">Applies when new members gain AI access. Existing member limits stay unchanged.</p> : null}
      <p id={`credit-limit-help-${organizationId}`} className="text-xs text-muted-foreground">Limits permit spending from shared funds; they do not reserve credits. Blank: no added cap · 0: pause. Resets {reset} UTC.</p>
      {error ? <p role="alert" className="text-xs text-destructive">{error}{error.includes("Reload") ? <Button variant="link" size="sm" className="h-auto px-1 py-0 text-xs" onClick={() => void reload()} disabled={pending}>Reload limits</Button> : null}</p> : null}
      {saved ? <p role="status" className="text-xs text-muted-foreground">Limit saved. {subject === "default" ? "Existing members stay unchanged." : "Current requests can finish."}</p> : null}
    </CollapsibleContent> : <div className="space-y-2">{own?.limit != null && <p>Your remaining limit: {Math.max(0, own.limit - own.used).toLocaleString()} credits</p>}{own ? <MemberUsage limit={own} /> : null}<p className="text-xs text-muted-foreground">Resets {reset} UTC. Ask your organization owner to change limits.</p></div>}
  </Collapsible>
}

function MemberUsage({ limit }: { limit: AiCreditLimit }) {
  const used = limit.reserved === undefined ? limit.used : limit.used - limit.reserved
  const maximum = limit.limit
  return <div className="space-y-1 text-xs text-muted-foreground tabular-nums">
    <p>{used.toLocaleString()} {limit.reserved === undefined ? "used or in flight" : "used"}{maximum == null ? " · No added cap" : ` / ${maximum.toLocaleString()}`}{maximum === 0 ? " · AI paused" : ""}{limit.reserved === undefined ? "" : ` · ${limit.reserved.toLocaleString()} in flight`}</p>
    {maximum != null && maximum > 0 ? <div aria-hidden="true" className="flex h-1 overflow-hidden rounded-full bg-muted">
      <span className="h-full bg-foreground" style={{ width: `${Math.min(100, used / maximum * 100)}%` }} />
      {limit.reserved ? <span className="h-full border-s border-background bg-muted-foreground/50" style={{ width: `${Math.min(100 - Math.min(100, used / maximum * 100), limit.reserved / maximum * 100)}%` }} /> : null}
    </div> : null}
  </div>
}
