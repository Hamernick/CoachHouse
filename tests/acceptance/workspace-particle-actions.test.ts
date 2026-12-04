import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Json } from "@/lib/supabase"
import type { WorkspaceBoardState } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-types"
import { buildDefaultBoardState } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-layout"
import {
  batch,
  graph,
  ID,
  NOW,
  particle,
  WORKSPACE,
} from "./fixtures/particle-fixtures"
import { buildParticlePreset, DEFAULT_PRESET_FIELDS, PARTICLE_PRESETS } from "@/features/workspace-particles/lib/particle-presets"
import { createLibraryDocumentParticle } from "@/features/workspace-particles/lib/particle-library-document"
import type { Particle, ParticleGraph } from "@/features/workspace-particles/types"
import type { ParticleDocumentSource } from "@/features/workspace-particles/lib/particle-library-document"
import { moduleNotesParticle } from "@/features/workspace-particles/lib/particle-notes"
import { particleSchema } from "@/features/workspace-particles/lib/particle-schema"

import { updateRoadmapSection } from "@/lib/roadmap"
import { documentParticleReference } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-particle-reference"
import { buildLibraryItems } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import { buildRoadmapRows } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-documents-index-row-builders"

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  teamAuth: vi.fn(),
  activeTeamOrg: vi.fn(),
  canEdit: vi.fn(),
  persist: vi.fn(),
  admin: vi.fn(),
  rpc: vi.fn(),
  revalidate: vi.fn(),
  read: vi.fn(),
  calendarAccess: vi.fn(),
  files: vi.fn(),
  drive: vi.fn(),
  profile: vi.fn(),
  modules: vi.fn(),
  team: vi.fn(),
  invites: vi.fn(),
  teamProfiles: vi.fn(),
  from: vi.fn(),
  eq: vi.fn(),
  is: vi.fn(),
  in: vi.fn(),
}))
vi.mock(
  "@/app/(dashboard)/my-organization/_lib/workspace-actions-support",
  () => ({ resolveActor: mocks.actor, canEditWorkspaceLayout: mocks.canEdit })
)
vi.mock(
  "@/app/(dashboard)/my-organization/_lib/workspace-board-state-write",
  () => ({ persistWorkspaceBoardState: mocks.persist })
)
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: mocks.admin,
}))
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: mocks.teamAuth } }) }))
vi.mock("@/lib/organization/active-org", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/organization/active-org")>(), resolveActiveOrganization: mocks.activeTeamOrg }))
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }))
vi.mock("@/actions/roadmap-calendar-helpers", () => ({ resolveCalendarAccess: mocks.calendarAccess }))
import {
  applyWorkspaceParticleBatchAction,
  loadWorkspaceParticleGraphAction,
} from "@/app/(dashboard)/my-organization/_lib/workspace-particle-actions"

const request = batch(100, [
  { kind: "put_particle", particle: particle(3), expectedRevision: null },
])
beforeEach(() => {
  vi.resetAllMocks()
  mocks.teamAuth.mockResolvedValue({ data: { user: { id: ID(888) } }, error: null })
  mocks.activeTeamOrg.mockResolvedValue({ orgId: WORKSPACE, role: "staff" })
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: mocks.read,
  }
  mocks.from.mockImplementation((table: string) => table === "organization_workspace_boards" ? query : {
    select: vi.fn().mockReturnThis(), eq: mocks.eq.mockReturnThis(),
    is: mocks.is.mockReturnThis(), in: mocks.in.mockReturnThis(),
    maybeSingle: mocks.profile, order: vi.fn().mockReturnThis(), range: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(),
    abortSignal: table === "organizations" ? vi.fn().mockReturnThis()
      : table === "organization_memberships" ? mocks.team
      : table === "organization_invites" ? mocks.invites
      : table === "profiles" ? mocks.teamProfiles
      : table === "modules" ? mocks.modules
      : table === "organization_document_files" ? mocks.files : mocks.drive,
  })
  mocks.actor.mockResolvedValue({
    user: { id: ID(888) },
    activeOrg: { orgId: WORKSPACE, role: "owner" },
    supabase: { from: mocks.from },
  })
  mocks.canEdit.mockResolvedValue(true)
  mocks.calendarAccess.mockResolvedValue({ orgId: WORKSPACE, canManageCalendar: true })
  // These source-reference fixtures have no retained AI origins or restricted
  // folders. Supply the audience RPC transport; source existence is tested below.
  mocks.rpc.mockImplementation(async (name: string, args: { p_file_ids?: string[] }) => {
    if (name === "read_workspace_particle_ai_documents" || name === "read_workspace_particle_ai_files") return { data: [], error: null }
    if (name === "read_workspace_canvas_projection") return mocks.read()
    if (name === "filter_document_file_audience") return { data: args.p_file_ids, error: null }
    if (name === "read_workspace_ai_document_copy_sources") return { data: { blockedSectionIds: [], complete: false }, error: null }
    throw new Error(`Unexpected RPC: ${name}`)
  })
  mocks.admin.mockReturnValue({ from: mocks.from, rpc: mocks.rpc })
  mocks.team.mockResolvedValue({ data: [], error: null })
  mocks.invites.mockResolvedValue({ data: [], error: null })
  mocks.teamProfiles.mockResolvedValue({ data: [], error: null })
  mocks.read.mockResolvedValue({
    data: { state: { particleGraph: graph() } },
    error: null,
  })
  mocks.persist.mockImplementation(
    async (args: {
      buildState: (stored: WorkspaceBoardState) => WorkspaceBoardState
      updateParticleGraph: (stored: Json) => Json | Promise<Json>
    }) => ({
      ok: true,
      boardState: {
        ...args.buildState(buildDefaultBoardState()),
        particleGraph: await args.updateParticleGraph(graph()),
      },
    })
  )
})

