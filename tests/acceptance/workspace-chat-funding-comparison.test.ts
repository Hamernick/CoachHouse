import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { graph, ID, particle, WORKSPACE } from "./fixtures/particle-fixtures"
import { need, notice, now } from "./fixtures/opportunity-match-fixtures"
import { matchOpportunity } from "@/features/workspace-finance/lib/opportunity-matching"
import { noticeFingerprint } from "@/features/workspace-finance/server/match-review"

const mocks = vi.hoisted(() => ({
  actor: vi.fn(), view: vi.fn(), manage: vi.fn(), projection: vi.fn(), canvases: vi.fn(),
  audience: vi.fn(), rpc: vi.fn(), detail: vi.fn(),
}))
vi.mock("@/lib/auth/request-context", () => ({ resolveAuthenticatedAppContext: mocks.actor }))
vi.mock("@/lib/workspace/workspace-finance-access", () => ({
  canViewWorkspaceFinance: mocks.view, canManageWorkspaceFinance: mocks.manage,
}))
vi.mock("@/lib/organization/particle-board-read", () => ({ readWorkspaceBoardForProjection: mocks.projection }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: mocks.rpc }) }))
vi.mock("@/features/workspace-management", () => ({ allWorkspaceStates: mocks.canvases }))
vi.mock("@/features/workspace-particles/server", () => ({ projectParticleGraphAudience: mocks.audience }))
vi.mock("@/features/workspace-finance/server/opportunity-discovery", () => ({
  discoverOfficialOpportunities: vi.fn(),
  fetchOfficialOpportunity: mocks.detail,
}))

import { readChatFundingComparison, refreshChatFundingComparison } from "@/features/workspace-finance/chat-funding-actions"

const canvasId = ID(20)
const actorId = ID(88)
const target = { organizationId: WORKSPACE, resourceId: ID(1), resourceRevision: 0 }
const scope = { target, canvasId }
const checkedBefore = "2026-10-15T12:00:00.000Z"
const rowRevision = "2026-10-25T09:00:00.123456+00:00"

function savedMatch(id: number) {
  const originalUrl = `https://www.grants.gov/search-results-detail/${id}`
  const baseline = notice()
  const official = {
    ...baseline, externalId: String(id), originalUrl, discoveredAt: checkedBefore,
    evidence: baseline.evidence.map(item => ({ ...item, url: originalUrl })),
  }
  const funding = { ...need(), resourceRevision: 0,
    review: { actorId, reviewedAt: now, noticeFingerprint: noticeFingerprint(official) } }
  return {
    id: ID(id), updated_at: rowRevision, resource_revision: 0, notice: official, need: funding,
    assessment: matchOpportunity(official, funding, now), status: "saved", opportunity_id: ID(id + 30),
  }
}

const loaded = (...matches: ReturnType<typeof savedMatch>[]) => ({ data: { matches, opportunity: null }, error: null })

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date(now))
  mocks.actor.mockResolvedValue({ activeOrg: { orgId: WORKSPACE, role: "board" }, user: { id: actorId }, supabase: {} })
  mocks.view.mockResolvedValue(true)
  mocks.manage.mockResolvedValue(true)
  mocks.projection.mockResolvedValue({ data: { state: {} }, error: null })
  mocks.canvases.mockReturnValue([{ id: canvasId, state: { particleGraph: graph([particle(1, "activity")]) } }])
  mocks.audience.mockImplementation(async value => value)
  mocks.rpc.mockResolvedValue(loaded(savedMatch(10), savedMatch(11)))
})

afterEach(() => vi.useRealTimers())

