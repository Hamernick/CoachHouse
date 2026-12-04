import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  client: vi.fn(),
  storageAccess: vi.fn(),
  requireStorage: vi.fn(),
  organization: vi.fn(),
  notification: vi.fn(),
  deadline: vi.fn(),
  purge: vi.fn(),
  audience: vi.fn(),
}))
vi.mock("@/features/document-editing/server", () => ({
  permanentlyPurgeDocument: mocks.purge,
  reconcileAbandonedDocumentStages: vi.fn(),
  purgeExpiredGeneratedDocuments: vi.fn(),
}))
vi.mock("@/lib/organization/document-file-audience", () => ({ filterDocumentFileAudience: mocks.audience }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: mocks.deadline, storage: mocks.client().storage }) }))
vi.mock("@/lib/supabase/route", () => ({
  createSupabaseRouteHandlerClient: mocks.client,
}))
vi.mock("@/lib/organization/active-org", () => ({
  resolveActiveOrganization: mocks.organization,
  canEditOrganization: (role: string) =>
    ["owner", "admin", "staff"].includes(role),
}))
vi.mock("@/lib/organization/document-storage-access", () => ({
  resolveOrganizationDocumentStorageAccess: mocks.storageAccess,
  requireOrganizationDocumentStorage: mocks.requireStorage,
}))
vi.mock("@/lib/notifications", () => ({
  createNotification: mocks.notification,
}))

import {
  DELETE,
  GET,
  PATCH,
  POST,
} from "@/app/api/account/organization-document-files/route"
import { MAX_BYTES } from "@/lib/organization/document-storage"

const row = {
  id: "file-1",
  name: "archive.bin",
  created_by: "org-1",
  mime_type: "application/octet-stream",
  size_bytes: 3,
  storage_path: "org-1/library/archive.bin",
  deleted_at: null as string | null,
  created_at: "2026-09-04T12:00:00Z",
  updated_at: "2026-09-04T12:00:00Z",
}

function setup(
  options: {
    storagePath?: string
    authenticated?: boolean
    deletedAt?: string | null
    updateError?: { code: string; message: string }
    insertError?: string
    storageError?: string
    userId?: string
  } = {}
) {
  mocks.audience.mockImplementation(async rows => rows)
  mocks.purge.mockResolvedValue(!options.deletedAt ? { ok: false, status: 409, error: "Move the file to Recently Deleted first." } : options.storageError ? { ok: false, status: 503, error: "Retry cleanup" } : { ok: true })
  const current = {
    ...row,
    storage_path: options.storagePath ?? row.storage_path,
    deleted_at: options.deletedAt ?? null,
  }
  const upload = vi.fn().mockResolvedValue({ error: null })
  const remove = vi.fn().mockResolvedValue({
    error: options.storageError ? { message: options.storageError } : null,
  })
  mocks.deadline.mockResolvedValue({ data: { serverNow: new Date().toISOString(), expiresAt: new Date(Date.now() + 900000).toISOString() }, error: null })
  const signed = vi.fn().mockResolvedValue({
    data: { signedUrl: `https://storage.example/file?token=a.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 899 })).toString("base64url")}.b` },
    error: null,
  })
  const eq = vi.fn()
  const deletion = vi.fn()
  const update = vi.fn()
  const from = vi.fn(() => {
    let action = "select"
    let expired = false
    const result = () => ({
      data: current,
      error:
        action === "update" && options.updateError
          ? options.updateError
          : action === "insert" && options.insertError
          ? { message: options.insertError }
          : null,
    })
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn((...args: unknown[]) => {
        eq(...args)
        return query
      }),
      is: vi.fn(() => query),
      lt: vi.fn(() => {
        expired = true
        return query
      }),
      limit: vi.fn(() => query),
      order: vi.fn(() => query),
      returns: vi.fn(async () => ({
        data: expired ? [] : [current],
        error: null,
      })),
      maybeSingle: vi.fn(async () => result()),
      single: vi.fn(async () => result()),
      insert: vi.fn((values: Partial<typeof current>) => {
        Object.assign(current, values)
        action = "insert"
        return query
      }),
      update: vi.fn((values: Partial<typeof current>) => {
        update(values)
        action = "update"
        if (!options.updateError) Object.assign(current, values)
        return query
      }),
      delete: vi.fn(() => {
        deletion()
        return query
      }),
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve(result()).then(resolve),
    }
    return query
  })
  mocks.client.mockReturnValue({
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: {
          user: options.authenticated === false ? null : { id: options.userId ?? "user-1" },
        },
        error: null,
      }),
    },
    from,
    rpc: vi.fn().mockResolvedValue({ data: true, error: null }),
    storage: {
      from: vi.fn(() => ({ upload, remove, createSignedUrl: signed })),
    },
  })
  return { upload, remove, signed, eq, deletion, update, current }
}