describe("organization-owned person references", () => {
  const person = (ids = [ID(701)]) => particleSchema.parse({
    ...particle(70, "people"), data: { personIds: ids, segment: "" },
  })
  const put = (item: Particle, expectedRevision: number | null = null) => batch(145, [
    { kind: "put_particle", particle: item, expectedRevision },
  ])
  function stored(item: Particle) {
    mocks.persist.mockImplementation(async (args: { updateParticleGraph: (value: Json) => Promise<Json> }) => {
      const particleGraph = await args.updateParticleGraph(graph([item]))
      return { ok: true, boardState: { particleGraph } }
    })
  }
  it("resolves person IDs from the active organization profile once per batch", async () => {
    mocks.profile.mockResolvedValue({ data: { profile: { org_people: [{ id: ID(701) }, { id: ID(702) }] } }, error: null })
    expect(await applyWorkspaceParticleBatchAction(put(person([ID(701), ID(702)])))).toMatchObject({ ok: true })
    expect(mocks.eq).toHaveBeenCalledWith("user_id", WORKSPACE)
    expect(mocks.profile).toHaveBeenCalledTimes(1)
    expect(mocks.files).not.toHaveBeenCalled()
    expect(mocks.drive).not.toHaveBeenCalled()
  })
  it.each([null, {}, { org_people: [] }, { org_people: [{ id: ID(702) }] }, { org_people: [null, "invalid"] }])(
    "rejects absent, deleted, malformed or other-organization person references (%j)", async profile => {
      mocks.profile.mockResolvedValue({ data: { profile }, error: null })
      expect(await applyWorkspaceParticleBatchAction(put(person()))).toMatchObject({ ok: false, code: "scope" })
      expect(mocks.revalidate).not.toHaveBeenCalled()
    })
  it("does not publish a mutation if the profile lookup fails", async () => {
    mocks.profile.mockResolvedValue({ data: null, error: { message: "offline" } })
    expect(await applyWorkspaceParticleBatchAction(put(person()))).toMatchObject({ ok: false, code: "unavailable" })
    expect(mocks.revalidate).not.toHaveBeenCalled()
  })
  it("allows geometry, removal and reference subtraction without re-reading unavailable contacts", async () => {
    const before = person([ID(701), ID(702)])
    stored(before)
    for (const after of [
      { ...before, position: { x: 20, y: 80 } },
      { ...before, canvasHidden: true },
      person([ID(701)]),
    ]) expect(await applyWorkspaceParticleBatchAction(put(after, 0))).toMatchObject({ ok: true })
    expect(mocks.profile).not.toHaveBeenCalled()
  })
  it("validates only newly linked IDs, while re-adding revalidates every retained source", async () => {
    stored(person())
    mocks.profile.mockResolvedValue({ data: { profile: { org_people: [{ id: ID(702) }] } }, error: null })
    expect(await applyWorkspaceParticleBatchAction(put(person([ID(701), ID(702)]), 0))).toMatchObject({ ok: true })
    stored({ ...person(), canvasHidden: true })
    expect(await applyWorkspaceParticleBatchAction(put(person(), 0))).toMatchObject({ ok: false, code: "scope" })
  })
})

describe("Core Document Drive placement", () => {
  const driveSource = {
    provider: "google_drive" as const, fileId: "provider-file-id", name: "Vision",
    webViewLink: "https://docs.google.com/document/d/provider-file-id/edit",
  }
  const { nextProfile, section } = updateRoadmapSection({}, "vision", { driveSource })
  function document() {
    const [item] = buildLibraryItems(buildRoadmapRows([section]), [], [])
    const reference = documentParticleReference(item)
    if (!reference) throw new Error("Missing Core Document")
    return createLibraryDocumentParticle(WORKSPACE, reference, ID(80), NOW)
  }
  const put = (value = document(), expectedRevision: number | null = null) =>
    batch(146, [{ kind: "put_particle", particle: value, expectedRevision }])
  it("places the library reference through the organization profile without querying attachments", async () => {
    mocks.profile.mockResolvedValue({ data: { profile: nextProfile }, error: null })
    const result = await applyWorkspaceParticleBatchAction(put())
    expect(result).toMatchObject({ ok: true })
    expect(mocks.eq).toHaveBeenCalledWith("user_id", WORKSPACE)
    expect(mocks.profile).toHaveBeenCalledTimes(1)
    expect(mocks.drive).not.toHaveBeenCalled()
    expect(mocks.files).not.toHaveBeenCalled()
  })
  it.each([
    null,
    {},
    updateRoadmapSection(nextProfile, "vision", { driveSource: null }).nextProfile,
    updateRoadmapSection(nextProfile, "vision", { driveSource: { ...driveSource, fileId: "replacement" } }).nextProfile,
    updateRoadmapSection(nextProfile, "vision", { driveSource: { ...driveSource, webViewLink: "https://docs.google.com/document/d/another/edit" } }).nextProfile,
  ])("rejects missing, disconnected or changed Core sources (%#)", async profile => {
    mocks.profile.mockResolvedValue({ data: { profile }, error: null })
    expect(await applyWorkspaceParticleBatchAction(put())).toMatchObject({ ok: false, code: "scope" })
    expect(mocks.revalidate).not.toHaveBeenCalled()
  })
  it("fails closed when the profile cannot be read", async () => {
    mocks.profile.mockResolvedValue({ data: null, error: { message: "offline" } })
    expect(await applyWorkspaceParticleBatchAction(put())).toMatchObject({ ok: false, code: "unavailable" })
    expect(mocks.revalidate).not.toHaveBeenCalled()
  })
  it("moves existing references without lookup, but revalidates when returned to the board", async () => {
    const saved = document()
    function stored(hidden: boolean) {
      mocks.persist.mockImplementation(async (args: { updateParticleGraph: (value: Json) => Promise<Json> }) => {
        const particleGraph = await args.updateParticleGraph(graph([{ ...saved, canvasHidden: hidden }]))
        return { ok: true, boardState: { particleGraph } }
      })
    }
    stored(false)
    expect(await applyWorkspaceParticleBatchAction(put({ ...saved, position: { x: 500, y: 200 } }, 0))).toMatchObject({ ok: true })
    expect(mocks.profile).not.toHaveBeenCalled()
    stored(true)
    mocks.profile.mockResolvedValue({ data: { profile: {} }, error: null })
    expect(await applyWorkspaceParticleBatchAction(put(saved, 0))).toMatchObject({ ok: false, code: "scope" })
  })
})

