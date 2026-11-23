"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { readChatFundingComparison, refreshChatFundingComparison } from "../chat-funding-actions"
import { saveChatFundingDecision } from "../chat-funding-decision-actions"
import type { ResourceOpportunityMatch } from "../matching-types"
import { SavedOpportunityComparison } from "./saved-opportunity-comparison"

type FundingResource = { id: string; title: string; revision: number }

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCloseAutoFocus?: (event: Event) => void
  organizationId: string
  canvasId: string | null
  resources: readonly FundingResource[]
  initialResourceId?: string | null
}

type Comparison = { matches: ResourceOpportunityMatch[]; canDecide: boolean }
type Scope = Pick<Props, "organizationId" | "canvasId">
type Update = { action: "refresh" } | { action: "decision"; match: ResourceOpportunityMatch; choice: "pursue" | "pass" }

export function ChatFundingComparison({ open, onOpenChange, onCloseAutoFocus, ...props }: Props) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent
      onCloseAutoFocus={onCloseAutoFocus}
      className="nodrag nopan nowheel max-h-[calc(100dvh-2rem)] min-w-0 overflow-y-auto overscroll-contain p-4 sm:max-w-4xl sm:p-6"
    >
      <DialogHeader className="pr-6 text-left">
        <DialogTitle>Compare funding</DialogTitle>
        <DialogDescription>Choose a workspace resource and two saved opportunities.</DialogDescription>
      </DialogHeader>
      {open && <FundingResourcePicker {...props} />}
    </DialogContent>
  </Dialog>
}

