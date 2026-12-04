import { beforeEach, describe, expect, it, vi } from "vitest"
import { updateRoadmapSection } from "@/lib/roadmap/mutations"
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

  it("saves a presentation as editable slide headings and exports the current native paragraphs", async () => {
    const deck = { kind: "presentation_draft", title: "Spring fundraiser",
      body: "Goal <2027>\nRaise $25,000.\n\nOutreach\nCall alumni.\n\nDecision\nApprove 100 places." }
    mocks.run.mockResolvedValue({ status: "succeeded", result: { ...result, summary: JSON.stringify(deck) } })
    await saveManagedDocument(scope)
    const saved = mocks.save.mock.calls[0][0]
    expect(saved.content).toContain("<h2>Goal &lt;2027&gt;</h2>")
    const content = saved.content.replace("Call alumni.", "Manual note: contact alumni in May.")
    mocks.profile.mockResolvedValue({ data: { profile: { roadmap: { sections: [{
      id, title: deck.title, slug: "spring-fundraiser", content, lastUpdated: "2026-12-03T12:00:00Z",
    }] } } }, error: null })
    const preview = await exportManagedDocument(scope, "pptx")
    if ("error" in preview) throw Error(preview.error)
    expect(preview.slides.map(slide => slide.heading)).toEqual([deck.title, "Goal <2027>", "Outreach", "Decision"])
    expect(preview.slides[2].lines.join(" ")).toContain("contact alumni in May.")
    expect(preview.slides[3].lines).toContain("Approve 100 places.")
    expect(preview.filename).toMatch(/\.pptx$/)
  })

  it("passes the full social post to the private document writer", async () => {
    const body = "Join us Friday at noon. ".repeat(20).trim()
    const post = { kind: "short_social_draft", title: "Volunteer call", body }
    mocks.run.mockResolvedValue({ status: "succeeded", result: { ...result, summary: JSON.stringify(post) } })
    mocks.save.mockResolvedValue({ section: { id, title: post.title } })
    expect(await saveManagedDocument(scope)).toEqual({ document: { id, title: post.title } })
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ content: `<p>${body}</p>`, isPublic: false }))
  })

  it.each([undefined, "starter_template"])("saves a reviewed email with origin %s under its original run", async origin => {
    const email = { ...(origin ? { origin } : {}), kind: "email_draft", subject: "Volunteer shifts", body: "Meet at noon.\n\nBring <gloves>." }
    mocks.run.mockResolvedValue({ status: "succeeded", result: { ...result, summary: JSON.stringify(email) } })
    mocks.save.mockResolvedValue({ section: { id, title: email.subject } })
    expect(await readManagedDocument(scope)).toEqual({ document: null })
    expect(mocks.save).not.toHaveBeenCalled()
    expect(await saveManagedDocument(scope)).toEqual({ document: { id, title: email.subject } })
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      sectionId: id, title: email.subject, content: "<p>Meet at noon.</p><p>Bring &lt;gloves&gt;.</p>",
      isPublic: false, createOnly: true, expectedUserId: userId, expectedOrganizationId: organizationId,
    }))
  })

  it("saves reviewed email edits as a private email and rejects edits for other output kinds", async () => {
    const edit = { subject: "Revised subject", body: "Updated <body>." }
    expect(await saveManagedDocument(scope, edit)).toHaveProperty("error")
    const email = { kind: "email_draft", subject: "Original subject", body: "Original body." }
    mocks.run.mockResolvedValue({ status: "succeeded", result: { ...result, summary: JSON.stringify(email) } })
    expect(await saveManagedDocument(scope, { ...edit, subject: "A\nB" })).toHaveProperty("error")
    expect(mocks.save).not.toHaveBeenCalled()
    const content = "<p>Updated &lt;body&gt;.</p>"
    mocks.save.mockResolvedValueOnce({ section: { id, title: edit.subject, content } })
    expect(await saveManagedDocument(scope, edit)).toEqual({ document: { id, title: edit.subject, emailHtml: content } })
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ particleKind: "email", isPublic: false, createOnly: true, content }))
    expect(await saveManagedDocument(scope, edit)).toHaveProperty("error")
  })

  it("preserves draft recipients through private creation, subsequent document edits and reopening", async () => {
    const recipients = { from: "Coach House", to: "Volunteer team", cc: "", bcc: "review@example.org" }
    const email = { kind: "email_draft", subject: "Volunteer shifts", body: "Meet at noon." }
    mocks.run.mockResolvedValue({ status: "succeeded", result: { ...result, summary: JSON.stringify(email) } })
    const edit = { subject: email.subject, body: email.body, recipients }
    const stored = updateRoadmapSection({}, id, { particleKind: "email", emailRecipients: recipients,
      title: email.subject, content: "<p>Meet at noon.</p>", isPublic: false })
    mocks.save.mockResolvedValue({ section: stored.section })
    expect(await saveManagedDocument(scope, edit)).toMatchObject({ document: { emailRecipients: recipients } })
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ emailRecipients: recipients, isPublic: false }))
    const revised = updateRoadmapSection(stored.nextProfile, id, { content: "<p>Meet at three.</p>" })
    mocks.profile.mockResolvedValue({ data: { profile: revised.nextProfile }, error: null })
    expect(await readManagedDocument(scope)).toEqual({ document: { id, title: email.subject, emailHtml: "<p>Meet at three.</p>", emailRecipients: recipients } })
    expect(await saveManagedDocument(scope, { ...edit, recipients: { ...recipients, bcc: "other@example.org" } })).toHaveProperty("error")
    expect(await saveManagedDocument(scope, { ...edit, recipients: { ...recipients, to: "first\nsecond" } })).toHaveProperty("error")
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

  it("exports current saved text across PDF pages and rechecks access for every export", async () => {
    const first = "Café — “Budget” &lt;literal&gt;."
    const longToken = "W".repeat(180)
    const content = "<p>Café — “Budget” &amp;lt;literal&amp;gt;.</p>" +
      "<p>" + longToken + "</p>" + "<p>Saved line.</p>".repeat(65) + "<p>Edited ending.</p><script>unsafe()</script>"
    const latest = { id, slug: "volunteer-briefing", title: "Current title", content }
    mocks.profile.mockResolvedValue({ data: { profile: { roadmap: { sections: [latest] } } }, error: null })
    const result = await exportManagedDocument(scope, "pdf")
    if ("error" in result) throw new Error(result.error)
    expect(result.filename).toBe("volunteer-briefing.pdf")
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs")
    const loading = getDocument({ data: result.bytes, useSystemFonts: true })
    const document = await loading.promise
    try {
      expect(document.numPages).toBeGreaterThan(1)
      const lines: string[] = []
      for (let n = 1; n <= document.numPages; n += 1) {
        const page = await document.getPage(n)
        const text = await page.getTextContent()
        for (const item of text.items) {
          if (!("str" in item) || !item.str) continue
          lines.push(item.str)
          expect(item.transform[4] + item.width).toBeLessThanOrEqual(page.view[2] - 53)
        }
      }
      expect(lines[0]).toBe(latest.title)
      expect(lines).toContain(first)
      expect(lines.filter(line => /^W+$/.test(line)).join("")).toBe(longToken)
      expect(lines.filter(line => line === "Saved line.")).toHaveLength(65)
      expect(lines.at(-1)).toBe("Edited ending.")
      expect(lines.join(" ")).not.toMatch(/unsafe|Bring gloves/)
    } finally { await loading.destroy() }
    mocks.filter.mockResolvedValue([])
    expect(await exportManagedDocument(scope, "pdf")).toHaveProperty("error")
  })

  it.each(["<p>東京</p>", '<p><img src="https://example.org/private.png"></p>'])(
    "returns an unsupported export instead of omitting source content", async content => {
      const latest = { id, slug: "volunteer-briefing", title: "Current title", content }
      mocks.profile.mockResolvedValue({ data: { profile: { roadmap: { sections: [latest] } } }, error: null })
      expect(await exportManagedDocument(scope, "pdf")).toMatchObject({ error: expect.stringMatching(/HTML/) })
    })

})