describe("profile and note placement sources", () => {
  function linked(source: ParticleDocumentSource) {
    return createLibraryDocumentParticle(WORKSPACE,
      { name: "Source", mimeType: "text/plain", source }, ID(70), NOW)
  }
  const put = (value: Particle) => batch(140, [{ kind: "put_particle", particle: value, expectedRevision: null }])
  const profile = {
    documents: { verificationLetter: { path: `${WORKSPACE}/verificationLetter/file.pdf` } },
    policies: [{ id: "policy-one", title: "Policy", document: { path: `${WORKSPACE}/policies/policy-one/file.pdf` } }],
    roadmap: { sections: [{ id: "custom-plan", title: "Custom plan", slug: "custom-plan" }] },
  }
  it.each([
    { kind: "upload", documentKind: "verification-letter" },
    { kind: "policy", id: "policy-one" },
    { kind: "roadmap", sectionId: "custom-plan" },
  ] satisfies ParticleDocumentSource[])("checks the existing profile owner for $kind", async source => {
    mocks.profile.mockResolvedValue({ data: { profile }, error: null })
    expect(await applyWorkspaceParticleBatchAction(put(linked(source)))).toMatchObject({ ok: true })
    expect(mocks.eq).toHaveBeenCalledWith("user_id", WORKSPACE)
    // Editor references also recheck saved-copy access before and after commit.
    expect(mocks.profile).toHaveBeenCalledTimes(source.kind === "roadmap" ? 3 : 1)
    expect(mocks.from).toHaveBeenCalledWith("organizations")
  })
  it("places a saved email through the authenticated board action", async () => {
    const section = { id: "chat-document-" + ID(70), title: "Friday update", content: "<p>Draft message</p>", particleKind: "email" }
    mocks.profile.mockResolvedValue({ data: { profile: { roadmap: { sections: [section] } } }, error: null })
    const placed = createLibraryDocumentParticle(WORKSPACE, { name: section.title, mimeType: "text/markdown",
      particleKind: "email", source: { kind: "roadmap", sectionId: section.id } }, ID(70), NOW)
    const result = await applyWorkspaceParticleBatchAction(put(placed))
    if (!result.ok) throw Error(result.error)
    expect(result.value.graph.particles.find(item => item.id === placed.id)).toMatchObject({
      data: { widget: { particleKind: "email", source: { kind: "roadmap", sectionId: section.id } } },
    })
    expect(mocks.persist).toHaveBeenCalled()
  })
  it.each([
    { kind: "upload", documentKind: "unknown" },
    { kind: "policy", id: "other-policy" },
    { kind: "roadmap", sectionId: "other-plan" },
  ] satisfies ParticleDocumentSource[])("rejects missing $kind references", async source => {
    mocks.profile.mockResolvedValue({ data: { profile }, error: null })
    expect(await applyWorkspaceParticleBatchAction(put(linked(source)))).toMatchObject({ ok: false, code: "scope" })
    expect(mocks.revalidate).not.toHaveBeenCalled()
  })
  it.each([`${ID(998)}/verificationLetter/file.pdf`, `${WORKSPACE}/verificationLetter/../secret.pdf`])(
    "rejects cross-org/traversal profile paths", async path => {
      mocks.profile.mockResolvedValue({ data: { profile: { documents: { verificationLetter: { path } } } }, error: null })
      expect(await applyWorkspaceParticleBatchAction(put(linked({ kind: "upload", documentKind: "verification-letter" }))))
        .toMatchObject({ ok: false, code: "scope" })
    })
  it("fails closed when the profile is absent or cannot be read", async () => {
    const input = put(linked({ kind: "policy", id: "policy-one" }))
    mocks.profile.mockResolvedValue({ data: null, error: null })
    expect(await applyWorkspaceParticleBatchAction(input)).toMatchObject({ ok: false, code: "scope" })
    mocks.profile.mockResolvedValue({ data: null, error: { message: "offline" } })
    expect(await applyWorkspaceParticleBatchAction(input)).toMatchObject({ ok: false, code: "unavailable" })
  })
  it("checks lesson visibility with actor RLS without reading anyone's note body", async () => {
    const note = moduleNotesParticle({ workspaceId: WORKSPACE, id: ID(71), now: NOW,
      moduleId: ID(72), title: "Lesson notes" })
    mocks.modules.mockResolvedValue({ data: [{ id: ID(72) }], error: null })
    expect(await applyWorkspaceParticleBatchAction(put(note))).toMatchObject({ ok: true })
    expect(mocks.in).toHaveBeenCalledWith("id", [ID(72)])
    expect(mocks.from).toHaveBeenCalledWith("modules")
    expect(mocks.from).not.toHaveBeenCalledWith("module_progress")
    mocks.modules.mockResolvedValue({ data: [], error: null })
    expect(await applyWorkspaceParticleBatchAction(put(note))).toMatchObject({ ok: false, code: "scope" })
    mocks.modules.mockResolvedValue({ data: null, error: { message: "offline" } })
    expect(await applyWorkspaceParticleBatchAction(put(note))).toMatchObject({ ok: false, code: "unavailable" })
  })
  it("validates workspace-note aliases against the same graph, never a different board", async () => {
    const base = particle(73)
    if (base.type !== "activity") throw new Error("Wrong fixture")
    const note: Particle = { ...base, data: { ...base.data,
      widget: { kind: "notes", source: { kind: "workspace", content: "Private draft" } } } }
    const alias: Particle = { ...particle(74), type: "activity", data: { ...base.data,
      widget: { kind: "document", format: "md", name: "Note", source: { kind: "workspace_note", id: note.id } } } }
    expect(await applyWorkspaceParticleBatchAction(put(alias))).toMatchObject({ ok: false, code: "scope" })
    expect(await applyWorkspaceParticleBatchAction(batch(141, [
      { kind: "put_particle", particle: note, expectedRevision: null },
      { kind: "put_particle", particle: alias, expectedRevision: null },
    ]))).toMatchObject({ ok: true })
    expect(mocks.from).not.toHaveBeenCalled()
  })
})

