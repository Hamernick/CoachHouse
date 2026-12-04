"use client"

import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { getFundingApplicationBudget, updateFundingApplicationBudget } from "../matching-actions"
import { parseOpportunityCost } from "../lib/opportunity-costs"
import type { ResourceMatchTarget } from "../matching-types"

type Budget = Extract<Awaited<ReturnType<typeof getFundingApplicationBudget>>, { draft: unknown }>["draft"]
const amounts = [
  ["requested", "Proposed request"],
  ["unfunded", "Eligible unfunded costs"],
  ["matching", "Matching funds"],
] as const
type Amount = typeof amounts[number][0]
function amountText(cents: number | null) {
  return cents === null ? "" : (cents / 100).toFixed(2)
}
function readAmounts({ budget }: Budget) {
  return {
    requested: amountText(budget.requestedCents),
    unfunded: amountText(budget.eligibleUnfundedCost.state === "known" ? budget.eligibleUnfundedCost.cents : null),
    matching: amountText(budget.matchingFunds.state === "known" ? budget.matchingFunds.cents : null),
  }
}

export function FundingApplicationBudget({ target, matchId, canEdit, onSaved }: {
  target: ResourceMatchTarget
  matchId: string
  canEdit: boolean
  onSaved: () => void
}) {
  const [record, setRecord] = useState<Budget | null>(null)
  const [draft, setDraft] = useState<Record<Amount, string> | null>(null)
  const [error, setError] = useState("")
  const [saved, setSaved] = useState(false)
  const [pending, setPending] = useState(false)
  const [review, setReview] = useState(false)
  const busy = useRef(false)

  async function open() {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setSaved(false)
    setError("")
    try {
      const result = await getFundingApplicationBudget({ target, matchId })
      if ("error" in result) { setRecord(null); setDraft(null); setError(result.error); return }
      setRecord(result.draft)
      setDraft(readAmounts(result.draft))
      setReview(false)
    } catch { setError("The application budget could not be opened.") }
    finally { busy.current = false; setPending(false) }
  }
  async function save() {
    if (busy.current || !record || !draft || !canEdit || review) return
    const [requestedCents, unfunded, matching] = amounts.map(([key]) => parseOpportunityCost(draft[key].trim()))
    if (requestedCents === undefined || unfunded === undefined || matching === undefined) {
      setError("Use nonnegative amounts with up to two decimal places.")
      return
    }
    const estimate = (cents: number | null) => cents === null ? { state: "unknown" as const } : { state: "known" as const, cents }
    busy.current = true
    setPending(true)
    setSaved(false)
    setError("")
    try {
      const result = await updateFundingApplicationBudget({ target, matchId, updatedAt: record.budgetSource.updatedAt,
        budget: { ...record.budget, requestedCents, eligibleUnfundedCost: estimate(unfunded), matchingFunds: estimate(matching) } })
      if ("error" in result) { setReview(true); setError(result.error); return }
      setRecord(result.draft)
      setDraft(result.reviewRequired ? draft : readAmounts(result.draft))
      setReview(false)
      if (result.reviewRequired) setError("The official notice changed. Review it before saving your budget again.")
      setSaved(!result.reviewRequired)
      onSaved()
    } catch {
      setReview(true)
      setError("Save could not be confirmed. Reopen the saved budget to check.")
    } finally { busy.current = false; setPending(false) }
  }

  if (!record || !draft) return <div className="space-y-1">
    <Button type="button" variant="outline" size="sm" disabled={pending} onClick={open}>Open application budget</Button>
    {error && <p role="alert" className="text-destructive text-xs">{error}</p>}
  </div>
  return <section aria-label="Application budget" className="space-y-2 rounded-xl border p-3">
    <h3 className="text-sm font-medium">Application budget</h3>
    <Table>
      <TableHeader><TableRow><TableHead>Budget item</TableHead><TableHead>{record.budget.currency}</TableHead></TableRow></TableHeader>
      <TableBody>{amounts.map(([key, label]) => <TableRow key={key}>
        <TableCell>{label}</TableCell><TableCell>{canEdit
          ? <Input aria-label={label} inputMode="decimal" className="min-w-0 tabular-nums" placeholder="Unknown" disabled={pending || review}
              value={draft[key]} onChange={event => { setSaved(false); setDraft({ ...draft, [key]: event.target.value }) }} />
          : <span className="tabular-nums">{draft[key] || "Unknown"}</span>}</TableCell>
      </TableRow>)}</TableBody>
    </Table>
    <a className="text-xs underline" href={record.notice.url} target="_blank" rel="noreferrer">Official funding notice</a>
    {saved && <p role="status" className="text-xs">Budget saved.</p>}
    {error && <p role="alert" className="text-destructive text-xs">{error}</p>}
    <div className="flex flex-wrap gap-2">
      {canEdit && !review && <Button type="button" size="sm" disabled={pending} onClick={save}>Save budget</Button>}
      {review && <Button type="button" size="sm" disabled={pending} onClick={open}>Reopen saved budget</Button>}
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => { setRecord(null); setDraft(null); setError("") }}>Close</Button>
    </div>
  </section>
}