function FundingResourcePicker({ organizationId, canvasId, resources, initialResourceId }: Omit<Props, "open" | "onOpenChange" | "onCloseAutoFocus">) {
  const [resourceId, setResourceId] = useState(() => resources.some(resource => resource.id === initialResourceId)
    ? initialResourceId ?? "" : resources.length === 1 ? resources[0].id : "")
  const resource = resources.find(item => item.id === resourceId)
  const selectId = useId()

  if (resources.length === 0) return <p className="text-sm text-muted-foreground">This workspace has no resources to compare.</p>
  return <>
    <div className="grid gap-1.5">
      <label htmlFor={selectId} className="text-sm font-medium">Resource</label>
      <select id={selectId} value={resource?.id ?? ""} onChange={event => setResourceId(event.target.value)}
        className="min-h-11 min-w-0 max-w-full rounded-md border border-input bg-background px-3 py-2 text-base focus-visible:ring-2 focus-visible:ring-ring">
        <option value="">Choose a resource</option>
        {resources.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
    </div>
    {resource && <ComparisonSession key={JSON.stringify([organizationId, canvasId, resource.id, resource.revision])}
      organizationId={organizationId} canvasId={canvasId} resource={resource} />}
  </>
}

function ComparisonSession({ organizationId, canvasId, resource }: Scope & { resource: FundingResource }) {
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [selection, setSelection] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState("")
  const [status, setStatus] = useState("")
  const generation = useRef(0)
  const { id: resourceId, revision: resourceRevision } = resource

  const read = useCallback(async (previousError = "") => {
    const current = ++generation.current
    setBusy(true)
    setComparison(null)
    setError("")
    setStatus("")
    try {
      const result = await readChatFundingComparison({ canvasId, target: { organizationId, resourceId, resourceRevision } })
      if (generation.current !== current) return
      if ("error" in result) setError(result.error)
      else {
        setComparison(result)
        setError(previousError)
      }
    } catch {
      if (generation.current === current) setError("Funding comparison is unavailable. Try again.")
    } finally {
      if (generation.current === current) setBusy(false)
    }
  }, [canvasId, organizationId, resourceId, resourceRevision])

  useEffect(() => {
    const requests = generation
    void read()
    return () => { requests.current++ }
  }, [read])

  const matches = comparison?.matches ?? []
  const selected = matches.filter(match => selection === null ? matches.length === 2 : selection.includes(match.id))
  const scope = { canvasId, target: { organizationId, resourceId, resourceRevision } }

  async function update(change: Update) {
    const { action } = change
    if (busy || !comparison?.canDecide || selected.length !== 2) return
    const current = ++generation.current
    setBusy(true)
    setError("")
    setStatus("")
    const failure = action === "refresh" ? "The notices could not be refreshed." : "The decision could not be confirmed."
    try {
      const result = action === "refresh" ? await refreshChatFundingComparison({ ...scope, matchIds: selected.map(item => item.id) })
        : await saveChatFundingDecision({ ...scope, id: change.match.id, updatedAt: change.match.updatedAt, choice: change.choice })
      if (generation.current !== current) return
      if ("error" in result) { await read(result.error); return }
      setComparison({ matches: result.matches,
        canDecide: "canDecide" in result && typeof result.canDecide === "boolean" ? result.canDecide : comparison.canDecide })
      setStatus(action === "refresh" ? "Official notices refreshed." : "Funding decision saved.")
    } catch {
      if (generation.current === current) await read(failure)
    } finally {
      if (generation.current === current) setBusy(false)
    }
  }

  function choose(id: string, checked: boolean) {
    const ids = selected.map(match => match.id)
    setSelection(checked ? [...ids, id].slice(0, 2) : ids.filter(value => value !== id))
  }

  return <div className="min-w-0 space-y-3">
    {error && <div className="space-y-2">
      <p role="alert" className="text-sm text-destructive">{error}</p>
      {!comparison && <Button type="button" variant="outline" disabled={busy} onClick={() => void read()}>Try again</Button>}
    </div>}
    <p role="status" className="text-sm text-muted-foreground">
      {busy && !comparison ? "Loading saved opportunities…" : status}
    </p>
    {comparison && matches.length < 2 && <p className="text-sm text-muted-foreground">Save at least two matches in the resource’s Opportunities section to compare them here.</p>}
    {comparison && matches.length >= 2 && <fieldset className="space-y-1" disabled={busy}>
      <legend className="text-sm font-medium">Saved opportunities</legend>
      {matches.map(match => {
        const checked = selected.includes(match)
        return <label key={match.id} className="flex min-h-11 cursor-pointer items-center gap-2 break-words text-sm">
          <Checkbox checked={checked} disabled={!checked && selected.length === 2}
            onCheckedChange={value => choose(match.id, value === true)} />
          <span className="min-w-0">{match.notice.title}</span>
        </label>
      })}
    </fieldset>}
    {selected.length === 2 && <>
      {comparison?.canDecide && <Button type="button" variant="outline" className="min-h-11"
        disabled={busy || selected.some(match => match.stale)}
        onClick={() => void update({ action: "refresh" })}>Refresh official notices</Button>}
      <SavedOpportunityComparison matches={selected} showCriteria matchControls={match => {
        const decision = match.need.decision
        const label = decision?.choice === "pursue" ? "Pursue" : "Pass"
        const fresh = match.assessment.criteria.some(criterion => criterion.id === "freshness" && criterion.outcome === "pass")
        return <>
          {decision && <p>{match.decisionNeedsReview ? "Earlier decision" : "Decision"}: {label}
            {match.decisionNeedsReview && " · Review again"}
          </p>}
          {comparison?.canDecide && !match.stale && fresh && <div className="flex flex-wrap gap-2">
            {match.assessment.active && <Button type="button" variant="outline" size="sm" className="min-h-11"
              disabled={busy} aria-label={`Pursue ${match.notice.title}`}
              onClick={() => void update({ action: "decision", match, choice: "pursue" })}>Pursue</Button>}
            <Button type="button" variant="outline" size="sm" className="min-h-11"
              disabled={busy} aria-label={`Pass on ${match.notice.title}`}
              onClick={() => void update({ action: "decision", match, choice: "pass" })}>Pass</Button>
          </div>}
        </>
      }} />
    </>}
  </div>
}