describe("file placement source authorization", () => {
  const fileId = ID(600)
  const file = (id = 50) => createLibraryDocumentParticle(WORKSPACE,
    { fileId, name: "Plan.md", mimeType: "text/markdown", size: 100 }, ID(id), NOW)
  const link = (url = "https://drive.google.com/file/d/example/view") =>
    createLibraryDocumentParticle(WORKSPACE, { name: "Drive plan", mimeType: "text/plain",
      source: { kind: "drive", id: ID(601), webViewLink: url } }, ID(51), NOW)
  function stored(value: ParticleGraph) {
    mocks.persist.mockImplementation(async (args: { updateParticleGraph: (input: Json) => Json | Promise<Json> }) => {
      const particleGraph = await args.updateParticleGraph(value)
      return { ok: true, boardState: { particleGraph } }
    })
  }
  const put = (value: Particle = file(), expectedRevision: number | null = null) =>
    batch(130, [{ kind: "put_particle", particle: value, expectedRevision }])

  it("checks new file placements through actor RLS and active organization, without signing/downloading bytes", async () => {
    mocks.files.mockResolvedValue({ data: [{ id: fileId, storage_path: `${WORKSPACE}/library/plan.md` }], error: null })
    expect(await applyWorkspaceParticleBatchAction(put())).toMatchObject({ ok: true })
    expect(mocks.from).toHaveBeenCalledWith("organization_document_files")
    expect(mocks.eq).toHaveBeenCalledWith("org_id", WORKSPACE)
    expect(mocks.is).toHaveBeenCalledWith("document_kind", null)
    expect(mocks.is).toHaveBeenCalledWith("deleted_at", null)
    expect(mocks.in).toHaveBeenCalledWith("id", [fileId])
    expect(mocks.files).toHaveBeenCalledTimes(1)
  })
  it.each([{ data: null }, { data: [] }, { data: [{ id: fileId, storage_path: `${ID(998)}/library/plan.md` }] },
    { data: [{ id: fileId, storage_path: `${WORKSPACE}/library/../secret.md` }] }])(
    "rejects missing, inaccessible or invalid-path sources without revalidation (%j)", async ({ data }) => {
      mocks.files.mockResolvedValue({ data, error: null })
      expect(await applyWorkspaceParticleBatchAction(put())).toMatchObject({ ok: false, code: "scope" })
      expect(mocks.revalidate).not.toHaveBeenCalled()
    })
  it("distinguishes lookup failure from an inaccessible source", async () => {
    mocks.files.mockResolvedValue({ data: null, error: { message: "offline" } })
    expect(await applyWorkspaceParticleBatchAction(put())).toMatchObject({ ok: false, code: "unavailable" })
    expect(mocks.revalidate).not.toHaveBeenCalled()
  })
  it("deduplicates multiple placements of the same source", async () => {
    mocks.files.mockResolvedValue({ data: [{ id: fileId, storage_path: `${WORKSPACE}/library/plan.md` }], error: null })
    expect(await applyWorkspaceParticleBatchAction(batch(131, [
      { kind: "put_particle", particle: file(50), expectedRevision: null },
      { kind: "put_particle", particle: file(52), expectedRevision: null },
    ]))).toMatchObject({ ok: true })
    expect(mocks.files).toHaveBeenCalledTimes(1)
    expect(mocks.in).toHaveBeenCalledWith("id", [fileId])
  })
  it("replays a confirmed request without rechecking a source that may have disappeared", async () => {
    mocks.files.mockResolvedValue({ data: [{ id: fileId, storage_path: `${WORKSPACE}/library/plan.md` }], error: null })
    const result = await applyWorkspaceParticleBatchAction(put())
    if (!result.ok) throw new Error(result.error)
    stored(result.value.graph)
    mocks.files.mockClear().mockResolvedValue({ data: [], error: null })
    expect(await applyWorkspaceParticleBatchAction(put())).toMatchObject({ ok: true, value: { replayed: true } })
    expect(mocks.files).not.toHaveBeenCalled()
  })
  it("bounds lookup size for a multi-document placement batch", async () => {
    const files = Array.from({ length: 101 }, (_, index) => createLibraryDocumentParticle(WORKSPACE,
      { fileId: ID(2000 + index), name: "Plan.md", mimeType: "text/markdown", size: 100 }, ID(3000 + index), NOW))
    mocks.files.mockResolvedValue({ data: files.map((_, index) => ({
      id: ID(2000 + index), storage_path: `${WORKSPACE}/library/${index}.md`,
    })), error: null })
    expect(await applyWorkspaceParticleBatchAction(batch(133, files.map(value => ({
      kind: "put_particle", particle: value, expectedRevision: null,
    }))))).toMatchObject({ ok: true })
    expect(mocks.files).toHaveBeenCalledTimes(2)
    expect(mocks.in.mock.calls.map(call => call[1].length)).toEqual([100, 1])
  })
  it("checks image sources through the same file boundary", async () => {
    const image = createLibraryDocumentParticle(WORKSPACE,
      { fileId, name: "Photo.png", mimeType: "image/png", size: 100 }, ID(53), NOW,
      { width: 100, height: 100 })
    mocks.files.mockResolvedValue({ data: [], error: null })
    expect(await applyWorkspaceParticleBatchAction(put(image))).toMatchObject({ ok: false, code: "scope" })
    expect(mocks.in).toHaveBeenCalledWith("id", [fileId])
  })
  it("allows moving, resizing, hiding and removing an existing missing file without source lookups", async () => {
    const saved = file()
    stored(graph([saved]))
    expect(await applyWorkspaceParticleBatchAction(put({ ...saved, position: { x: 100, y: 200 },
      size: "medium", canvasHidden: true }, 0))).toMatchObject({ ok: true })
    expect(await applyWorkspaceParticleBatchAction(batch(132, [
      { kind: "remove_particle", id: saved.id, expectedRevision: 0 },
    ]))).toMatchObject({ ok: true })
    expect(mocks.from).not.toHaveBeenCalled()
  })
  it("checks re-add and replacement references, including replacements on hidden cards", async () => {
    const saved = { ...file(), canvasHidden: true }
    stored(graph([saved]))
    mocks.files.mockResolvedValue({ data: [], error: null })
    expect(await applyWorkspaceParticleBatchAction(put({ ...saved, canvasHidden: false }, 0)))
      .toMatchObject({ ok: false, code: "scope" })
    const replacement = createLibraryDocumentParticle(WORKSPACE,
      { fileId: ID(602), name: "Other.md", mimeType: "text/markdown", size: 100 }, saved.id, NOW)
    expect(await applyWorkspaceParticleBatchAction(put({ ...replacement, canvasHidden: true }, 0)))
      .toMatchObject({ ok: false, code: "scope" })
    expect(mocks.files).toHaveBeenCalledTimes(2)
  })
  it("accepts only the canonical organization-attached Drive link", async () => {
    const webViewLink = "https://drive.google.com/file/d/example/view"
    mocks.drive.mockResolvedValue({ data: [{ id: ID(601), web_view_link: webViewLink }], error: null })
    expect(await applyWorkspaceParticleBatchAction(put(link()))).toMatchObject({ ok: true })
    expect(mocks.eq).toHaveBeenCalledWith("org_id", WORKSPACE)
    expect(mocks.eq).toHaveBeenCalledWith("provider", "google_drive")
    expect(mocks.eq).toHaveBeenCalledWith("status", "available")
    expect(await applyWorkspaceParticleBatchAction(put(link("https://docs.google.com/document/d/other/edit"))))
      .toMatchObject({ ok: false, code: "scope" })
    mocks.drive.mockResolvedValue({ data: [], error: null })
    expect(await applyWorkspaceParticleBatchAction(put(link()))).toMatchObject({ ok: false, code: "scope" })
  })
  it("rechecks edited Drive URLs but avoids lookups for ordinary movement", async () => {
    const saved = link()
    stored(graph([saved]))
    expect(await applyWorkspaceParticleBatchAction(put({ ...saved, position: { x: 50, y: 20 } }, 0)))
      .toMatchObject({ ok: true })
    expect(mocks.drive).not.toHaveBeenCalled()
    mocks.drive.mockResolvedValue({ data: [{ id: ID(601), web_view_link: "https://drive.google.com/file/d/example/view" }], error: null })
    expect(await applyWorkspaceParticleBatchAction(put(link("https://docs.google.com/document/d/forged/edit"), 0)))
      .toMatchObject({ ok: false, code: "scope" })
    mocks.drive.mockResolvedValue({ data: null, error: { message: "offline" } })
    expect(await applyWorkspaceParticleBatchAction(put(link("https://docs.google.com/document/d/forged/edit"), 0)))
      .toMatchObject({ ok: false, code: "unavailable" })
  })
})

