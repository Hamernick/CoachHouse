import { beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { DOCUMENTS } from "@/lib/organization/core-document-definitions"
import { handleDocumentFolders } from "@/features/document-editing/server/library-folders"

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), context: vi.fn(), library: vi.fn() }))
vi.mock("@/lib/auth/request-context", () => ({ resolveOptionalAuthenticatedAppContext: mocks.context }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: mocks.rpc }) }))
vi.mock("@/features/document-editing/server/profile-library", () => ({ handleProfileDocumentLibraryGet: mocks.library }))
vi.mock("@/features/workspace-particles/server", () => ({ handleNotesGet: vi.fn() }))
vi.mock("@/features/google-drive", () => ({ GoogleDriveError: class extends Error {}, listGoogleDriveDocuments: vi.fn(), requireGoogleDriveContext: vi.fn() }))
const org = "00000000-0000-4000-8000-000000000001", user = "00000000-0000-4000-8000-000000000002"
const folderId = "00000000-0000-4000-8000-000000000003"
function request(command?: object) {
  const url = new URL("https://example.test/api/account/document-folders")
  url.search = new URLSearchParams({ organizationId: org, expectedUserId: user, canvas: "default" }).toString()
  return new NextRequest(url, command ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command) } : {})
}
const folder = { id: folderId, name: "Board papers", revision: 1, items: ["policy:readable", "policy:revoked"] }
beforeEach(() => {
  vi.resetAllMocks()
  mocks.context.mockResolvedValue({ activeOrg: { orgId: org }, user: { id: user } })
  mocks.rpc.mockResolvedValue({ data: { folders: [folder], canEdit: false, canManage: false }, error: null })
  mocks.library.mockImplementation(() => Response.json({ organizationId: org, userId: user, canEdit: false, publicSlug: null,
    documents: {}, roadmapSections: [], policyPeopleOptions: [], policyProgramOptions: [],
    policyEntries: [{ id: "readable", title: "Available", summary: "", status: "complete", programId: null,
      categories: [], personIds: [], document: null, updatedAt: null }],
  }))
})
it("returns only references that the current source library admits", async () => {
  const result = await handleDocumentFolders(request())
  expect(result.status).toBe(200)
  expect(result.headers.get("cache-control")).toContain("no-store")
  expect((await result.json()).folders).toEqual([{ ...folder, items: ["policy:readable"] }])
})
it("rejects an inaccessible document in a mixed selection before changing the folder", async () => {
  const result = await handleDocumentFolders(request({ action: "add", folderId, items: folder.items }))
  expect(result.status).toBe(403)
  expect(mocks.rpc).not.toHaveBeenCalled()
})
it("withholds the folder if workspace access changes during a source read", async () => {
  mocks.rpc.mockResolvedValueOnce({ data: { folders: [folder], canEdit: false, canManage: false } }).mockResolvedValueOnce({ error: { code: "42501" } })
  const result = await handleDocumentFolders(request())
  expect(result.status).toBe(403)
  expect(await result.text()).not.toContain(folder.name)
})
it("rejects stale user scope before loading a folder", async () => {
  mocks.context.mockResolvedValue({ activeOrg: { orgId: org }, user: { id: org } })
  expect((await handleDocumentFolders(request())).status).toBe(403)
  expect(mocks.rpc).not.toHaveBeenCalled()
})

it("loads folder names without reading every document source", async () => {
  const root = request()
  root.nextUrl.searchParams.set("contents", "none")
  const response = await handleDocumentFolders(root)
  expect((await response.json()).folders).toEqual([{ ...folder, items: [] }])
  expect(mocks.library).not.toHaveBeenCalled()
  const entered = request()
  entered.nextUrl.searchParams.set("contents", folderId)
  expect((await (await handleDocumentFolders(entered)).json()).folders[0].items).toEqual(["policy:readable"])
})

it("sends nested creation to the hierarchy-aware command", async () => {
  const parentId = "00000000-0000-4000-8000-000000000004"
  const response = await handleDocumentFolders(request({ action: "create", folderId, parentId, name: "Minutes" }))
  expect(response.status).toBe(200)
  expect(mocks.rpc).toHaveBeenCalledWith("document_library_folder_command", expect.objectContaining({
    p_command: { action: "create_subfolder", folderId, parentId, name: "Minutes" },
  }))
})

it("initializes the starter folder from readable roadmap sections, including custom sections", async () => {
  mocks.library.mockImplementation(() => Response.json({ organizationId: org, userId: user, canEdit: false, publicSlug: null,
    documents: {}, policyProgramOptions: [], policyPeopleOptions: [], policyEntries: [],
    roadmapSections: ["budget", "custom", "people"].map(id => ({ id, slug: id, title: id, subtitle: "", status: "complete", lastUpdated: null, isPublic: false })),
  }))
  expect((await handleDocumentFolders(request())).status).toBe(200)
  expect(mocks.rpc.mock.calls[0][1].p_command).toEqual({ action: "list", roadmapDefaults: [...DOCUMENTS.map(doc => "upload:" + doc.kind), "roadmap:budget", "roadmap:custom"] })
})

it("checks the file's source permissions before moving it to the root", async () => {
  const move = { action: "move", item: "policy:revoked", folderId: null, fromFolderIds: [folderId] }
  expect((await handleDocumentFolders(request(move))).status).toBe(403)
  expect(mocks.rpc).not.toHaveBeenCalled()
  expect((await handleDocumentFolders(request({ ...move, item: "policy:readable" }))).status).toBe(200)
  expect(mocks.rpc).toHaveBeenCalledTimes(1)
})

it("shows empty checklist labels in the identified starter folder without disclosing private attachments in another folder", async () => {
  const other = { ...folder, id: org, items: ["upload:good-standing-certificate"] }
  mocks.rpc.mockResolvedValue({ data: { roadmapFolderId: folder.id, folders: [folder, other], canEdit: false, canManage: false } })
  const body = await (await handleDocumentFolders(request())).json()
  expect(body.folders[0].items).toContain("upload:good-standing-certificate")
  expect(body.folders[1].items).toEqual([])
  expect((await handleDocumentFolders(request({ action: "add", folderId, items: ["upload:good-standing-certificate"] }))).status).toBe(403)
})

it("withholds names and favorites for inaccessible documents and missing folders", async () => {
  mocks.rpc.mockResolvedValue({ data: { folders: [folder], canManage: false, canEdit: false,
    aliases: { "policy:readable": "Visible", "policy:revoked": "Private" },
    favorites: ["policy:revoked", "policy:readable", "folder:" + folderId, "folder:" + org] } })
  const result = await (await handleDocumentFolders(request())).json()
  expect(result.aliases).toEqual({ "policy:readable": "Visible" })
  expect(result.favorites).toEqual(["policy:readable", "folder:" + folderId])
  for (const command of [
    { action: "favorite", item: "policy:revoked", enabled: true },
    { action: "rename_file", item: "policy:revoked", previous: null, name: "Hidden" },
  ]) expect((await handleDocumentFolders(request(command))).status).toBe(403)
})
