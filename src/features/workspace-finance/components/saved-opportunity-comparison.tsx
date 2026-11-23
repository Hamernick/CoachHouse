import type { ReactNode } from "react"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { ResourceOpportunityMatch } from "../matching-types"
import { opportunityPreparationDecision, opportunityValueLabel } from "../lib/opportunity-matching"
import { calculatePreparationCost, formatOpportunityCost } from "../lib/opportunity-costs"

type Props = {
  matches: readonly ResourceOpportunityMatch[]
  showCriteria?: boolean
  matchControls?: (match: ResourceOpportunityMatch) => ReactNode
}

export function SavedOpportunityComparison({ matches, showCriteria = false, matchControls }: Props) {
  return <Table aria-label="Saved opportunity comparison" tabIndex={0} className="min-w-[38rem] table-fixed text-xs tabular-nums focus-visible:outline-2 focus-visible:outline-ring">
    <TableCaption className="text-left text-xs">
      Saved inputs only. {showCriteria ? "" : "Unsaved edits appear here after Save review. "}
      Lower preparation cost does not establish eligibility or priority.
    </TableCaption>
    <TableHeader>
      <TableRow>
        <TableHead scope="col" className="w-1/3 whitespace-normal">Opportunity and next decision</TableHead>
        <TableHead scope="col" className="w-1/3 whitespace-normal">Your estimated effort and cost</TableHead>
        <TableHead scope="col" className="w-1/3 whitespace-normal">Published terms</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>{matches.map(match => {
      const { notice, assessment } = match
      const estimate = match.need.preparationEstimate
      const cost = estimate ? calculatePreparationCost(estimate) : null
      const amount = (cents: number | null | undefined) => cents == null
        ? "Unknown" : `${formatOpportunityCost(cents, match.need.currency)} ${match.need.currency}`
      const staffHours = estimate?.staffHoursHundredths == null ? "Unknown"
        : new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(estimate.staffHoursHundredths / 100)
      const fresh = assessment.criteria.some(criterion => criterion.id === "freshness" && criterion.outcome === "pass")
      const decision = showCriteria && !match.stale && fresh && !assessment.active
        ? "The official notice was checked and is no longer active." : opportunityPreparationDecision(match)
      const evidenced = (field: string) => notice.evidence.some(item =>
        item.field === field && item.url === notice.originalUrl && item.verifiedAt === notice.verifiedAt)
      const costShare = notice.costSharing && showCriteria && notice.costShareRateBps !== null && notice.costShareBasis !== null
        && evidenced("costShareRateBps") && evidenced("costShareBasis")
        ? `${new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 2 }).format(notice.costShareRateBps / 10000)} of the ${notice.costShareBasis === "award" ? "award amount" : "project cost"}.`
        : null
      return <TableRow key={match.id}>
        <TableHead scope="row" className="space-y-2 whitespace-normal break-words py-2 align-top font-normal">
          <a className="inline-flex min-h-11 items-center font-medium underline" href={notice.originalUrl} target="_blank" rel="noreferrer">{notice.title}</a>
          <p>{decision}</p>
          <p className="text-muted-foreground">
            Checked {new Date(notice.verifiedAt).toLocaleString()}.{showCriteria ? "" : " Review all criteria in “Why this match” below."}
          </p>
          {showCriteria && <details>
            <summary className="min-h-11 cursor-pointer py-3">Eligibility criteria</summary>
            {notice.eligibilityText && evidenced("eligibilityText") && <p className="mb-2 whitespace-pre-wrap">
              Published eligibility: {notice.eligibilityText}
            </p>}
            <ul className="space-y-1">{assessment.criteria.map(criterion => <li key={criterion.id}>
              {criterion.outcome === "pass" ? "Checked" : criterion.outcome === "fail" ? "Not met" : "Unknown"}: {criterion.explanation}
            </li>)}</ul>
          </details>}
          {matchControls?.(match)}
        </TableHead>
        <TableCell className="space-y-1 whitespace-normal break-words align-top">
          <p>Staff hours: {staffHours}</p>
          <p>Staff cost: {amount(cost?.laborCents)}</p>
          <p>Cash match assumption: {amount(estimate?.cashMatchCents)}</p>
          <p>Other cost: {amount(estimate?.otherCostCents)}</p>
          <p className="font-medium">Total estimated cost: {amount(cost?.totalCents)}</p>
          <p className="whitespace-pre-wrap">Obligations and assumptions: {estimate?.obligations || "Unknown"}</p>
        </TableCell>
        <TableCell className="space-y-1 whitespace-normal break-words align-top">
          <p>{opportunityValueLabel(notice)} ({notice.currency})</p>
          <p>
            Deadline: {notice.deadlineDate ?? "Unknown"}. {notice.deadlineTimezone
              ? `Time zone: ${notice.deadlineTimezone}. Confirm the exact cutoff.`
              : "Confirm the exact cutoff and time zone."}
          </p>
          <p>
            Cost share: {costShare ?? (notice.costSharing === null ? "Unknown" : notice.costSharing
              ? "Required; confirm the amount and basis in the official notice."
              : "Not required according to the listing; verify the official instructions.")}
          </p>
          <p className="text-muted-foreground">Award terms are not secured funding. Confirm current availability, eligibility, restrictions and reporting obligations in the official instructions.</p>
          {notice.applicationSourceUrl && <a className="inline-flex min-h-11 items-center underline" href={notice.applicationSourceUrl} target="_blank" rel="noreferrer">Funder instructions</a>}
        </TableCell>
      </TableRow>
    })}</TableBody>
  </Table>
}
