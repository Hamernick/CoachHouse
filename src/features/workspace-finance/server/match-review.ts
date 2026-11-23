import "server-only"
import { createHash } from "node:crypto"
import { fundingNeedSchema, officialOpportunityNoticeSchema, type FundingDecision, type FundingNeed, type OfficialOpportunityNotice, type OpportunityMatchSnapshot } from "../matching-types"

/** Stable field ordering from the schema; retrieval timestamps are not source amendments. */
export function noticeFingerprint(input: OfficialOpportunityNotice) {
  const notice = officialOpportunityNoticeSchema.parse(input)
  return createHash("sha256").update(JSON.stringify({ ...notice, verifiedAt: "", discoveredAt: "",
    evidence: notice.evidence.map(evidence => ({ ...evidence, verifiedAt: "" })) })).digest("hex")
}

export function clearMatchReview(need: FundingNeed): FundingNeed {
  const { review: _review, ...facts } = need
  return { ...facts, eligibilityReview: "unknown", restrictedCosts: "unknown", overlap: "unknown" }
}

/** Organization budget facts survive an amendment; notice-dependent confirmations do not. */
export function needForNotice(need: FundingNeed, notice: OfficialOpportunityNotice): FundingNeed {
  return need.review?.noticeFingerprint === noticeFingerprint(notice) ? need : clearMatchReview(need)
}

function fundingNeedFingerprint(input: FundingNeed) {
  const { review, decision: _decision, ...facts } = fundingNeedSchema.parse(input)
  return createHash("sha256").update(JSON.stringify({ ...facts, review: review?.noticeFingerprint ?? null })).digest("hex")
}

export function fundingDecisionBasis(notice: OfficialOpportunityNotice, need: FundingNeed, resourceRevision: number) {
  return { noticeFingerprint: noticeFingerprint(notice), needFingerprint: fundingNeedFingerprint(need), resourceRevision }
}

export function matchesFundingDecisionBasis(decision: FundingDecision, notice: OfficialOpportunityNotice, need: FundingNeed, resourceRevision: number) {
  const basis = fundingDecisionBasis(notice, need, resourceRevision)
  return decision.noticeFingerprint === basis.noticeFingerprint && decision.needFingerprint === basis.needFingerprint
    && decision.resourceRevision === basis.resourceRevision
}

export function canRecordFundingDecision(assessment: OpportunityMatchSnapshot, choice: FundingDecision["choice"]) {
  return choice === "pursue" ? assessment.active
    : assessment.criteria.some(criterion => criterion.id === "freshness" && criterion.outcome === "pass")
}
