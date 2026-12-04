import "server-only"
import { z } from "zod"
import { applicationSectionId } from "../lib/opportunity-application"
import { fundingReviewInputSchema, resourceMatchTargetSchema, type ResourceOpportunityMatch } from "../matching-types"
import { persistResourceMatchReview, resourceMatchContext, resourceMatchRpc } from "./resource-matches"
import { noticeFingerprint } from "./match-review"

const selector = z.strictObject({ target: resourceMatchTargetSchema, matchId: z.uuid() })
const budgetFields = fundingReviewInputSchema.pick({ requestedCents: true, currency: true, period: true, eligibleUnfundedCost: true, matchingFunds: true })
const edit = selector.extend({ updatedAt: z.iso.datetime({ offset: true }), budget: budgetFields })

function project(match: ResourceOpportunityMatch) {
  if (match.status !== "saved" || match.stale || !match.opportunityId) throw Error("The application budget is unavailable.")
  const { need, notice } = match
  if (!/^\d{1,12}$/.test(notice.externalId) || notice.originalUrl !== `https://www.grants.gov/search-results-detail/${notice.externalId}`)
    throw Error("The saved notice could not be verified.")
  const privateBudget = budgetFields.parse({
    requestedCents: need.requestedCents, currency: need.currency, period: need.period,
    eligibleUnfundedCost: need.eligibleUnfundedCost, matchingFunds: need.matchingFunds,
  })
  function published(field: "awardFloorCents" | "awardCeilingCents" | "costSharing") {
    const citation = notice.evidence.find(e => e.field === field && e.url === notice.originalUrl && e.verifiedAt === notice.verifiedAt)
    const value = notice[field]
    return citation && value !== null ? { state: "published" as const, value, citation } : { state: "unknown" as const }
  }
  const difference = need.requestedCents === null || need.eligibleUnfundedCost.state !== "known"
    ? null : need.eligibleUnfundedCost.cents - need.requestedCents
  return {
    applicationSectionId: applicationSectionId(match.id), opportunityId: match.opportunityId,
    budget: privateBudget,
    eligibleUnfundedCostMinusProposedRequestCents: difference,
    budgetSource: { matchId: match.id, updatedAt: match.updatedAt, resourceId: need.resourceId,
      resourceRevision: need.resourceRevision, review: need.review ?? null },
    notice: { provider: notice.provider, externalId: notice.externalId, url: notice.originalUrl,
      sourceRevision: notice.sourceRevision, verifiedAt: notice.verifiedAt, fingerprint: noticeFingerprint(notice),
      currency: notice.currency, awardFloor: published("awardFloorCents"), awardCeiling: published("awardCeilingCents"),
      costSharing: published("costSharing"), sameCurrency: need.currency === notice.currency },
  }
}

export async function readFundingApplicationBudget(input: unknown) {
  const {target, matchId}=selector.parse(input), ctx=await resourceMatchContext(target,false)
  const {matches}=await resourceMatchRpc(ctx,"list",[],matchId)
  if (matches.length !== 1 || matches[0].id !== matchId) throw Error("The application budget is unavailable.")
  return { draft: project(matches[0]) }
}

export async function editFundingApplicationBudget(input: unknown) {
  const {target, matchId, updatedAt, budget}=edit.parse(input), ctx=await resourceMatchContext(target,true)
  const {matches}=await resourceMatchRpc(ctx,"list",[],matchId)
  const match=matches[0]
  if (matches.length !== 1 || !match || match.id !== matchId || match.stale || match.updatedAt !== updatedAt)
    throw Error("The budget changed. Reopen it before saving.")
  const {review: _review, decision: _decision, ...currentNeed} = match.need
  const next=fundingReviewInputSchema.parse({...currentNeed,...budget})
  const result=await persistResourceMatchReview(ctx,match,next,matchId)
  if (result.matches.length !== 1 || result.matches[0].id !== matchId) throw Error("The application budget is unavailable.")
  return { draft: project(result.matches[0]), reviewRequired: result.reviewRequired }
}