function uploadRequest(
  file = new File(["bin"], "archive.bin"),
  coreSectionId?: string
) {
  const form = new FormData()
  form.set("file", file)
  if (coreSectionId !== undefined) form.set("coreSectionId", coreSectionId)
  const request = new NextRequest(
    "http://localhost/api/account/organization-document-files",
    { method: "POST" }
  )
  vi.spyOn(request, "formData").mockResolvedValue(form)
  return request
}
function actionRequest(method: string, action?: string) {
  return new NextRequest(
    "http://localhost/api/account/organization-document-files",
    {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: row.id, action }),
    }
  )
}

describe("organization document file routes", () => {
  it.each([["GET", GET], ["POST", POST], ["PATCH", PATCH], ["DELETE", DELETE]] as const)("rejects changed actors before %s storage access or mutation", async (method, handler) => {
    const calls = setup({ userId: "current-user" })
    const response = await handler(new NextRequest("http://localhost/api/account/organization-document-files?expectedUserId=other-user", { method }))
    expect(response.status).toBe(401)
    expect(mocks.organization).not.toHaveBeenCalled()
    expect(mocks.audience).not.toHaveBeenCalled()
    expect(calls.signed).not.toHaveBeenCalled()
    expect(calls.upload).not.toHaveBeenCalled()
    expect(mocks.purge).not.toHaveBeenCalled()
  })
  afterEach(() => vi.unstubAllGlobals())
  it("does not sign a source denied by its folder audience", async () => {
    const calls = setup({ userId: "org-1" })
    mocks.audience.mockResolvedValue([])
    expect((await GET(new NextRequest("http://localhost/api/account/organization-document-files?id=file-1&content=1"))).status).toBe(404)
    expect(calls.signed).not.toHaveBeenCalled()
  })
  it("withholds bytes when the source audience changes during download", async () => {
    setup({ userId: "org-1" })
    vi.stubGlobal("fetch", vi.fn(async () => {
      mocks.audience.mockResolvedValue([])
      return new Response("bin")
    }))
    const response = await GET(new NextRequest("http://localhost/api/account/organization-document-files?id=file-1&content=1"))
    expect(response.status).toBe(404)
    expect(await response.text()).not.toBe("bin")
  })
  it("omits inaccessible files and their byte totals from library responses", async () => {
    setup({ userId: "org-1" })
    mocks.audience.mockResolvedValue([])
    const response = await GET(new NextRequest("http://localhost/api/account/organization-document-files"))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ files: [], quota: { usedBytes: 0 } })
    expect(response.headers.get("cache-control")).toContain("no-store")
  })
  it("reuses an unchanged listing only after checking current file access", async () => {
    setup({ userId: "org-1" })
    const url = "http://localhost/api/account/organization-document-files"
    const initial = await GET(new NextRequest(url))
    expect((await initial.json()).files[0]).toMatchObject({ isMine: true })
    const tag = initial.headers.get("etag")
    expect(tag).toBeTruthy()
    const reopen = () => GET(new NextRequest(url, { headers: { "If-None-Match": tag! } }))
    const unchanged = await reopen()
    expect(unchanged.status).toBe(304)
    expect(await unchanged.text()).toBe("")
    mocks.audience.mockResolvedValue([])
    const revoked = await reopen()
    expect(revoked.status).toBe(200)
    expect(await revoked.json()).toMatchObject({ files: [], quota: { usedBytes: 0 } })
  })
  it("delivers file bytes through the authenticated content address", async () => {
    const calls = setup({ userId: "org-1" })
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("bin", { headers: { "Content-Length": "3" } })))
    const response = await GET(new NextRequest("http://localhost/api/account/organization-document-files?id=file-1&content=1"))
    expect(response.status).toBe(200)
    expect(await response.text()).toBe("bin")
    expect(response.headers.get("cache-control")).toContain("no-store")
    expect(calls.signed).toHaveBeenCalledOnce()
    expect(response.headers.has("location")).toBe(false)
  })
  it("denies anonymous content requests before accessing Storage", async () => {
    const calls = setup({ authenticated: false })
    expect((await GET(new NextRequest("http://localhost/api/account/organization-document-files?id=file-1&content=1"))).status).toBe(401)
    expect(calls.signed).not.toHaveBeenCalled()
  })
  it("withholds a file trashed while the upstream response is arriving", async () => {
    const calls = setup({ userId: "org-1" })
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => {
      calls.current.deleted_at = new Date().toISOString()
      return new Response("bin")
    }))
    expect((await GET(new NextRequest("http://localhost/api/account/organization-document-files?id=file-1&content=1"))).status).toBe(404)
  })
  it("does not sign a file path belonging to another organization", async () => {
    const { signed } = setup({ storagePath: "other-org/library/private.pdf" })
    const result = await GET(
      new NextRequest(
        "http://localhost/api/account/organization-document-files?id=file-1"
      )
    )
    expect(result.status).toBe(404)
    expect(signed).not.toHaveBeenCalled()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.storageAccess.mockResolvedValue({ hasStorageAccess: true })
    mocks.requireStorage.mockResolvedValue({ ok: true })
    mocks.organization.mockResolvedValue({ orgId: "org-1", role: "admin" })
    mocks.notification.mockResolvedValue({ id: "notification" })
  })

  it("keeps free documents readable while rejecting every native write", async () => {
    const calls = setup()
    mocks.storageAccess.mockResolvedValue({ hasStorageAccess: false })
    mocks.requireStorage.mockResolvedValue({ error: "Upgrade required" })
    const listing = await GET(new NextRequest("http://localhost/api/account/organization-document-files"))
    expect(listing.status).toBe(200)
    expect(await listing.json()).toMatchObject({ hasStorageAccess: false, quota: { limitBytes: 0 } })
    const download = await GET(new NextRequest("http://localhost/api/account/organization-document-files?id=file-1"))
    expect(download.status).toBe(200)
    expect(calls.signed).not.toHaveBeenCalled()
    expect(await download.json()).toEqual({ url: "/api/account/organization-document-files?organizationId=org-1&id=file-1&content=1" })
    expect((await POST(uploadRequest())).status).toBe(403)
    expect((await PATCH(actionRequest("PATCH", "trash"))).status).toBe(403)
    expect((await DELETE(actionRequest("DELETE"))).status).toBe(403)
    expect(calls.upload).not.toHaveBeenCalled()
    expect(calls.update).not.toHaveBeenCalled()
    expect(calls.remove).not.toHaveBeenCalled()
  })

  it("requires authentication before uploading", async () => {
    const calls = setup({ authenticated: false })
    expect((await POST(uploadRequest())).status).toBe(401)
    expect(calls.upload).not.toHaveBeenCalled()
  })
  it("prevents read-only members from uploading", async () => {
    const calls = setup()
    mocks.organization.mockResolvedValue({ orgId: "org-1", role: "board" })
    expect((await POST(uploadRequest())).status).toBe(403)
    expect(calls.upload).not.toHaveBeenCalled()
  })
  it("accepts arbitrary files without a MIME type", async () => {
    const calls = setup()
    const response = await POST(uploadRequest())
    expect(response.status).toBe(200)
    expect((await response.json()).file.name).toBe(row.name)
    expect(calls.upload).toHaveBeenCalledWith(
      expect.stringMatching(/^org-1\/library\//),
      expect.any(Buffer),
      { contentType: "application/octet-stream", cacheControl: "0" }
    )
  })
  it.each([['42501', 403], ['40001', 409], ['PT409', 409]])('reports folder write denial %s without a server error', async (code, status) => {
    setup({ updateError: { code: String(code), message: 'Document permission changed.' } })
    const response = await PATCH(actionRequest('PATCH', 'trash'))
    expect(response.status).toBe(status)
    expect(await response.json()).toEqual({ error: 'Document permission changed.' })
  })
  it("keeps a core upload attached through listing, trash, and restore", async () => {
    const calls = setup()
    const uploaded = await POST(uploadRequest(undefined, "budget"))
    expect(uploaded.status).toBe(200)
    expect((await uploaded.json()).file.coreSectionId).toBe("budget")
    expect(calls.upload).toHaveBeenCalledWith(
      expect.stringMatching(/^org-1\/library\/core\/budget\//),
      expect.any(Buffer),
      { contentType: "application/octet-stream", cacheControl: "0" }
    )
    const listed = await GET(
      new NextRequest(
        "http://localhost/api/account/organization-document-files"
      )
    )
    expect((await listed.json()).files[0].coreSectionId).toBe("budget")
    for (const action of ["trash", "restore"]) {
      const response = await PATCH(actionRequest("PATCH", action))
      expect(response.status).toBe(200)
      expect((await response.json()).file.coreSectionId).toBe("budget")
    }
    expect(calls.eq).toHaveBeenCalledWith("org_id", "org-1")
  })
  it.each(["unknown", "../budget", "budget/../../other", " budget", ""])(
    "rejects invalid core section %s",
    async (sectionId) => {
      const calls = setup()
      expect((await POST(uploadRequest(undefined, sectionId))).status).toBe(400)
      expect(calls.upload).not.toHaveBeenCalled()
    }
  )
  it("enforces permissions and shared quota for core uploads", async () => {
    let calls = setup()
    mocks.organization.mockResolvedValue({ orgId: "org-1", role: "board" })
    expect(
      (await POST(uploadRequest(undefined, "board_strategy"))).status
    ).toBe(403)
    expect(calls.upload).not.toHaveBeenCalled()
    mocks.organization.mockResolvedValue({ orgId: "org-1", role: "admin" })
    calls = setup({
      insertError: "Organization document storage quota exceeded.",
    })
    expect(
      (await POST(uploadRequest(undefined, "board_strategy"))).status
    ).toBe(413)
    expect(calls.remove).toHaveBeenCalledWith([
      expect.stringMatching(/^org-1\/library\/core\/board_strategy\//),
    ])
  })
  it("preserves the existing per-file cap", async () => {
    const calls = setup()
    const file = new File(["x"], "large.bin")
    Object.defineProperty(file, "size", { value: MAX_BYTES + 1 })
    const response = await POST(uploadRequest(file))
    expect(response.status).toBe(400)
    expect((await response.json()).error).toContain("15 MB")
    expect(calls.upload).not.toHaveBeenCalled()
  })
  it("rejects empty files", async () => {
    setup()
    expect((await POST(uploadRequest(new File([], "empty.bin")))).status).toBe(
      400
    )
  })
  it("rolls back staged storage when the shared quota rejects metadata", async () => {
    const calls = setup({
      insertError: "Organization document storage quota exceeded.",
    })
    expect((await POST(uploadRequest())).status).toBe(413)
    expect(calls.remove).toHaveBeenCalledTimes(1)
    expect(mocks.notification).not.toHaveBeenCalled()
  })
  it("does not remove a committed upload when notifications fail", async () => {
    const calls = setup()
    mocks.notification.mockRejectedValueOnce(
      new Error("Notifications unavailable")
    )
    expect((await POST(uploadRequest())).status).toBe(200)
    expect(calls.remove).not.toHaveBeenCalled()
  })
  it("will not sign a download for a deleted file", async () => {
    const calls = setup({ deletedAt: "2026-09-04T12:00:00Z" })
    const response = await GET(
      new NextRequest(
        "http://localhost/api/account/organization-document-files?id=file-1&download=true"
      )
    )
    expect(response.status).toBe(409)
    expect(calls.signed).not.toHaveBeenCalled()
    expect(calls.eq).toHaveBeenCalledWith("org_id", "org-1")
  })
  it("does not extend retention when an already-trashed file is trashed again", async () => {
    const deletedAt = "2026-09-01T12:00:00Z"
    const calls = setup({ deletedAt })
    expect((await PATCH(actionRequest("PATCH", "trash"))).status).toBe(200)
    expect(calls.update).toHaveBeenCalledWith({ deleted_at: deletedAt })
  })
  it("restores a trashed file", async () => {
    const calls = setup({ deletedAt: "2026-09-04T12:00:00Z" })
    expect((await PATCH(actionRequest("PATCH", "restore"))).status).toBe(200)
    expect(calls.update).toHaveBeenCalledWith({ deleted_at: null })
  })
  it("requires trash before permanent deletion", async () => {
    const calls = setup()
    expect((await DELETE(actionRequest("DELETE"))).status).toBe(409)
    expect(calls.remove).not.toHaveBeenCalled()
  })
  it("retains quota metadata when permanent storage deletion fails", async () => {
    const calls = setup({
      deletedAt: "2026-09-04T12:00:00Z",
      storageError: "Storage unavailable",
    })
    expect((await DELETE(actionRequest("DELETE"))).status).toBe(503)
    expect(calls.deletion).not.toHaveBeenCalled()
  })
})
