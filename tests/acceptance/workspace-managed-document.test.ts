import { beforeEach, describe, expect, it, vi } from "vitest"
import { readManagedDocument, saveManagedDocument, exportManagedDocument } from "@/features/workspace-ai/managed-document-actions"

const mocks = vi.hoisted(() => ({
  authenticate: vi.fn(), run: vi.fn(), save: vi.fn(), access: vi.fn(), profile: vi.fn(), filter: vi.fn(),
}))
vi.mock("@/lib/auth/request-context", () => ({ resolveAuthenticatedAppContext: mocks.authenticate }))
vi.mock("@/features/workspace-ai/server/research-run", () => ({ readResearchRun: mocks.run }))
vi.mock("@/actions/roadmap", () => ({ saveRoadmapSectionAction: mocks.save }))
vi.mock("@/lib/organization/document-capabilities", () => ({ resolveDocumentCapabilities: mocks.access }))
vi.mock("@/lib/organization/profile-read", () => ({ readOrganizationProfileForProjection: mocks.profile }))
vi.mock("@/lib/organization/document-ai-copies", () => ({ filterAiDocumentCopies: mocks.filter }))

const organizationId = "00000000-0000-4000-8000-000000000001"
const userId = "00000000-0000-4000-8000-000000000002"
const runId = "00000000-0000-4000-8000-000000000003"
const canvasId = "00000000-0000-4000-8000-000000000004"
const scope = { organizationId, canvasId, runId }
const id = "chat-document-" + runId
const draft = { kind: "document_draft", title: "Volunteer briefing", body: "Untrusted <img src='unsafe'>\n\nBring gloves." }
const result = { responseKind: "answer", summary: JSON.stringify(draft), sources: [] }

beforeEach(() => {
  vi.resetAllMocks()
  mocks.authenticate.mockResolvedValue({ activeOrg: { orgId: organizationId }, user: { id: userId }, supabase: {} })
  mocks.run.mockResolvedValue({ status: "succeeded", result })
  mocks.save.mockResolvedValue({ section: { id, title: draft.title } })
  mocks.access.mockResolvedValue({ access: { orgId: organizationId, supabase: {} } })
  mocks.filter.mockImplementation(async sections => sections)
  mocks.profile.mockResolvedValue({ data: { profile: { roadmap: { sections: [] } } }, error: null })
})

describe("saving a managed chat document", () => {
  it("saves the canonical draft only on explicit Save and retries under the same document ID", async () => {
    expect(await readManagedDocument(scope)).toEqual({ document: null })
    expect(mocks.save).not.toHaveBeenCalled()
    expect(await saveManagedDocument(scope)).toEqual({ document: { id, title: draft.title } })
    mocks.save.mockResolvedValueOnce({ section: { id, title: "Edited briefing" } })
    expect(await saveManagedDocument(scope)).toEqual({ document: { id, title: "Edited briefing" } })
    expect(mocks.run).toHaveBeenCalledWith(runId, { mode: "new_objective", revision: 0, organizationId, canvasId }, { requireManagedChat: true })
    expect(mocks.save).toHaveBeenCalledTimes(2)
    for (const args of mocks.save.mock.calls) expect(args[0]).toEqual({
      createOnly: true, expectedUserId: userId, expectedOrganizationId: organizationId, expectedLastUpdated: null,
      sectionId: id, isPublic: false, status: "in_progress", title: draft.title,
      content: "<p>Untrusted &lt;img src=&#39;unsafe&#39;&gt;</p><p>Bring gloves.</p>",
    })
  })

  it("denies foreign workspaces, stale access, unsaved output, tampering and separately scoped sources", async () => {
    expect(await saveManagedDocument({ ...scope, organizationId: userId })).toHaveProperty("error")
    expect(mocks.run).not.toHaveBeenCalled()
    expect(await saveManagedDocument({ ...scope, body: "Client-originated content" })).toHaveProperty("error")
    mocks.run.mockRejectedValueOnce(new Error("Canvas access revoked"))
    expect(await saveManagedDocument(scope)).toHaveProperty("error")
    mocks.run.mockResolvedValueOnce({ status: "running", result })
    expect(await saveManagedDocument(scope)).toHaveProperty("error")
    mocks.run.mockResolvedValueOnce({ status: "succeeded", result: { ...result, sources: [{ id: "native" }] } })
    expect(await saveManagedDocument(scope)).toHaveProperty("error")
    expect(mocks.save).not.toHaveBeenCalled()
  })

  it("exports the latest permitted saved body and denies a revoked source", async () => {
    const latest = { id, slug: "volunteer-briefing", title: "Latest briefing", content: "<p>Manually revised.</p><script>alert('unsafe')</script>" }
    mocks.profile.mockResolvedValue({ data: { profile: { roadmap: { sections: [latest] } } }, error: null })
    expect(await readManagedDocument(scope)).toEqual({ document: { id, title: latest.title } })
    const exported = await exportManagedDocument(scope)
    expect(exported).toHaveProperty("filename", "volunteer-briefing.html")
    expect(exported).toHaveProperty("content", expect.stringContaining("<p>Manually revised.</p>"))
    expect(exported).toHaveProperty("content", expect.not.stringContaining("<script>"))
    mocks.filter.mockResolvedValue([])
    expect(await readManagedDocument(scope)).toHaveProperty("error")
    expect(await exportManagedDocument(scope)).toHaveProperty("error")
    expect(mocks.save).not.toHaveBeenCalled()
  })
})