describe("authenticated Particle action boundary", () => {
  const event = () => {
    const preset = PARTICLE_PRESETS.find(item => item.id === "event")
    if (!preset) throw new Error("Missing Event preset")
    return buildParticlePreset(preset, { id: ID(30), workspaceId: WORKSPACE, now: NOW,
      title: "Dinner", description: "", fields: { ...DEFAULT_PRESET_FIELDS, when: "2026-10-16T20:00" } })
  }
  it("requires calendar rights before an Event save can commit", async () => {
    const scheduled = batch(110, [{ kind: "put_particle", particle: event(), expectedRevision: null }])
    mocks.calendarAccess.mockResolvedValueOnce({ orgId: WORKSPACE, canManageCalendar: false })
    expect(await applyWorkspaceParticleBatchAction(scheduled)).toMatchObject({ ok: false, code: "scope" })
    expect(mocks.revalidate).not.toHaveBeenCalled()
    expect(await applyWorkspaceParticleBatchAction(scheduled)).toMatchObject({ ok: true })
  })
  it("does not check calendar permissions for unrelated changes, or accept another active calendar scope", async () => {
    expect(await applyWorkspaceParticleBatchAction(request)).toMatchObject({ ok: true })
    expect(mocks.calendarAccess).not.toHaveBeenCalled()
    mocks.calendarAccess.mockResolvedValueOnce({ orgId: ID(9999), canManageCalendar: true })
    expect(await applyWorkspaceParticleBatchAction(batch(111, [{ kind: "put_particle", particle: event(), expectedRevision: null }]))).toMatchObject({ ok: false, code: "scope" })
  })
  it("allows hiding/moving scheduled cards without calendar rights, but denies unscheduling and deletion", async () => {
    const saved = event()
    if (saved.type !== "activity" || saved.data.widget?.kind !== "event") throw new Error("Wrong fixture")
    const stored = graph([saved])
    mocks.persist.mockImplementation(async (args: { updateParticleGraph: (input: Json) => Json | Promise<Json> }) => {
      const particleGraph = await args.updateParticleGraph(stored)
      return { ok: true, boardState: { particleGraph } }
    })
    mocks.calendarAccess.mockResolvedValue({ orgId: WORKSPACE, canManageCalendar: false })
    expect(await applyWorkspaceParticleBatchAction(batch(120, [{ kind: "put_particle", expectedRevision: 0,
      particle: { ...saved, canvasHidden: true, position: { x: 500, y: 300 } } }]))).toMatchObject({ ok: true })
    expect(mocks.calendarAccess).not.toHaveBeenCalled()
    expect(await applyWorkspaceParticleBatchAction(batch(121, [{ kind: "remove_particle", id: saved.id, expectedRevision: 0 }]))).toMatchObject({ ok: false, code: "scope" })
    expect(await applyWorkspaceParticleBatchAction(batch(122, [{ kind: "put_particle", expectedRevision: 0,
      particle: { ...saved, data: { ...saved.data, widget: { ...saved.data.widget, startsAt: null } } } }]))).toMatchObject({ ok: false, code: "scope" })
  })
  it("rejects signed-out actors, viewers and other organization IDs before a write", async () => {
    mocks.actor.mockResolvedValueOnce({ error: "You must be signed in." })
    expect(await applyWorkspaceParticleBatchAction(request)).toMatchObject({
      ok: false,
      code: "scope",
    })
    mocks.canEdit.mockResolvedValueOnce(false)
    expect(await applyWorkspaceParticleBatchAction(request)).toMatchObject({
      ok: false,
      code: "scope",
    })
    expect(
      await applyWorkspaceParticleBatchAction({
        ...request,
        workspaceId: ID(777),
      })
    ).toMatchObject({ ok: false, code: "scope" })
    expect(mocks.persist).not.toHaveBeenCalled()
    expect(mocks.admin).not.toHaveBeenCalled()
  })
  it("writes only through the authorized board adapter and revalidates on success", async () => {
    const result = await applyWorkspaceParticleBatchAction(request)
    expect(result).toMatchObject({
      ok: true,
      value: { graph: { revision: 1 }, replayed: false },
    })
    expect(mocks.persist).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: WORKSPACE, userId: ID(888) })
    )
    expect(mocks.revalidate).toHaveBeenCalledWith("/workspace")
  })
  it("returns invalid-operation and storage errors without claiming a save", async () => {
    expect(
      await applyWorkspaceParticleBatchAction({ ...request, operations: [] })
    ).toMatchObject({ ok: false, code: "invalid" })
    mocks.persist.mockResolvedValueOnce({
      error: "Unable to save workspace layout.",
    })
    expect(await applyWorkspaceParticleBatchAction(request)).toMatchObject({
      ok: false,
      code: "unavailable",
    })
    expect(mocks.revalidate).not.toHaveBeenCalled()
  })
  it("reads only the active workspace and does not replace an unsupported stored graph", async () => {
    expect(await loadWorkspaceParticleGraphAction()).toMatchObject({
      ok: true,
      value: { workspaceId: WORKSPACE },
    })
    mocks.read.mockResolvedValueOnce({
      data: { state: { particleGraph: { schemaVersion: 99, updatedAt: NOW } } },
      error: null,
    })
    expect(await loadWorkspaceParticleGraphAction()).toMatchObject({
      ok: false,
      code: "unsupported",
    })
    expect(mocks.persist).not.toHaveBeenCalled()
  })
})


