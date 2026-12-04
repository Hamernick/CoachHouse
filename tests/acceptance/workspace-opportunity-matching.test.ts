import { describe, expect, it } from "vitest"
import { matchOpportunity, opportunityPreparationDecision, opportunityValueLabel } from "@/features/workspace-finance/lib/opportunity-matching"
import type { ResourceOpportunityMatch } from "@/features/workspace-finance/matching-types"
import { normalizeGrantsGovDetail } from "@/features/workspace-finance/lib/grants-gov-detail"
import { discoverOfficialOpportunities } from "@/features/workspace-finance/server/opportunity-discovery"

import { now, notice, need } from "./fixtures/opportunity-match-fixtures"
describe("saved opportunity preparation decisions", () => {
  const saved = (): ResourceOpportunityMatch => ({ id: need().resourceId, updatedAt: now, notice: notice(), need: { ...need(), review: { actorId: need().resourceId, reviewedAt: now, noticeFingerprint: "a".repeat(64) } }, assessment: matchOpportunity(notice(), need(), now), status: "saved", stale: false, opportunityId: need().resourceId })
  it("requires a resource refresh before relying on saved estimates", () => {
    const row = saved(); row.stale = true
    expect(opportunityPreparationDecision(row)).toBe("Refresh this resource before committing preparation effort.")
  })
  it("requires a current notice before comparing effort", () => {
    const row = saved(); row.assessment.active = false
    expect(opportunityPreparationDecision(row)).toBe("Refresh the official notice; it is no longer current.")
  })
  it("explains an unmet requirement before unknown criteria or low preparation costs", () => {
    const row = saved()
    row.assessment.criteria.unshift({ id: "deadline", outcome: "unknown", explanation: "Cutoff not published.", evidenceFields: [] }, { id: "eligibility", outcome: "fail", explanation: "Applicant category not listed.", evidenceFields: [] })
    row.need.preparationEstimate = { staffHoursHundredths: 0, hourlyRateCents: 0, cashMatchCents: 0, otherCostCents: 0, obligations: "" }
    expect(opportunityPreparationDecision(row)).toBe("Resolve before proceeding: Applicant category not listed.")
  })
  it("keeps source uncertainty in the short decision reason", () => {
    const row = saved()
    row.assessment.criteria.unshift({ id: "deadline", outcome: "unknown", explanation: "Confirm the cutoff time zone.", evidenceFields: ["deadlineDate"] })
    expect(opportunityPreparationDecision(row)).toBe("Check before proceeding: Confirm the cutoff time zone.")
  })
  it("does not treat old unreviewed confirmations as current review", () => {
    const row = saved(); delete row.need.review
    expect(opportunityPreparationDecision(row)).toBe("Reconfirm the requirements and saved assumptions against the current notice.")
  })
  it("leaves priority to the user after reviewed requirements, without inventing returns or modifying work", () => {
    const row = saved(), original = structuredClone(row)
    expect(opportunityPreparationDecision(row)).toBe("Requirements reviewed; compare preparation effort, costs and ongoing obligations.")
    expect(row).toEqual(original)
  })
})
describe("evidence-based resource opportunity matching", () => {
  it("limits possible coverage to the published award, never the total pool", () => {
    expect(matchOpportunity(notice(), need(), now).coverage).toEqual({ kind: "comparable", maximumCents: 1000000, gapCents: 2500000, maximumCoverageBps: 4000, currency: "USD" })
    expect(opportunityValueLabel({ ...notice(), awardFloorCents: null, awardCeilingCents: null })).toBe("Amount not published")
  })
  it.each(["currency", "period", "missing_need", "share", "restricted", "overlap", "eligibility", "amount_evidence"])("keeps %s uncertainty out of coverage", kind => {
    const n = notice(), f = need()
    if (kind === "currency") f.currency = "CAD"
    if (kind === "period") n.awardPeriod = null
    if (kind === "missing_need") f.eligibleUnfundedCost = { state: "unknown" }
    if (kind === "share") { n.costSharing = true; f.matchingFunds = { state: "known", cents: 9000000 } }
    if (kind === "restricted") f.restrictedCosts = "unknown"
    if (kind === "overlap") f.overlap = "overlapping"
    if (kind === "eligibility") f.eligibilityReview = "unknown"
    if (kind === "amount_evidence") n.evidence = n.evidence.filter(e => e.field !== "awardCeilingCents")
    expect(matchOpportunity(n, f, now).coverage.kind).toBe("unavailable")
  })
  it("does not clip below the published minimum or invent applicant eligibility", () => {
    const f = need(); f.requestedCents = 50; f.applicantTypeCode = "01"
    const match = matchOpportunity(notice(), f, now)
    expect(match.fit).toBe("not_eligible")
    expect(match.criteria.filter(c => c.outcome === "fail").map(c => c.id)).toEqual(expect.arrayContaining(["minimum", "applicant"]))
  })
  it.each(["expired", "withdrawn", "stale"])("excludes %s notices from active matches", kind => {
    const n = notice()
    if (kind === "expired") n.deadlineDate = "2026-10-20"
    if (kind === "withdrawn") n.status = "withdrawn"
    if (kind === "stale") n.verifiedAt = "2026-10-01T00:00:00.000Z"
    expect(matchOpportunity(n, need(), now).active).toBe(false)
  })
  it("calculates published project cost share with integer rounding", () => {
    const n = notice(), f = need(); n.costSharing = true; n.costShareBasis = "project"; n.costShareRateBps = 2000
    for (const field of ["costShareBasis", "costShareRateBps"]) n.evidence.push({ field, path: field, url: n.originalUrl, verifiedAt: now })
    f.matchingFunds = { state: "known", cents: 249999 }
    expect(matchOpportunity(n, f, now).criteria.find(c => c.id === "cost_share")?.outcome).toBe("fail")
    f.matchingFunds.cents = 250000
    expect(matchOpportunity(n, f, now).coverage.kind).toBe("comparable")
  })
  it("caps project awards and matching funds against the actual eligible project and requested amount", () => {
    const n=notice(),f=need()
    n.costSharing=true;n.costShareBasis="project";n.costShareRateBps=2000
    for(const field of ["costShareBasis","costShareRateBps"])n.evidence.push({field,path:field,url:n.originalUrl,verifiedAt:now})
    f.eligibleUnfundedCost={state:"known",cents:100000};f.matchingFunds={state:"known",cents:20000}
    expect(matchOpportunity(n,f,now).coverage).toMatchObject({kind:"comparable",maximumCents:80000,maximumCoverageBps:8000})
    f.requestedCents=40000;f.matchingFunds.cents=10000
    expect(matchOpportunity(n,f,now).coverage).toMatchObject({kind:"comparable",maximumCents:40000})
    f.eligibleUnfundedCost.cents=100
    expect(matchOpportunity(n,f,now).fit).toBe("not_eligible")
  })
  it("does not compare dollar minima or matching funds across currencies", () => {
    const f=need();f.currency="CAD";f.requestedCents=1
    expect(matchOpportunity(notice(),f,now).criteria.find(c=>c.id==="minimum")?.outcome).toBe("unknown")
    expect(matchOpportunity(notice(),f,now).fit).toBe("needs_review")
  })
  it("requires period evidence and refuses unsupported in-kind valuations", async () => {
    const n=notice();n.evidence=n.evidence.filter(e=>e.field!=="awardPeriod")
    expect(matchOpportunity(n,need(),now).coverage.kind).toBe("unavailable")
    const {officialOpportunityNoticeSchema}=await import("@/features/workspace-finance/matching-types")
    expect(()=>officialOpportunityNoticeSchema.parse({...n,inKind:{quantity:"100 items",valuationCents:50000,method:null,sourceUrl:null,valuedAt:null}})).toThrow()
  })
})
const raw = () => ({ errorcode: 0, data: { id: 123, revision: 2, opportunityTitle: "Fixture", docType: "synopsis", ost: "POSTED", listed: "L", synopsis: { opportunityId: 123, awardFloor: "100.01", awardCeiling: "25000", estimatedFunding: "5000000", costSharing: false, postingDateStr: "2026-10-01-00-00-00", applicantTypes: [{ id: "12", description: "Nonprofits" }] } } })
describe("official notice normalization and discovery", () => {
  it.each(["synopsis", "forecast"])("retains %s deadline scope with its exact source field", docType => {
    const value = raw()
    const descriptionField = docType === "forecast" ? "estApplicationResponseDateDesc" : "responseDateDesc"
    const detail = { ...value, data: { ...value.data, docType, [docType]: { ...value.data.synopsis, [descriptionField]: "NSF TTP-T and TTP-P Tracks" } } }
    const normalized = normalizeGrantsGovDetail(detail, "123", now)
    expect(normalized.deadlineDescription).toBe("NSF TTP-T and TTP-P Tracks")
    expect(normalized.evidence).toContainEqual({ field: "deadlineDescription", path: `data.${docType}.${descriptionField}`, url: normalized.originalUrl, verifiedAt: now })
    expect(normalized.deadlineDate).toBeNull()
    expect(normalized.deadlineTimezone).toBeNull()
  })
  it("keeps exact cents, a separate pool, unknown cutoff/period and field evidence", () => {
    const value = normalizeGrantsGovDetail(raw(), "123", now)
    expect(value).toMatchObject({ awardFloorCents: 10001, awardCeilingCents: 2500000, fundingPoolCents: 500000000, awardPeriod: null, deadlineDate: null, deadlineTimezone: null })
    expect(value.evidence.find(e => e.field === "awardCeilingCents")?.path).toBe("data.synopsis.awardCeiling")
    expect(value.deadlineDescription).toBeNull()
    expect(value.evidence.some(e => e.field === "deadlineDescription")).toBe(false)
  })
  it("rejects identity confusion and malformed monetary data", () => {
    expect(() => normalizeGrantsGovDetail(raw(), "124", now)).toThrow(/identity/)
    const value = raw(); value.data.synopsis.awardFloor = "1.001"
    expect(() => normalizeGrantsGovDetail(value, "123", now)).toThrow(/amount/)
  })
  it("keeps an official notice with unpublished award limits and a separate published funding pool", () => {
    const detail = raw()
    Object.assign(detail.data.synopsis, {
      awardFloor: "none", awardCeiling: "none", estimatedFunding: "5600000",
      responseDateStr: "2076-11-10-00-00-00", responseDate: "Nov 10, 2076 12:00:00 AM EST",
      responseDateDesc: "Proposals accepted anytime",
    })
    const notice = normalizeGrantsGovDetail(detail, "123", now)
    expect(notice).toMatchObject({
      awardFloorCents: null, awardCeilingCents: null, fundingPoolCents: 560000000,
      deadlineDate: "2076-11-10", deadlineDescription: "Proposals accepted anytime",
    })
    expect(notice.evidence.map(item => item.field)).not.toContain("awardCeilingCents")
    expect(notice.evidence).toContainEqual({
      field: "fundingPoolCents", path: "data.synopsis.estimatedFunding", url: notice.originalUrl, verifiedAt: now,
    })
  })
  it("rejects contradictory published dates instead of silently choosing one", () => {
    const value = raw()
    const synopsis = { ...value.data.synopsis, postingDate: "Oct 02, 2026", responseDateStr: "2026-12-01-00-00-00", responseDate: "Dec 02, 2026" }
    const detail = { ...value, data: { ...value.data, synopsis } }
    expect(() => normalizeGrantsGovDetail(detail, "123", now)).toThrow(/Conflicting published postedDate/)
    synopsis.postingDate = "Oct 01, 2026"
    expect(() => normalizeGrantsGovDetail(detail, "123", now)).toThrow(/Conflicting published deadlineDate/)
    synopsis.responseDate = "Dec 01, 2026"
    expect(normalizeGrantsGovDetail(detail, "123", now)).toMatchObject({ postedDate: "2026-10-01", deadlineDate: "2026-12-01", discoveredAt: now, verifiedAt: now })
  })
  it("checks forecast date variants and keeps missing source dates unknown", () => {
    const value = raw()
    const forecast = { opportunityId: 123, estApplicationResponseDateStr: "2027-01-01-00-00-00", estApplicationResponseDate: "Jan 02, 2027" }
    const detail = { ...value, data: { ...value.data, docType: "forecast", ost: "forecasted", forecast } }
    expect(() => normalizeGrantsGovDetail(detail, "123", now)).toThrow(/Conflicting published deadlineDate/)
    forecast.estApplicationResponseDate = "Jan 01, 2027"
    expect(normalizeGrantsGovDetail(detail, "123", now)).toMatchObject({ postedDate: null, updatedDate: null, deadlineDate: "2027-01-01", deadlineTimezone: null })
  })
  it.each([
    [null],
    [{ id: "invalid", title: "Bad identity", oppStatus: "posted" }],
    [{ id: "123", title: "Malformed deadline", oppStatus: "posted", closeDate: "not a date" }],
  ])("does not report malformed provider hits as a successful empty search: %j", async hit => {
    const fetchImpl: typeof fetch = async () => Response.json({ errorcode: 0, data: { oppHits: [hit] } })
    expect(await discoverOfficialOpportunities({ keyword: "community", observedAt: now, fetchImpl })).toMatchObject({ notices: [], unavailable: 1, checked: 0 })
  })
  it("enforces the hit bound before malformed entries are filtered out", async () => {
    const fetchImpl: typeof fetch = async () => Response.json({ errorcode: 0, data: { oppHits: [null, null, null, null] } })
    await expect(discoverOfficialOpportunities({ keyword: "community", observedAt: now, fetchImpl })).rejects.toThrow(/search response is invalid/)
  })
  it("distinguishes a valid empty search and sends only public keywords without credentials", async () => {
    const calls: RequestInit[] = []
    const fetchImpl: typeof fetch = async (_url, init) => {
      calls.push(init!)
      return Response.json({ errorcode: 0, data: { oppHits: [] } })
    }
    expect(await discoverOfficialOpportunities({ keyword: " community ", observedAt: now, fetchImpl })).toMatchObject({ notices: [], unavailable: 0, checked: 0 })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ credentials: "omit", cache: "no-store", redirect: "error" })
    expect(JSON.parse(calls[0].body as string)).toEqual({ rows: 3, keyword: "community", oppStatuses: "forecasted|posted", startRecordNum: 0 })
  })
  it.each([
    ["2026-10-19-00-00-00", 1, 0, 0],
    ["2026-10-25-00-00-00", 1, 0, 0],
    ["2026-10-18-00-00-00", 0, 1, 0],
    ["2026-10-26-00-00-00", 0, 0, 1],
    [null, 0, 0, 1],
  ])("filters publication %s independently of discovery, check and update time", async (postedDate, count, excluded, unknown) => {
    const detail = raw()
    const source = { ...detail.data.synopsis, postingDateStr: postedDate, lastUpdatedDate: "2026-10-25-00-00-00" }
    const fetchImpl: typeof fetch = async url => String(url).endsWith("search2")
      ? Response.json({ errorcode: 0, data: { oppHits: [{ id: "123", title: "Fixture", oppStatus: "posted" }] } })
      : Response.json({ ...detail, data: { ...detail.data, synopsis: source } })
    const result = await discoverOfficialOpportunities({ keyword: "community", publishedWithinDays: 7, observedAt: now, fetchImpl })
    expect(result.notices).toHaveLength(count)
    expect(result.publication).toEqual({ fromDate: "2026-10-19", throughDate: "2026-10-25", excluded, unknown })
    if (count) expect(result.notices[0]).toMatchObject({ discoveredAt: now, verifiedAt: now, updatedDate: "2026-10-25", postedDate: String(postedDate).slice(0, 10) })
    // Default search retains the same older/unknown notices without claiming recency.
    expect(await discoverOfficialOpportunities({ keyword: "community", observedAt: now, fetchImpl })).toMatchObject({ notices: [expect.any(Object)] })
  })
  it("keeps the publication window stable throughout the final UTC date and rejects unsupported filters before fetch", async () => {
    let calls = 0
    const fetchImpl: typeof fetch = async () => { calls++; return Response.json({ errorcode: 0, data: { oppHits: [] } }) }
    const result = await discoverOfficialOpportunities({ keyword: "community", publishedWithinDays: 7, observedAt: "2026-10-25T23:59:59.999Z", fetchImpl })
    expect(result.publication).toMatchObject({ fromDate: "2026-10-19", throughDate: "2026-10-25" })
    await expect(discoverOfficialOpportunities({ keyword: "community", publishedWithinDays: 8 as 7, observedAt: now, fetchImpl })).rejects.toThrow()
    expect(calls).toBe(1)
  })
  it.each(["unavailable", "large-header", "large-stream"])("cancels %s source bodies instead of leaving them unread", async kind => {
    let canceled = false
    const body = new ReadableStream<Uint8Array>({
      start(controller) { if (kind === "large-stream") controller.enqueue(new Uint8Array(512 * 1024 + 1)) },
      cancel() { canceled = true },
    })
    const fetchImpl: typeof fetch = async () => new Response(body, { status: kind === "unavailable" ? 503 : 200, headers: kind === "large-header" ? { "content-length": String(512 * 1024 + 1) } : {} })
    await expect(discoverOfficialOpportunities({ keyword: "community", observedAt: now, fetchImpl })).rejects.toThrow(kind === "unavailable" ? /unavailable/ : /size limit/)
    expect(canceled).toBe(true)
  })
  it("deduplicates public IDs, distinguishes unavailable details and bounds requests", async () => {
    const calls: string[] = []
    const fetchImpl: typeof fetch = async url => {
      calls.push(String(url))
      if (String(url).endsWith("search2")) return Response.json({ errorcode: 0, data: { hitCount: 3, oppHits: [{ id: "123", title: "Fixture", oppStatus: "posted" }, { id: "123", title: "Duplicate", oppStatus: "posted" }, { id: "124", title: "Unavailable", oppStatus: "posted" }] } })
      return calls.length === 2 ? Response.json(raw()) : new Response("Unavailable", { status: 503 })
    }
    const result = await discoverOfficialOpportunities({ keyword: "community", observedAt: now, fetchImpl })
    expect(result.notices).toHaveLength(1); expect(result.unavailable).toBe(1); expect(calls).toHaveLength(3)
    await expect(discoverOfficialOpportunities({ keyword: "community", limit: 6, fetchImpl })).rejects.toThrow()
  })
  it("loads later hits after an expired detail and checks repeated IDs once", async () => {
    const offsets: number[] = [], details: number[] = []
    const fetchImpl: typeof fetch = async (url, init) => {
      const request = JSON.parse(String(init?.body))
      if (String(url).endsWith("search2")) {
        offsets.push(request.startRecordNum)
        const ids = request.startRecordNum === 0 ? [123, 124] : [124, 125]
        return Response.json({ errorcode: 0, data: { hitCount: 4, oppHits: ids.map(id => ({ id, title: "Notice", oppStatus: "posted" })) } })
      }
      const detail = raw(), id = request.opportunityId
      details.push(id)
      return Response.json({ ...detail, data: { ...detail.data, id, synopsis: { ...detail.data.synopsis, opportunityId: id,
        ...(id === 123 ? { responseDateStr: "2026-10-01-00-00-00" } : {}) } } })
    }
    const result = await discoverOfficialOpportunities({ keyword: "community", limit: 2, observedAt: now, fetchImpl })
    expect(offsets).toEqual([0, 2])
    expect(details).toEqual([123, 124, 125])
    expect(result.notices.map(notice => notice.externalId)).toEqual(["124", "125"])
    expect(result).toMatchObject({ checked: 3, rejected: 2, unavailable: 0 })
  })
  it("reports a partial search when its three-page budget is exhausted", async () => {
    const offsets: number[] = []
    const fetchImpl: typeof fetch = async (_url, init) => {
      offsets.push(JSON.parse(String(init?.body)).startRecordNum)
      return Response.json({ errorcode: 0, data: { hitCount: 30, oppHits: [null, null] } })
    }
    const result = await discoverOfficialOpportunities({ keyword: "community", limit: 2, observedAt: now, fetchImpl })
    expect(offsets).toEqual([0, 2, 4])
    expect(result).toMatchObject({ incomplete: true, unavailable: 6, notices: [] })
  })
  it("excludes an expired forecast using its official estimated deadline", async () => {
    const value=raw()
    const forecast={opportunityId:123,estApplicationResponseDateStr:"2026-10-20-00-00-00",estApplicationResponseDate:"Oct 20, 2026"}
    const detail={...value,data:{...value.data,docType:"forecast",ost:"forecasted",forecast}}
    const fetchImpl:typeof fetch=async url=>String(url).endsWith("search2")
      ?Response.json({errorcode:0,data:{oppHits:[{id:"123",title:"Forecast",oppStatus:"forecasted"}]}})
      :Response.json(detail)
    const result=await discoverOfficialOpportunities({keyword:"community",observedAt:now,fetchImpl})
    expect(result).toMatchObject({notices:[],checked:1,rejected:1,unavailable:0})
    expect(matchOpportunity(normalizeGrantsGovDetail(detail,"123",now),need(),now).active).toBe(false)
  })
})
