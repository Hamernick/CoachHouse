import "server-only"
import { z } from "zod"
import { buildGrantsGovSearchRequest, GRANTS_GOV_SEARCH_ENDPOINT, mapGrantsGovSearchResponse } from "../lib/grants-gov"
import { GRANTS_GOV_DETAIL_ENDPOINT, normalizeGrantsGovDetail } from "../lib/grants-gov-detail"
import type { OfficialOpportunityNotice } from "../matching-types"

const MAX_BYTES = 512 * 1024
export async function fetchOfficialOpportunity(externalId:string, fetchImpl:typeof fetch=fetch, observedAt=new Date().toISOString()) {
  if (!/^\d{1,12}$/.test(externalId)) throw new Error("Invalid opportunity ID.")
  return normalizeGrantsGovDetail(await postOfficial(GRANTS_GOV_DETAIL_ENDPOINT,{opportunityId:Number(externalId)},fetchImpl,AbortSignal.timeout(10000)),externalId,observedAt)
}
async function postOfficial(endpoint: string, body: unknown, fetchImpl: typeof fetch, signal: AbortSignal) {
  const response = await fetchImpl(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store", credentials: "omit", redirect: "error", signal })
  if (!response.ok) { await response.body?.cancel(); throw new Error("The official opportunity source is unavailable.") }
  if (Number(response.headers.get("content-length")) > MAX_BYTES) { await response.body?.cancel(); throw new Error("Official response exceeds the size limit.") }
  const reader = response.body?.getReader()
  if (!reader) throw new Error("Official response is empty.")
  const decoder = new TextDecoder(), chunks: string[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_BYTES) { await reader.cancel(); throw new Error("Official response exceeds the size limit.") }
      chunks.push(decoder.decode(value, { stream: true }))
    }
  } finally { reader.releaseLock() }
  return JSON.parse(chunks.join("") + decoder.decode()) as unknown
}

/** On-demand public discovery reuses the registered Grants.gov search adapter; no DB writes. */
export async function discoverOfficialOpportunities({ keyword, limit = 3, publishedWithinDays, fetchImpl = fetch, observedAt = new Date().toISOString() }: {
  keyword: string; limit?: number; publishedWithinDays?: 7; fetchImpl?: typeof fetch; observedAt?: string;
}) {
  z.number().int().min(1).max(5).parse(limit)
  z.iso.datetime().parse(observedAt)
  z.literal(7).optional().parse(publishedWithinDays)
  const throughDate = observedAt.slice(0, 10)
  const fromDate = new Date(Date.parse(`${throughDate}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10)
  const request = buildGrantsGovSearchRequest({ keyword, rows: limit })
  if (!request) throw new Error("The Grants.gov search is invalid.")
  const signal = AbortSignal.timeout(15_000)
  const notices: OfficialOpportunityNotice[] = []
  const seen = new Set<string>()
  const pageSchema = z.object({ data: z.object({
    oppHits: z.array(z.unknown()).max(limit),
    hitCount: z.union([z.number().int().nonnegative(), z.string().regex(/^\d+$/).transform(Number)]).optional().catch(undefined),
  }) })
  let rejected = 0, unavailable = 0, publicationExcluded = 0, publicationUnknown = 0
  let offset = 0, moreCandidates = true
  // Bound the entire search to three pages under the original deadline. Count
  // raw hits for the offset, even when their detail is closed or unavailable.
  for (let page = 0; page < 3 && moreCandidates && notices.length < limit; page++) {
    const response = await postOfficial(GRANTS_GOV_SEARCH_ENDPOINT, { ...request, startRecordNum: offset }, fetchImpl, signal)
      .catch(error => { if (page === 0) throw error; return null })
    const parsed = pageSchema.safeParse(response)
    const search = mapGrantsGovSearchResponse(response)
    if (!parsed.success || !search) {
      if (page === 0) throw new Error("The official search response is invalid.")
      break
    }
    const { oppHits, hitCount } = parsed.data.data
    const validIds = search.flatMap(hit => typeof hit.externalId === "string" && /^\d{1,12}$/.test(hit.externalId) ? [hit.externalId] : [])
    const ids = [...new Set(validIds)].filter(id => !seen.has(id))
    for (const id of ids) seen.add(id)
    rejected += validIds.length - ids.length
    unavailable += oppHits.length - validIds.length
    offset += oppHits.length
    moreCandidates = oppHits.length > 0 && (hitCount === undefined ? oppHits.length === limit : offset < hitCount)
    const results = await Promise.allSettled(ids.map(async id =>
      normalizeGrantsGovDetail(await postOfficial(GRANTS_GOV_DETAIL_ENDPOINT, { opportunityId: Number(id) }, fetchImpl, signal), id, observedAt)
    ))
    for (const result of results) {
      if (result.status === "rejected") { unavailable++; continue }
      const notice = result.value
      // A date-only deadline has no promised cutoff time. Exclude it only after that date ended worldwide.
      const expired = notice.deadlineDate !== null && Date.parse(`${notice.deadlineDate}T00:00:00Z`) + 36 * 60 * 60 * 1000 < Date.parse(observedAt)
      if (!["posted", "forecasted"].includes(notice.status) || expired) { rejected++; continue }
      if (publishedWithinDays) {
        const published = notice.postedDate
        const evidenced = published !== null && notice.evidence.some(item => item.field === "postedDate" && item.url === notice.originalUrl && item.verifiedAt === notice.verifiedAt)
        if (!evidenced || published === null || published > throughDate) { publicationUnknown++; continue }
        if (published < fromDate) { publicationExcluded++; continue }
      }
      if (notices.length < limit) notices.push(notice)
    }
  }
  return { provider: "grants_gov" as const, observedAt, notices, checked: seen.size, rejected, unavailable,
    ...(moreCandidates && notices.length < limit && { incomplete: true }),
    ...(publishedWithinDays ? { publication: { fromDate, throughDate, excluded: publicationExcluded, unknown: publicationUnknown } } : {}) }
}