describe("Particle responsibility through the authorized writer", () => {
  const responsibility = { version: 1 as const, ownerId: ID(701), contributorIds: [ID(702)] }
  const assigned = () => {
    const value = particleSchema.parse({ ...particle(1, "objective"), responsibility })
    if (value.type !== "objective") throw Error("Expected objective")
    return value
  }
  const put = (item: Particle, revision: number | null = 0) => batch(755, [{ kind: "put_particle", particle: item, expectedRevision: revision }])
  it("saves only authorized team references and preserves unrelated work", async () => {
    mocks.team.mockResolvedValue({ data: [{ member_id: ID(701), member_email: "alex@example.org" }, { member_id: ID(702), member_email: "sam@example.org" }], error: null })
    const result = await applyWorkspaceParticleBatchAction(put(assigned()))
    expect(result).toMatchObject({ ok: true, value: { graph: { revision: 1 } } })
    if (!result.ok) throw Error(result.error)
    expect(JSON.parse(JSON.stringify(result.value.graph)).particles[0].responsibility).toEqual(responsibility)
    expect(result.value.graph.particles[1]).toEqual(graph().particles[1])
    expect(mocks.eq).toHaveBeenCalledWith("org_id", WORKSPACE)
    expect(mocks.team).toHaveBeenCalledTimes(1)
    expect(mocks.profile).not.toHaveBeenCalled()
  })
  it.each(["activity", "calendar", "people", "decision", "metric", "workflow", "finance"] as const)("saves and validates team assignments on %s particles", async type => {
    const item = particle(2, type)
    mocks.persist.mockImplementation(async (args: { updateParticleGraph: (value: Json) => Promise<Json> }) => { const particleGraph = await args.updateParticleGraph(graph([particle(1, "objective"), item])); return { ok: true, boardState: { particleGraph } } })
    const changed = { ...item, responsibility }
    expect(await applyWorkspaceParticleBatchAction(put(changed))).toMatchObject({ ok: false, code: "scope" })
    mocks.team.mockResolvedValue({ data: [{ member_id: ID(701), member_email: "alex@example.org" }, { member_id: ID(702), member_email: "sam@example.org" }], error: null })
    const result = await applyWorkspaceParticleBatchAction(put(changed))
    expect(result).toMatchObject({ ok: true })
    if (!result.ok) throw Error(result.error)
    expect(result.value.graph.particles.find(p => p.id === item.id)?.responsibility).toEqual(responsibility)
    expect(result.value.graph.particles[0]).toEqual(particle(1, "objective"))
  })
  it("assigns an existing document without changing or reloading its source", async () => {
    const document = createLibraryDocumentParticle(WORKSPACE, { name: "Review.pdf", mimeType: "application/pdf", fileId: ID(801), size: 1234 }, ID(2), NOW)
    mocks.persist.mockImplementation(async (args: { updateParticleGraph: (value: Json) => Promise<Json> }) => { const particleGraph = await args.updateParticleGraph(graph([document])); return { ok: true, boardState: { particleGraph } } })
    mocks.team.mockResolvedValue({ data: [{ member_id: ID(701), member_email: "alex@example.org" }, { member_id: ID(702), member_email: "sam@example.org" }], error: null })
    const result = await applyWorkspaceParticleBatchAction(put({ ...document, responsibility }))
    expect(result).toMatchObject({ ok: true })
    if (!result.ok) throw Error(result.error)
    expect(result.value.graph.particles[0].data).toEqual(document.data)
    expect(result.value.graph.particles[0].responsibility).toEqual(responsibility)
    expect(mocks.from).not.toHaveBeenCalledWith("workspace_files")
  })
  it("rejects edits without workspace permission before checking people", async () => {
    mocks.canEdit.mockResolvedValue(false)
    expect(await applyWorkspaceParticleBatchAction(put(assigned()))).toMatchObject({ ok: false, code: "scope" })
    expect(mocks.profile).not.toHaveBeenCalled()
    expect(mocks.persist).not.toHaveBeenCalled()
  })
  it.each([null, { org_people: [{ id: ID(701) }] }])("rejects inaccessible or foreign contributors", async profile => {
    mocks.profile.mockResolvedValue({ data: { profile }, error: null })
    expect(await applyWorkspaceParticleBatchAction(put(assigned()))).toMatchObject({ ok: false, code: "scope" })
    expect(mocks.revalidate).not.toHaveBeenCalled()
  })
  it("retains unchanged unavailable references but revalidates changed roles", async () => {
    mocks.persist.mockImplementation(async (args: { updateParticleGraph: (value: Json) => Promise<Json> }) => { const particleGraph = await args.updateParticleGraph(graph([assigned()])); return { ok: true, boardState: { particleGraph } } })
    expect(await applyWorkspaceParticleBatchAction(put({ ...assigned(), title: "Updated" }))).toMatchObject({ ok: true })
    expect(mocks.profile).not.toHaveBeenCalled()
    mocks.profile.mockResolvedValue({ data: { profile: { org_people: [] } }, error: null })
    const promoted = { ...assigned(), responsibility: { ...responsibility, ownerId: ID(702), contributorIds: [] } }
    expect(await applyWorkspaceParticleBatchAction(put(promoted))).toMatchObject({ ok: false, code: "scope" })
    expect(await applyWorkspaceParticleBatchAction(put({ ...assigned(), responsibility: { version: 1, ownerId: null, contributorIds: [] } }))).toMatchObject({ ok: true })
  })
  it("rejects stale assignment edits before checking sources", async () => {
    mocks.persist.mockImplementation(async (args: { updateParticleGraph: (value: Json) => Promise<Json> }) => { const particleGraph = await args.updateParticleGraph({ ...graph([{ ...particle(1, "objective"), revision: 1 }]), revision: 1 }); return { ok: true, boardState: { particleGraph } } })
    expect(await applyWorkspaceParticleBatchAction(put(assigned()))).toMatchObject({ ok: false, code: "conflict" })
    expect(mocks.profile).not.toHaveBeenCalled()
  })
  it("keeps old records readable and rejects duplicate people while allowing canvas assignments on linked records", () => {
    expect(particleSchema.safeParse(particle(2)).success).toBe(true)
    expect(particleSchema.safeParse({ ...particle(1, "objective"), responsibility: { ...responsibility, contributorIds: [ID(701)] } }).success).toBe(false)
    expect(particleSchema.safeParse({ ...particle(1, "objective"), responsibility: { ...responsibility, contributorIds: [ID(702), ID(702)] } }).success).toBe(false)
    expect(particleSchema.safeParse({ ...particle(2, "people"), responsibility }).success).toBe(true)
    expect(particleSchema.safeParse({ ...particle(2), responsibility }).success).toBe(true)
    const sourced = particle(2, "objective")
    if (sourced.type !== "objective") throw Error("Expected objective")
    expect(particleSchema.safeParse({ ...sourced, data: { ...sourced.data, source: { kind: "objective", id: ID(1) } }, responsibility }).success).toBe(true)
  })
})