describe("authorized chat funding comparison", () => {
  it("returns saved records and their actual evidence state with viewer access", async () => {
    mocks.manage.mockResolvedValueOnce(false)
    const old = savedMatch(10)
    old.notice.verifiedAt = checkedBefore
    old.notice.evidence = []
    mocks.rpc.mockResolvedValueOnce(loaded(old, { ...savedMatch(11), status: "dismissed" }, { ...savedMatch(12), status: "new" }))

    const result = await readChatFundingComparison(scope)
    expect(result).toMatchObject({
      canDecide: false,
      matches: [{
        id: old.id, notice: { verifiedAt: checkedBefore, originalUrl: old.notice.originalUrl, evidence: [] },
        assessment: { active: false, fit: "needs_review", criteria: expect.arrayContaining([
          expect.objectContaining({ id: "freshness", outcome: "unknown" }),
          expect.objectContaining({ id: "applicant", outcome: "unknown" }),
        ]) },
      }],
    })
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("manage_resource_opportunity_matches", expect.objectContaining({
      p_action: "list", p_actor_id: actorId, p_org_id: WORKSPACE, p_resource_id: ID(1), p_canvas_id: canvasId, p_revision: 0,
    }))
    expect(mocks.detail).not.toHaveBeenCalled()
  })

  it("withholds foreign, stale, audience-revoked and source-revoked comparisons", async () => {
    expect(await readChatFundingComparison({ ...scope, canvasId: ID(90) })).toHaveProperty("error")
    expect(await readChatFundingComparison({ ...scope, target: { ...target, organizationId: ID(90) } })).toHaveProperty("error")
    expect(await readChatFundingComparison({ ...scope, target: { ...target, resourceRevision: 1 } })).toHaveProperty("error")
    mocks.audience.mockResolvedValueOnce(graph([]))
    expect(await readChatFundingComparison(scope)).toHaveProperty("error")
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } })
    expect(await readChatFundingComparison(scope)).toEqual({ error: "Opportunity matches could not be saved or loaded." })
    expect(mocks.detail).not.toHaveBeenCalled()
  })

  it("refreshes only the selected saved listings and invalidates amended eligibility", async () => {
    const first = savedMatch(10), second = savedMatch(11)
    const withdrawn = { ...first.notice, status: "withdrawn" as const, eligibilityText: "", evidence: [] }
    mocks.detail.mockResolvedValueOnce(withdrawn).mockResolvedValueOnce(second.notice)
    mocks.rpc.mockResolvedValueOnce(loaded(first, second, savedMatch(12))).mockImplementationOnce(async (_rpc, args) => (
      loaded(...args.p_payload.map((update: { notice: typeof withdrawn; need: typeof first.need }) => ({
        ...savedMatch(Number(update.notice.externalId)), ...update,
      })), savedMatch(12))
    ))

    const result = await refreshChatFundingComparison({ ...scope, matchIds: [first.id, second.id] })
    expect(mocks.detail.mock.calls).toEqual([["10"], ["11"]])
    expect(mocks.rpc.mock.calls[1][1]).toMatchObject({
      p_action: "put", p_payload: [
        { expectedUpdatedAt: rowRevision, notice: { discoveredAt: checkedBefore, status: "withdrawn" },
          need: { eligibilityReview: "unknown" } },
        { expectedUpdatedAt: rowRevision, notice: { discoveredAt: checkedBefore }, need: { eligibilityReview: "confirmed" } },
      ],
    })
    expect(result).toMatchObject({ canDecide: true, matches: [
      { id: first.id, notice: { status: "withdrawn" }, assessment: { active: false } },
      { id: second.id }, { id: ID(12) },
    ] })
  })

  it("rejects a duplicate selection, viewers, and stale or unsaved rows before discovery", async () => {
    const selected = savedMatch(10)
    expect(await refreshChatFundingComparison({ ...scope, matchIds: [selected.id, selected.id] })).toHaveProperty("error")
    mocks.manage.mockResolvedValueOnce(false)
    expect(await refreshChatFundingComparison({ ...scope, matchIds: [selected.id] })).toHaveProperty("error")
    mocks.rpc.mockResolvedValueOnce(loaded({ ...selected, status: "new" }))
    expect(await refreshChatFundingComparison({ ...scope, matchIds: [selected.id] })).toHaveProperty("error")
    mocks.rpc.mockResolvedValueOnce(loaded({ ...selected, resource_revision: 1 }))
    expect(await refreshChatFundingComparison({ ...scope, matchIds: [selected.id] })).toHaveProperty("error")
    expect(mocks.detail).not.toHaveBeenCalled()
  })

  it.each(["42501", "40001"])("fails closed after a refresh encounters %s on current authority or revision", async code => {
    const selected = savedMatch(10)
    mocks.detail.mockResolvedValueOnce(selected.notice)
    mocks.rpc.mockResolvedValueOnce(loaded(selected)).mockResolvedValueOnce({ data: null, error: { code } })
    expect(await refreshChatFundingComparison({ ...scope, matchIds: [selected.id] })).toHaveProperty("error")
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
  })

  it("does not partially publish when a source cannot be verified", async () => {
    const first = savedMatch(10), second = savedMatch(11)
    mocks.rpc.mockResolvedValueOnce(loaded(first, second))
    mocks.detail.mockResolvedValueOnce(first.notice).mockRejectedValueOnce(new Error("Source unavailable."))
    expect(await refreshChatFundingComparison({ ...scope, matchIds: [first.id, second.id] })).toEqual({ error: "Source unavailable." })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })
})
