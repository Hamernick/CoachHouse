import { createHash } from "node:crypto"
import { expect, vi } from "vitest"
import {
  changeFundingApplicationFile, downloadFundingApplicationFile, findResourceOpportunityMatches,
  getFundingApplicationBudget, getFundingApplicationFiles, prepareResourceOpportunityApplication,
  updateFundingApplicationBudget, updateResourceOpportunityMatch,
} from "@/features/workspace-finance/matching-actions"
import type { OfficialOpportunityNotice, ResourceMatchTarget } from "@/features/workspace-finance/matching-types"
import * as discovery from "@/features/workspace-finance/server/opportunity-discovery"
import { readParticleGraph } from "@/features/workspace-particles"
import { saveManagedDocumentPptxVersion } from "@/features/workspace-ai/managed-document-actions"
import { grantDocumentFixtureClient } from "./managed-grant-document-profile"
import { worksheetFixtureOrg as org, worksheetFixtureSql as sql } from "./managed-worksheet-http"

// Add the signed notification INSERT performed after native application creation
// to the existing local SELECT/RPC transport. The database applies its RLS.
export function grantApplicationMemberClient(viewer: string) {
  if (viewer !== org) throw Error("Unexpected signed fixture actor")
  const client = grantDocumentFixtureClient(viewer)
  return { ...client, from(table: string) {
    if (table !== "notifications") return client.from(table)
    return { async insert(payload: Record<string, unknown>) {
      if (payload.user_id !== viewer || payload.actor_id !== viewer || payload.type !== "roadmap_section_added")
        throw Error("Unexpected application notification")
      const encoded = JSON.stringify(payload).replaceAll("'", "''")
      sql(`set role authenticated; set request.jwt.claim.sub='${viewer}'; set request.jwt.claim.role='authenticated';
        insert into public.notifications (user_id,title,description,href,tone,type,org_id,actor_id,metadata)
        select user_id,title,description,href,tone,type,org_id,actor_id,metadata
        from jsonb_populate_record(null::public.notifications,'${encoded}'::jsonb);`)
      return { error: null }
    } }
  } }
}

function requireValue<T>(result: T | { error: string }): T {
  if (result && typeof result === "object" && "error" in result) throw Error(String(result.error))
  return result as T
}

export async function qualifyGrantApplicationBudget(planId: string, notice: OfficialOpportunityNotice) {
  const board = sql(`select state->'particleGraph' from public.organization_workspace_boards where org_id='${org}'`)
  const graph = readParticleGraph(JSON.parse(board), org)
  if (!graph.ok) throw Error("Saved grant plan is unavailable")
  const objective = graph.value.particles.find(p => p.type === "objective" &&
    p.data.planning?.proposals.some(proposal => proposal.researchRunId === planId))
  const proposal = objective?.type === "objective" && objective.data.planning?.proposals.find(p => p.researchRunId === planId)
  if (!proposal) throw Error("Saved grant proposal is unavailable")
  const activity = graph.value.particles.find(p => proposal.particleIds.includes(p.id) &&
    p.type === "activity" && p.title === "Prepare the application for " + notice.title)
  if (!activity) throw Error("The grant application activity was not saved")
  expect(activity.description).toContain(notice.originalUrl)
  const target = { organizationId: org, resourceId: activity.id, resourceRevision: activity.revision }
  const search = vi.spyOn(discovery, "discoverOfficialOpportunities").mockImplementation(async ({ keyword }) => {
    expect(keyword).toBe(notice.title)
    return { provider: "grants_gov", observedAt: notice.verifiedAt, notices: [notice], checked: 1, rejected: 0, unavailable: 0 }
  })
  const details = vi.spyOn(discovery, "fetchOfficialOpportunity").mockImplementation(async id => {
    expect(id).toBe(notice.externalId)
    return notice
  })
  try {
    const found = requireValue(await findResourceOpportunityMatches({ target, keyword: notice.title, need: {
      resourceId: activity.id, resourceRevision: activity.revision, currency: "USD", requestedCents: null, period: null,
      eligibleUnfundedCost: { state: "unknown" }, matchingFunds: { state: "unknown" },
      restrictedCosts: "unknown", overlap: "unknown", eligibilityReview: "unknown", applicantTypeCode: null,
    } }))
    const match = found.matches.find(item => item.notice.externalId === notice.externalId)
    if (!match || match.status !== "new" || match.opportunityId) throw Error("Expected a newly discovered match")
    const saved = requireValue(await updateResourceOpportunityMatch({ target, id: match.id, updatedAt: match.updatedAt, action: "save" }))
    const selected = saved.matches.find(item => item.id === match.id)
    if (selected?.status !== "saved" || !selected.opportunityId) throw Error("Opportunity was not saved")
    const application = requireValue(await prepareResourceOpportunityApplication({ target, id: match.id, updatedAt: selected.updatedAt }))
    expect(application.document?.id).toBe("application-" + match.id)
    const scope = { target, matchId: match.id }
    const before = requireValue(await getFundingApplicationBudget(scope)).draft
    expect(before.budget.requestedCents).toBeNull()
    const budget = { ...before.budget, requestedCents: 30001,
      eligibleUnfundedCost: { state: "known", cents: 50015 }, matchingFunds: { state: "known", cents: 20014 } }
    const savedBudget = requireValue(await updateFundingApplicationBudget({ ...scope, updatedAt: before.budgetSource.updatedAt, budget }))
    expect(savedBudget.reviewRequired).toBe(false)
    const reopened = requireValue(await getFundingApplicationBudget(scope)).draft
    expect(reopened).toMatchObject({ applicationSectionId: application.document?.id, opportunityId: selected.opportunityId,
      budget, eligibleUnfundedCostMinusProposedRequestCents: 20014,
      budgetSource: { matchId: match.id, resourceId: activity.id, resourceRevision: activity.revision, review: { actorId: org } },
      notice: { externalId: notice.externalId, url: notice.originalUrl, sourceRevision: notice.sourceRevision, verifiedAt: notice.verifiedAt },
    })
    expect(reopened).toEqual(savedBudget.draft)
    return scope
  } finally {
    details.mockRestore()
    search.mockRestore()
  }
}

export async function qualifyGrantApplicationPresentation(
  application: { target: ResourceMatchTarget; matchId: string },
  document: { organizationId: string; canvasId: null; runId: string },
  exportRevision: string
) {
  const saved = requireValue(await saveManagedDocumentPptxVersion({ ...document, expectedSourceRevision: exportRevision }))
  const { fileId, versionId, sha256 } = saved.version
  const selected = { ...application, fileId, versionId }
  const choices = requireValue(await getFundingApplicationFiles(application, "choices"))
  expect(choices.files).toContainEqual(expect.objectContaining({ fileId, versionId, sha256, format: "pptx" }))
  requireValue(await changeFundingApplicationFile(selected, "attach"))
  const reopened = requireValue(await getFundingApplicationFiles(application, "list"))
  expect(reopened.files).toContainEqual(expect.objectContaining({ fileId, versionId, sha256, format: "pptx" }))
  const download = requireValue(await downloadFundingApplicationFile(selected))
  expect(createHash("sha256").update(Buffer.from(download.bytes)).digest("hex")).toBe(sha256)
  expect(Buffer.from(download.bytes).subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]))
}