describe("membership assignment source permissions", () => {
  const responsibility = { version: 1 as const, ownerId: ID(701), contributorIds: [] }
  const objective = (assignedPlan: number) => {
    const item = particle(1, "objective")
    if (item.type !== "objective") throw Error("Expected objective")
    return { ...item, data: { ...item.data, planning: { proposals: [], plans: [1, 2].map(index => ({ id: ID(820 + index), revision: 0, title: `Plan ${index}`, particleIds: [ID(2)], ...(assignedPlan === index ? { assignments: [{ particleId: ID(2), responsibility }] } : {}) })) } } }
  }
  it("rechecks team access when assigning the same person in another plan", async () => {
    mocks.persist.mockImplementation(async (args: { updateParticleGraph: (input: Json) => Promise<Json> }) => { const particleGraph = await args.updateParticleGraph(graph([objective(1), particle(2)])); return { ok: true, boardState: { particleGraph } } })
    mocks.profile.mockResolvedValue({ data: { profile: { org_people: [] } }, error: null })
    const input = batch(824, [{ kind: "put_particle", particle: objective(2), expectedRevision: 0 }])
    expect(await applyWorkspaceParticleBatchAction(input)).toMatchObject({ ok: false, code: "scope" })
    mocks.team.mockResolvedValue({ data: [{ member_id: ID(701), member_email: "alex@example.org" }], error: null })
    expect(await applyWorkspaceParticleBatchAction(input)).toMatchObject({ ok: true })
  })
  it("allows unchanged unavailable memberships to move and be removed", async () => {
    mocks.persist.mockImplementation(async (args: { updateParticleGraph: (input: Json) => Promise<Json> }) => { const particleGraph = await args.updateParticleGraph(graph([objective(1), particle(2)])); return { ok: true, boardState: { particleGraph } } })
    expect(await applyWorkspaceParticleBatchAction(batch(825, [{ kind: "put_particle", particle: { ...objective(1), position: { x: 50, y: 60 } }, expectedRevision: 0 }]))).toMatchObject({ ok: true })
    expect(await applyWorkspaceParticleBatchAction(batch(826, [{ kind: "put_particle", particle: objective(0), expectedRevision: 0 }]))).toMatchObject({ ok: true })
    expect(mocks.profile).not.toHaveBeenCalled()
  })
})

