"use client"
import { useId, useRef, useState } from "react"
import { LoaderCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { fundingReviewInputSchema, type FundingReviewInput, type ResourceOpportunityMatch } from "../matching-types"
import { calculatePreparationCost, parseOpportunityCost, preparationEstimateSchema } from "../lib/opportunity-costs"
import { WorkspaceOpportunityTimeline } from "./workspace-opportunity-timeline"

type Props = { match: ResourceOpportunityMatch; pending: boolean; onSave: (need: FundingReviewInput, expectedUpdatedAt: string) => Promise<{ error?: string }> }
const textAmount = (cents: number | null) => cents === null ? "" : (cents / 100).toFixed(2)
function values(match: ResourceOpportunityMatch) {
  const need = match.need
  return { requested: textAmount(need.requestedCents), gap: textAmount(need.eligibleUnfundedCost.state === "known" ? need.eligibleUnfundedCost.cents : null),
    share: textAmount(need.matchingFunds.state === "known" ? need.matchingFunds.cents : null), currency: need.currency,
    start: need.period?.startsOn ?? "", end: need.period?.endsOn ?? "", applicant: need.applicantTypeCode ?? "unknown",
    eligibility: need.eligibilityReview, costs: need.restrictedCosts, overlap: need.overlap,
    hours: textAmount(need.preparationEstimate?.staffHoursHundredths ?? null), rate: textAmount(need.preparationEstimate?.hourlyRateCents ?? null),
    cashMatch: textAmount(need.preparationEstimate?.cashMatchCents ?? null), otherCost: textAmount(need.preparationEstimate?.otherCostCents ?? null), obligations: need.preparationEstimate?.obligations ?? "" }
}
export function ResourceMatchReview({ match, pending, onSave }: Props) {
  const id = useId(), trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false), [localDraft, setDraft] = useState(() => values(match)), [error, setError] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false), [baseline, setBaseline] = useState(() => ({ updatedAt: match.updatedAt, values: values(match) }))
  const saving = useRef(false), [submitting, setSubmitting] = useState(false)
  const latest = values(match), draft = dirty ? localDraft : latest
  const conflict = dirty && match.updatedAt !== baseline.updatedAt
  const disabled = pending || submitting || match.stale || !match.assessment.active
  function update<K extends keyof typeof draft>(key: K, value: typeof draft[K]) {
    if (!dirty) setBaseline({ updatedAt: match.updatedAt, values: latest })
    setDirty(true); setDraft({ ...draft, [key]: value }); setError(null)
  }
  function close() { setOpen(false); trigger.current?.focus() }
  function cancel() { setDirty(false); setError(null); close() }
  const preparation = preparationEstimateSchema.safeParse({ staffHoursHundredths: parseOpportunityCost(draft.hours.trim()), hourlyRateCents: parseOpportunityCost(draft.rate.trim()),
    cashMatchCents: parseOpportunityCost(draft.cashMatch.trim()), otherCostCents: parseOpportunityCost(draft.otherCost.trim()), obligations: draft.obligations })
  const estimate = preparation.success ? calculatePreparationCost(preparation.data) : null
  const costLabel = (cents: number | null | undefined) => cents === null || cents === undefined ? "Unknown" : /^[A-Z]{3}$/.test(draft.currency.trim().toUpperCase())
    ? new Intl.NumberFormat(undefined, { style: "currency", currency: draft.currency.trim().toUpperCase() }).format(cents / 100) : "Confirm budget currency"
  async function save() {
    if (saving.current || disabled || conflict) return
    const requested = parseOpportunityCost(draft.requested.trim()), gap = parseOpportunityCost(draft.gap.trim()), share = parseOpportunityCost(draft.share.trim())
    if ([requested, gap, share].some(value => value === undefined)) { setError("Enter valid amounts with up to two decimal places."); return }
    if (!preparation.success) { setError("Check preparation estimates: use nonnegative amounts and hours with up to two decimal places, at most 10,000 staff hours, costs up to 1 billion, and obligations up to 2,000 characters."); return }
    if (Boolean(draft.start) !== Boolean(draft.end)) { setError("Choose both period dates, or clear both."); return }
    const result = fundingReviewInputSchema.safeParse({ resourceId: match.need.resourceId, resourceRevision: match.need.resourceRevision,
      requestedCents: requested, currency: draft.currency.trim().toUpperCase(), period: draft.start ? { startsOn: draft.start, endsOn: draft.end } : null,
      eligibleUnfundedCost: gap === null ? { state: "unknown" } : { state: "known", cents: gap }, matchingFunds: share === null ? { state: "unknown" } : { state: "known", cents: share },
      applicantTypeCode: draft.applicant === "unknown" ? null : draft.applicant, eligibilityReview: draft.eligibility, restrictedCosts: draft.costs, overlap: draft.overlap, preparationEstimate: preparation.data })
    if (!result.success) { setError("Check the currency and funding period; the end must follow the start."); return }
    saving.current = true; setSubmitting(true)
    try {
      const saved = await onSave(result.data, dirty ? baseline.updatedAt : match.updatedAt)
      if (saved.error) setError(saved.error); else { setDirty(false); close() }
    } catch { setError("Review interrupted. Your inputs are still here; reload matches before retrying.") }
    finally { saving.current = false; setSubmitting(false) }
  }
  const amountRow = (name: "requested" | "gap" | "share" | "hours" | "rate" | "cashMatch" | "otherCost", label: string) => <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2">
    <Label htmlFor={`${id}-${name}`} className="text-xs font-normal">{label}</Label>
    <Input id={`${id}-${name}`} name={name} value={draft[name]} onChange={event => update(name, event.target.value)} inputMode="decimal" placeholder="Unknown" className="min-w-0 rounded-lg px-2 tabular-nums" />
  </div>
  const choice = <K extends "eligibility" | "costs" | "overlap">(name: K, label: string, options: [typeof draft[K], string][]) => <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2">
    <Label htmlFor={`${id}-${name}`} className="text-xs font-normal">{label}</Label>
    <Select value={draft[name]} onValueChange={value => update(name, value as typeof draft[K])} disabled={disabled}><SelectTrigger id={`${id}-${name}`} className="w-full min-w-0 rounded-lg"><SelectValue /></SelectTrigger><SelectContent>{options.map(([value, text]) => <SelectItem key={value} value={value}>{text}</SelectItem>)}</SelectContent></Select>
  </div>
  const labels: Record<keyof typeof draft, string> = { requested: "Request", gap: "Eligible unfunded cost", share: "Available match funds", currency: "Budget currency", start: "Period start", end: "Period end", applicant: "Applicant category", eligibility: "Full requirements", costs: "Proposed costs", overlap: "Existing funding", hours: "Staff hours", rate: "Hourly cost", cashMatch: "Cash match", otherCost: "Other preparation costs", obligations: "Ongoing obligations & assumptions" }
  const changed = (Object.keys(latest) as (keyof typeof latest)[]).filter(key => latest[key] !== baseline.values[key])
  return <Collapsible open={open} onOpenChange={value => { if (pending || submitting) return; if (value && !dirty) setError(null); setOpen(value) }}>
    <CollapsibleTrigger asChild><Button ref={trigger} type="button" variant="ghost" disabled={pending || submitting || (!open && disabled)} className="mt-1 min-h-11 rounded-lg px-1 text-xs">{match.need.review ? "Edit funding review" : "Review funding & eligibility"}</Button></CollapsibleTrigger>
    <CollapsibleContent className="pt-2">
      <form aria-label={`Funding review for ${match.notice.title}`} onSubmit={event => { event.preventDefault(); void save() }}>
        <fieldset disabled={disabled} className="min-w-0 space-y-3">
          <p className="text-xs text-muted-foreground">Your review stays private. Confirmations are your assessment, not an award or independent verification.</p>
          <details className="text-xs"><summary className="cursor-pointer py-2">Published requirements</summary>
            <p className="whitespace-pre-wrap break-words py-2">{match.notice.eligibilityText || "Full requirements are not in the structured feed. Review the official notice and attachments."}</p>
            <a href={match.notice.originalUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline">Official notice and attachments</a>
          </details>
          {amountRow("requested", "Request")}{amountRow("gap", "Eligible unfunded cost")}
          {match.notice.costSharing !== false && amountRow("share", "Available match funds")}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2"><Label htmlFor={`${id}-currency`} className="text-xs font-normal">Budget currency</Label><Input id={`${id}-currency`} value={draft.currency} onChange={event => update("currency", event.target.value)} maxLength={3} className="min-w-0 rounded-lg px-2" /></div>
          <details className="text-xs"><summary className="cursor-pointer py-2">Funding period{draft.start && draft.end ? ` · ${draft.start} – ${draft.end}` : " · Unknown"}</summary>
            <WorkspaceOpportunityTimeline label="Period start" value={draft.start} onChange={value => update("start", value)} disabled={disabled} />
            <WorkspaceOpportunityTimeline label="Period end" value={draft.end} onChange={value => update("end", value)} disabled={disabled} />
          </details>
          <div className="space-y-1"><Label htmlFor={`${id}-applicant`} className="text-xs font-normal">Your applicant category</Label>
            <Select value={draft.applicant} onValueChange={value => update("applicant", value)} disabled={disabled}><SelectTrigger id={`${id}-applicant`} className="w-full min-w-0 rounded-lg"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unknown">Unknown</SelectItem>{match.notice.applicantTypes.map(item => <SelectItem key={item.id} value={item.id}>{item.description}</SelectItem>)}<SelectItem value="not-listed">Not listed in the notice</SelectItem></SelectContent></Select>
          </div>
          {choice("eligibility", "Full requirements", [["unknown", "Unknown"], ["confirmed", "Met"], ["not_met", "Not met"]])}
          {choice("costs", "Proposed costs", [["unknown", "Unknown"], ["confirmed", "Eligible"], ["excluded", "Excluded"]])}
          {choice("overlap", "Existing funding", [["unknown", "Unknown"], ["clear", "No overlap"], ["overlapping", "Overlapping"]])}
          <details className="text-xs"><summary className="cursor-pointer py-2">Preparation effort &amp; cost</summary>
            <div className="space-y-3 pt-1">
              <p className="text-muted-foreground">Your estimates stay private. Unknown inputs are not zero; costs do not predict an award.</p>
              {amountRow("hours", "Staff hours (estimate)")}{amountRow("rate", "Hourly cost (estimate)")}
              {amountRow("cashMatch", "Cash match (assumption)")}{amountRow("otherCost", "Other preparation costs")}
              <div className="space-y-1"><Label htmlFor={`${id}-obligations`} className="text-xs font-normal">Ongoing obligations &amp; assumptions</Label><Textarea id={`${id}-obligations`} name="obligations" value={draft.obligations} onChange={event => update("obligations", event.target.value)} maxLength={2000} rows={3} className="min-w-0 rounded-lg" /></div>
              <div role="status" className="space-y-1 tabular-nums"><p>Estimated staff cost: {costLabel(estimate?.laborCents)}</p><p>Estimated total cost: {costLabel(estimate?.totalCents)}</p></div>
              <p className="text-muted-foreground">Total = staff hours × hourly cost + cash match + other costs. Include any ongoing work you estimate; unpriced obligations remain outside this total.</p>
            </div>
          </details>
        </fieldset>
        {conflict && <div role="status" className="mt-3 space-y-2 rounded-lg border border-border p-3 text-xs">
          <p>The opportunity or saved review changed. Your unsaved inputs are preserved. Review the current published requirements before continuing.</p>
          {changed.length ? <div className="space-y-2">{changed.map(key => <div key={key} className="min-w-0 break-words"><p className="font-medium">{labels[key]}</p><p>Latest saved: {latest[key] || "Unknown"}</p><p>Your input: {draft[key] || "Unknown"}</p></div>)}</div> : <p>Saved review inputs are unchanged; the notice or its checked version changed.</p>}
          <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" disabled={pending || submitting} className="min-h-11 rounded-lg text-xs" onClick={() => { setBaseline({ updatedAt: match.updatedAt, values: latest }); setError(null) }}>Keep my inputs</Button><Button type="button" variant="ghost" disabled={pending || submitting} className="min-h-11 rounded-lg text-xs" onClick={() => { setDirty(false); setError(null) }}>Use latest saved review</Button></div>
        </div>}
        {error && <p role="alert" className="mt-3 text-xs text-destructive">{error}</p>}
        <div className="mt-3 flex justify-end gap-2"><Button type="button" variant="ghost" disabled={pending || submitting} className="min-h-11 rounded-lg" onClick={cancel}>Cancel</Button><Button type="submit" disabled={disabled || conflict} className="min-h-11 rounded-lg">{(pending || submitting) && <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}Save review</Button></div>
      </form>
    </CollapsibleContent>
  </Collapsible>
}