// Team roster drives both the picker and changed-assignment validation.
import { readParticleAssignees } from "@/features/workspace-particles/server/particle-assignees"
describe("assignment team roster", () => {
  const read = () => readParticleAssignees({ from: mocks.from } as unknown as Parameters<typeof readParticleAssignees>[0], WORKSPACE, Date.parse(NOW))
  it("includes the owner, every membership role and valid invites without contact or token payloads", async () => {
    mocks.team.mockResolvedValue({ data: [{ member_id: ID(701), member_email: "board@example.org" }], error: null })
    mocks.teamProfiles.mockResolvedValue({ data: [{ id: WORKSPACE, full_name: "Owner", email: "owner@example.org" }, { id: ID(701), full_name: "Board Member", email: "board@example.org", avatar_url: "https://example.org/board.webp" }], error: null })
    mocks.invites.mockResolvedValue({ data: [
      { id: ID(702), email: "invited@example.org", accepted_at: null, expires_at: "2099-01-01T00:00:00Z" },
      { id: ID(703), email: "expired@example.org", accepted_at: null, expires_at: "2000-01-01T00:00:00Z" },
      { id: ID(704), email: "board@example.org", accepted_at: NOW, expires_at: "2000-01-01T00:00:00Z" },
      { id: ID(705), email: "removed@example.org", accepted_at: NOW, expires_at: "2099-01-01T00:00:00Z" },
    ], error: null })
    const team = await read()
    expect(team).toEqual([
      { id: ID(701), name: "Board Member", email: "board@example.org", avatarUrl: "https://example.org/board.webp", aliases: [ID(704)] },
      { id: ID(702), name: "invited@example.org", email: "invited@example.org", invited: true },
      { id: WORKSPACE, name: "Owner", email: "owner@example.org" },
    ])
    expect(mocks.eq).toHaveBeenCalledWith("org_id", WORKSPACE)
    expect(mocks.from).not.toHaveBeenCalledWith("organizations")
    for (const result of mocks.from.mock.results) {
      const query = result.value
      expect(query.select.mock.calls.flat().join(" ")).not.toMatch(/token|profile\b/)
    }
  })
  it("loads past the database page limit and deduplicates pending invitations", async () => {
    mocks.team.mockResolvedValueOnce({ data: Array.from({ length: 1000 }, (_, index) => ({ member_id: ID(1000 + index), member_email: `member${index}@example.org` })), error: null })
      .mockResolvedValueOnce({ data: [{ member_id: ID(2001), member_email: "last@example.org" }], error: null })
    mocks.invites.mockResolvedValue({ data: [ID(3010), ID(3011)].map(id => ({ id, email: "pending@example.org", accepted_at: null, expires_at: "2099-01-01T00:00:00Z" })), error: null })
    const team = await read()
    expect(team).toHaveLength(1003)
    expect(team.some(person => person.id === ID(2001))).toBe(true)
    expect(team.find(person => person.id === ID(3010))?.aliases).toEqual([ID(3011)])
    expect(mocks.team).toHaveBeenCalledTimes(2)
  })
  it("fails explicitly instead of presenting partial or empty results", async () => {
    mocks.team.mockResolvedValue({ data: null, error: { message: "offline" } })
    await expect(read()).rejects.toThrow("Unable to load team members")
    mocks.team.mockResolvedValue({ data: [], error: null })
    mocks.invites.mockResolvedValue({ data: null, error: { message: "offline" } })
    await expect(read()).rejects.toThrow("Unable to load team invitations")
  })
  it("rejects expired or revoked invitations at save time", async () => {
    const item = particleSchema.parse({ ...particle(1, "objective"), responsibility: { version: 1, ownerId: ID(702), contributorIds: [] } })
    const input = batch(910, [{ kind: "put_particle", particle: item, expectedRevision: 0 }])
    mocks.invites.mockResolvedValue({ data: [{ id: ID(702), email: "pending@example.org", accepted_at: null, expires_at: "2099-01-01T00:00:00Z" }], error: null })
    expect(await applyWorkspaceParticleBatchAction(input)).toMatchObject({ ok: true })
    mocks.invites.mockResolvedValue({ data: [], error: null })
    expect(await applyWorkspaceParticleBatchAction(input)).toMatchObject({ ok: false, code: "scope" })
    mocks.invites.mockResolvedValue({ data: [{ id: ID(702), email: "pending@example.org", accepted_at: null, expires_at: "2000-01-01T00:00:00Z" }], error: null })
    expect(await applyWorkspaceParticleBatchAction(input)).toMatchObject({ ok: false, code: "scope" })
  })
})

import { loadParticleAssigneesAction } from "@/features/workspace-particles/assignee-actions"
describe("team picker read authorization", () => {
  it("rejects signed-out and switched organizations before elevated reads", async () => {
    mocks.teamAuth.mockResolvedValueOnce({ data: { user: null }, error: null })
    await expect(loadParticleAssigneesAction(WORKSPACE)).rejects.toThrow("Sign in")
    expect(mocks.admin).not.toHaveBeenCalled()
    await expect(loadParticleAssigneesAction(ID(997))).rejects.toThrow("Organization changed")
    expect(mocks.admin).not.toHaveBeenCalled()
  })
  it("scopes the team read to the authenticated active organization", async () => {
    await expect(loadParticleAssigneesAction(WORKSPACE)).resolves.toEqual([{ id: WORKSPACE, name: "Organization owner" }])
    expect(mocks.admin).toHaveBeenCalledWith({ actorId: ID(888) })
    expect(mocks.eq).toHaveBeenCalledWith("org_id", WORKSPACE)
  })
})
