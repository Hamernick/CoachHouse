import { expect, test, type Page, type Route } from "@playwright/test"
const userId = "00000000-0000-4000-8000-000000000001", organizationId = "00000000-0000-4000-8000-000000000002"
const profilePath = "**/api/account/organization-document-library?**"
const policy = { id: "policy-1", title: "Private policy", summary: "Private policy summary", status: "in_progress", categories: ["Board"], programId: null, personIds: [], document: null, updatedAt: "2026-11-11T00:00:00Z" }
const data = { userId, organizationId, canEdit: true, publicSlug: null,
  documents: { w9: { name: "Private W9.pdf", path: "org/w9.pdf", mime: "application/pdf" } },
  policyEntries: [policy], policyProgramOptions: [], policyPeopleOptions: [],
  roadmapSections: [{ id: "vision", title: "Private vision", subtitle: "Private vision subtitle", slug: "vision", status: "in_progress", content: "<p>Private core content</p>", hasContent: true, lastUpdated: null, isPublic: false }],
}
const focus = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")))
const invalidate = (page: Page) => page.evaluate(orgId => window.dispatchEvent(new CustomEvent("coach-house:workspace-access-changed", { detail: { orgId } })), organizationId)
const policyButton = (page: Page) => page.getByRole("button", { name: "Open Private policy", exact: true })
test.beforeEach(async ({ page }) => {
  await page.route("**/api/account/document-folders?**", route => route.fulfill({ json: { canEdit: true, canManage: true, folders: [] } }))
})
async function ready(page: Page, etag?: string, drawer = false) {
  await page.route("**/api/account/workspace-notes?**", route => route.fulfill({ json: { notes: [] } }))
  await page.route("**/api/account/organization-document-files?**", route => route.fulfill({ json: { hasStorageAccess: true, files: [], quota: { usedBytes: 0, limitBytes: 1000 } } }))
  await page.route("**/api/integrations/google-drive/connection?**", route => route.fulfill({ json: { ok: true, connection: { connected: false } } }))
  await page.route("**/api/integrations/google-drive/documents?**", route => route.fulfill({ json: { ok: true, documents: [] } }))
  await page.route("**/api/account/org-documents?**", route => route.fulfill({ status: 404, json: {} }))
  await page.route(profilePath, route => route.fulfill({ json: data, headers: etag ? { etag } : undefined }))
  await page.goto(drawer ? "/profile-library.html?drawer" : "/profile-library.html")
  await expect(policyButton(page)).toBeVisible()
  await expect(page.getByRole("button", { name: "Open Private vision", exact: true })).toBeVisible()
}
test("profile library preserves drafts across checks and withholds rows and portals on denial", async ({ page }) => {
  await ready(page)
  await policyButton(page).click()
  await page.getByLabel("Summary", { exact: true }).fill("Unsaved policy work")
  await expect(page.locator('[data-fixture-dirty="dirty"]')).toBeVisible()
  const pending: Route[] = []
  await page.route(profilePath, route => { pending.push(route) })
  await focus(page); await focus(page)
  await expect.poll(() => pending.length).toBe(1)
  const params = new URL(pending[0].request().url()).searchParams
  expect(params.get("expectedUserId")).toBe(userId); expect(params.get("organizationId")).toBe(organizationId)
  await expect(page.getByLabel("Summary", { exact: true })).toHaveValue("Unsaved policy work")
  await pending[0].fulfill({ json: { ...data, policyEntries: [{ ...policy, summary: "Collaborator update" }] } })
  await expect(page.getByLabel("Summary", { exact: true })).toHaveValue("Unsaved policy work")
  await invalidate(page)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(policyButton(page)).toHaveCount(0)
  await expect(page.getByText("Private core content", { exact: true })).toHaveCount(0)
  await expect.poll(() => pending.length).toBe(2)
  await pending[1].fulfill({ status: 403, json: {} })
  await expect(page.getByRole("status").filter({ hasText: "Documents unavailable" })).toBeVisible()
  await expect(page.locator('[data-fixture-dirty="dirty"]')).toBeVisible()
  await page.getByRole("status").filter({ hasText: "Documents unavailable" }).getByRole("button", { name: "Retry", exact: true }).click()
  await expect.poll(() => pending.length).toBe(3)
  await pending[2].fulfill({ json: data })
  await expect(page.getByLabel("Summary", { exact: true })).toHaveValue("Unsaved policy work")
})

test("hidden profile windows suspend reads and preserve the hidden policy draft", async ({ page }) => {
  await ready(page); await policyButton(page).click()
  await page.getByLabel("Summary", { exact: true }).fill("Draft before hiding")
  const pending: Route[] = []
  await page.route(profilePath, route => { pending.push(route) })
  const active = (value: boolean) => page.evaluate(value => window.dispatchEvent(new CustomEvent("fixture-window-active", { detail: value })), value)
  await active(false)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(policyButton(page)).toHaveCount(0)
  await focus(page); await invalidate(page)
  expect(pending).toHaveLength(0)
  await active(true)
  await expect.poll(() => pending.length).toBe(1)
  await pending[0].fulfill({ json: data })
  await expect(page.getByLabel("Summary", { exact: true })).toHaveValue("Draft before hiding")
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")))
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")))
  await expect.poll(() => pending.length).toBe(2)
  await pending[1].fulfill({ json: { ...data, policyEntries: [] } })
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(policyButton(page)).toHaveCount(0)
  await expect(page.locator('[data-fixture-dirty="dirty"]')).toBeVisible()
})
test("current view-only rights remove policy writes without changing the draft", async ({ page }) => {
  await ready(page); await policyButton(page).click()
  await page.getByLabel("Summary", { exact: true }).fill("Retained unsaved work")
  await page.route(profilePath, route => route.fulfill({ json: { ...data, canEdit: false } }))
  await focus(page)
  await expect(page.getByRole("button", { name: "Save policy", exact: true })).toHaveCount(0)
  await expect(page.getByRole("dialog")).toContainText("Retained unsaved work")
  await page.route(profilePath, route => route.fulfill({ json: data }))
  await focus(page)
  await expect(page.getByLabel("Summary", { exact: true })).toHaveValue("Retained unsaved work")
})
test("profile failures, timeouts and wrong response scopes discard metadata without stale resurrection", async ({ page }) => {
  await ready(page); await page.clock.install()
  const pending: Route[] = []
  await page.route(profilePath, route => { pending.push(route) })
  await focus(page); await expect.poll(() => pending.length).toBe(1)
  await page.clock.fastForward(15001)
  await expect(policyButton(page)).toHaveCount(0)
  await pending[0].fulfill({ json: data }).catch(() => {})
  await expect(policyButton(page)).toHaveCount(0)
  await page.getByRole("status").filter({ hasText: "Documents unavailable" }).getByRole("button", { name: "Retry", exact: true }).click()
  await expect.poll(() => pending.length).toBe(2)
  await pending[1].fulfill({ json: { ...data, userId: organizationId } })
  await expect(page.getByRole("status").filter({ hasText: "Documents unavailable" })).toBeVisible()
  await expect(policyButton(page)).toHaveCount(0)
  await page.getByRole("status").filter({ hasText: "Documents unavailable" }).getByRole("button", { name: "Retry", exact: true }).click()
  await expect.poll(() => pending.length).toBe(3)
  await pending[2].fulfill({ json: { ...data, policyEntries: [{}] } })
  await expect(page.getByRole("status").filter({ hasText: "Documents unavailable" })).toBeVisible()
  await page.getByRole("status").filter({ hasText: "Documents unavailable" }).getByRole("button", { name: "Retry", exact: true }).click()
  await expect.poll(() => pending.length).toBe(4)
  await pending[3].fulfill({ json: data })
  await expect(policyButton(page)).toBeVisible()
})
test("an old save response cannot repopulate a revoked profile library", async ({ page }) => {
  await ready(page); await policyButton(page).click()
  await page.getByLabel("Summary", { exact: true }).fill("Submitted policy change")
  let save: Route | undefined
  await page.route("**/api/account/org-policies", route => { save = route })
  await page.getByRole("button", { name: "Save policy", exact: true }).click()
  await expect.poll(() => save).toBeTruthy()
  await page.route(profilePath, route => route.fulfill({ status: 403, json: {} }))
  await invalidate(page)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await save!.fulfill({ json: { ok: true, policyId: policy.id } })
  await expect(policyButton(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Open Old saved response", exact: true })).toHaveCount(0)
  await expect(page.getByRole("status").filter({ hasText: "Documents unavailable" })).toBeVisible()
})
test("a replacement account cannot reuse an earlier profile response", async ({ page }) => {
  await ready(page)
  const pending: Route[] = []
  await page.route(profilePath, route => { pending.push(route) })
  await focus(page); await expect.poll(() => pending.length).toBe(1)
  await page.evaluate(scope => window.dispatchEvent(new CustomEvent("fixture-profile-scope", { detail: scope })), { userId: organizationId, organizationId: userId })
  await expect(policyButton(page)).toHaveCount(0)
  await expect.poll(() => pending.length).toBe(3)
  const query = new URL(pending[2].request().url()).searchParams
  expect(query.get("expectedUserId")).toBe(organizationId)
  expect(query.get("organizationId")).toBe(userId)
  await pending[0].fulfill({ json: data }).catch(() => {})
  for (const route of pending.slice(1)) await route.fulfill({ json: { ...data, userId: organizationId, organizationId: userId, documents: {}, roadmapSections: [], policyEntries: [] } }).catch(() => {})
  await expect(policyButton(page)).toHaveCount(0)
})

test("removed core metadata cannot survive in an open source-choice dialog", async ({ page }) => {
  await ready(page)
  await page.route(profilePath, route => route.fulfill({ json: { ...data, roadmapSections: [{ ...data.roadmapSections[0], content: "", hasContent: false }] } }))
  await focus(page)
  await expect(page.getByRole("button", { name: "Start Private vision", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Start Private vision", exact: true }).click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.route(profilePath, route => route.fulfill({ json: { ...data, roadmapSections: [] } }))
  await focus(page)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(policyButton(page)).toBeVisible()
  await expect(page.getByText("Private vision", { exact: true })).toHaveCount(0)
})

test("policy save acknowledgment refreshes through the authorized library", async ({ page }) => {
  await ready(page); await policyButton(page).click()
  await page.getByLabel("Summary", { exact: true }).fill("Saved summary")
  const calls: string[] = []
  await page.route("**/api/account/org-policies", async route => {
    calls.push("save")
    expect(route.request().postDataJSON().summary).toBe("Saved summary")
    await route.fulfill({ json: { ok: true, policyId: policy.id } })
  })
  await page.route(profilePath, route => {
    calls.push("read")
    return route.fulfill({ json: { ...data, policyEntries: [{ ...policy, title: "Canonical saved policy", summary: "Saved summary" }] } })
  })
  await page.getByRole("button", { name: "Save policy", exact: true }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Open Canonical saved policy", exact: true })).toBeVisible()
  expect(calls[0]).toBe("save"); expect(calls).toContain("read")
  await page.getByRole("button", { name: "Open Canonical saved policy", exact: true }).click()
  await expect(page.getByLabel("Summary", { exact: true })).toHaveValue("Saved summary")
})

test("policy attachment changes use the saved identity and refresh after acknowledgment", async ({ page }) => {
  await ready(page)
  let attachment: { name: string; path: string; size: number; mime: string; updatedAt: string } | null = null
  const calls: string[] = []
  await page.route(profilePath, route => route.fulfill({ json: { ...data, policyEntries: [{ ...policy, document: attachment }] } }))
  await page.route("**/api/account/org-policies", async route => {
    calls.push("save")
    await route.fulfill({ json: { ok: true, policyId: policy.id } })
  })
  await page.route("**/api/account/org-policies/document?**", async route => {
    expect(new URL(route.request().url()).searchParams.get("id")).toBe(policy.id)
    const method = route.request().method()
    if (method === "GET") return route.fulfill({ status: 404, json: { error: "Preview not part of this fixture" } })
    calls.push(method)
    attachment = method === "POST" ? { name: "Canonical.pdf", path: "org/policies/policy-1/file.pdf", size: 3, mime: "application/pdf", updatedAt: "2026-11-11T12:00:00Z" } : null
    await route.fulfill({ json: { ok: true } })
  })
  await policyButton(page).click()
  await page.getByRole("dialog").locator('input[type="file"]').setInputFiles({ name: "Submitted.pdf", mimeType: "application/pdf", buffer: Buffer.from("PDF") })
  await page.getByRole("button", { name: "Save policy", exact: true }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await page.getByRole("button", { name: "List view", exact: true }).click()
  await page.getByRole("button", { name: "Manage Private policy", exact: true }).click()
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click()
  await expect(page.getByText("Canonical.pdf", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Remove file", exact: true }).click()
  await page.getByRole("button", { name: "Save policy", exact: true }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await policyButton(page).click()
  await expect(page.getByText("No policy file attached yet.", { exact: true })).toBeVisible()
  expect(calls).toEqual(["save", "POST", "save", "DELETE"])
})

test("creates a workspace folder, organizes a document, and clears it on revocation", async ({ page }) => {
  let folders: { id: string; name: string; revision: number; items: string[] }[] = []
  let editable = true
  await page.route("**/api/account/document-folders?**", async route => {
    expect(new URL(route.request().url()).searchParams.get("canvas")).toBe("default")
    if (route.request().method() === "GET") return route.fulfill({ json: { canEdit: editable, canManage: editable, folders } })
    const command = route.request().postDataJSON()
    if (command.action === "create") folders.push({ id: command.folderId, name: command.name, revision: 1, items: [] })
    else if (command.action === "add") { folders[0].items = command.items; folders[0].revision++ }
    else if (command.action === "rename") {
      expect(command.revision).toBe(folders[0].revision)
      folders[0].name = command.name
      folders[0].revision++
    }
    else throw Error("Unexpected folder action")
    await route.fulfill({ json: { saved: true } })
  })
  await ready(page)
  await page.getByRole("button", { name: "New", exact: true }).click()
  await page.getByRole("menuitem", { name: "Folder", exact: true }).click()
  await page.getByLabel("Folder name").fill("Board papers")
  await page.getByRole("button", { name: "Create folder" }).click()
  await expect(page.getByRole("heading", { name: "Board papers" })).toBeVisible()
  const actions = page.getByRole("button", { name: "Folder actions" })
  const addFiles = page.getByRole("button", { name: "Add files", exact: true })
  await addFiles.click()
  const picker = page.getByRole("dialog", { name: "Add files to folder" })
  const search = picker.getByRole("searchbox", { name: "Search workspace files" })
  await search.fill("unmatched")
  await expect(picker.getByText("No matching files.")).toBeVisible()
  await search.fill("Private policy")
  await picker.getByRole("button", { name: "Private policy" }).click()
  await expect(policyButton(page)).toBeVisible()
  await expect(page.getByRole("button", { name: "Open Private vision" })).toHaveCount(0)
  await actions.click()
  await expect(page.getByRole("menuitem", { name: "Remove documents" })).toBeVisible()
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click()
  await page.getByLabel("Folder name").fill("Board minutes")
  await page.getByRole("button", { name: "Save name" }).click()
  await expect(page.getByRole("heading", { name: "Board minutes" })).toBeVisible()
  await actions.click()
  await page.getByRole("menuitem", { name: "Delete folder" }).click()
  await page.getByRole("dialog", { name: "Delete folder" }).getByRole("button", { name: "Cancel" }).click()
  await page.getByRole("button", { name: "Back to all files" }).click()
  await expect(page.getByRole("button", { name: "Open Private vision" })).toBeVisible()
  editable = false
  await page.reload()
  await page.getByRole("button", { name: "Board minutes", exact: true }).click()
  await expect(policyButton(page)).toBeVisible()
  await expect(actions).toHaveCount(0)
  folders[0].items = []
  await invalidate(page)
  await expect(page.getByText("This folder is empty")).toBeVisible()
  await expect(addFiles).toHaveCount(0)
  folders = []
  await invalidate(page)
  await expect(page.getByRole("heading", { name: "Board minutes" })).toHaveCount(0)
  await expect(policyButton(page)).toHaveCount(0)
})

test("reopening Documents shows existing rows before any list response and refreshes in background", async ({ page }) => {
  const etag = '"profile-library-1"'
  await ready(page, etag, true)
  await page.getByRole("button", { name: /^Close content window/ }).click()
  await expect(policyButton(page)).toHaveCount(0)
  let fileReads = 0
  page.on("request", request => {
    if (request.url().includes("/organization-document-files?organizationId=")) fileReads++
  })
  const pending = page.waitForRequest(request => request.url().includes("/organization-document-library?"))
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  await page.route(profilePath, async route => {
    await hold
    await route.fulfill({ status: 304, headers: { etag } })
  })
  await page.getByRole("tab", { name: "Files" }).click()
  await expect(policyButton(page)).toBeVisible()
  expect((await pending).headers()["if-none-match"]).toBe(etag)
  await expect(policyButton(page)).toBeVisible()
  release()
  await expect(policyButton(page)).toBeVisible()
  await expect.poll(() => fileReads).toBe(1)
})

test("a closed Documents window drops expired rows before reopening", async ({ page }) => {
  await ready(page)
  await page.clock.install()
  const active = (value: boolean) => page.evaluate(value => window.dispatchEvent(new CustomEvent("fixture-window-active", { detail: value })), value)
  await active(false)
  await expect(policyButton(page)).toHaveCount(0)
  await page.clock.fastForward(30_001)
  const pending: Route[] = []
  await page.route(profilePath, route => { pending.push(route) })
  await active(true)
  await expect.poll(() => pending.length).toBe(1)
  await expect(policyButton(page)).toHaveCount(0)
  await pending[0].fulfill({ status: 403, json: {} })
  await expect(policyButton(page)).toHaveCount(0)
})

test("creates a subfolder, drops desktop files, adds a Drive file and navigates its breadcrumbs", async ({ page }) => {
  const parentId = "00000000-0000-4000-8000-000000000021"
  const folders = [{ id: parentId, parentId: null as string | null, name: "Board", revision: 1, items: [] as string[] }]
  const uploaded: { id: string; name: string; mimeType: string; sizeBytes: number; deletedAt: null; createdAt: string; updatedAt: string }[] = []
  const driveFile = { id: "local-drive-id", name: "Agenda", mimeType: "application/pdf", webViewLink: "https://drive.google.com/open?id=agenda", modifiedAt: null, status: "available" }
  let attached = false
  await page.route("**/api/account/document-folders?**", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { canEdit: true, canManage: true, folders } })
    const command = route.request().postDataJSON()
    if (command.action === "create") {
      expect(command.parentId).toBe(parentId)
      folders.push({ id: command.folderId, parentId: command.parentId, name: command.name, revision: 1, items: [] })
    } else {
      expect(command.action).toBe("add")
      expect(command.folderId).toBe(folders[1].id)
      folders[1].items.push(...command.items)
    }
    await route.fulfill({ json: { saved: true } })
  })
  await ready(page)
  await page.route("**/api/account/organization-document-files?**", async route => {
    if (route.request().method() === "POST") {
      const index = uploaded.length + 1
      const name = "Board " + index + ".txt"
      expect(route.request().postData()).toContain(name)
      const file = { id: "upload-" + index, name, mimeType: "text/plain", sizeBytes: 5, deletedAt: null,
        createdAt: policy.updatedAt, updatedAt: policy.updatedAt }
      uploaded.push(file)
      return route.fulfill({ json: { file } })
    }
    return route.fulfill({ json: { files: uploaded, hasStorageAccess: true, quota: { usedBytes: uploaded.length * 5, limitBytes: 1000 } } })
  })
  await page.route("**/api/integrations/google-drive/connection?**", route => route.fulfill({ json: { ok: true, connection: { connected: true } } }))
  await page.route("**/api/integrations/google-drive/picker-token", route => route.fulfill({ json: { accessToken: "fixture", appId: "fixture", developerKey: "fixture" } }))
  await page.route("https://apis.google.com/js/api.js", route => route.fulfill({ contentType: "application/javascript", body: `
    window.gapi = { load: (_, {callback}) => callback() }
    window.google = { picker: { Action: { PICKED: "picked" }, ViewId: {DOCS:"docs"}, Feature: {}, DocsView: class {},
      PickerBuilder: class {
        addView(){return this} setAppId(){return this} setDeveloperKey(){return this} setOAuthToken(){return this}
        setCallback(cb){this.cb=cb;return this} enableFeature(){return this} build(){return this}
        setVisible(){this.cb({action:"picked",docs:[{id:"provider-agenda"}]})}
      }
    }}
  ` }))
  await page.route("**/api/integrations/google-drive/documents?**", route => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON().fileIds).toEqual(["provider-agenda"])
      attached = true
      return route.fulfill({ json: { ok: true, attached: 1, documentIds: [driveFile.id] } })
    }
    return route.fulfill({ json: { ok: true, documents: attached ? [driveFile] : [] } })
  })
  await invalidate(page)
  await page.getByRole("button", { name: "Board", exact: true }).click()
  const actions = page.getByRole("button", { name: "Folder actions" })
  await actions.click()
  await page.getByRole("menuitem", { name: "New subfolder" }).click()
  await page.getByLabel("Folder name").fill("Minutes")
  await page.getByRole("button", { name: "Create folder" }).click()
  const path = page.getByRole("navigation", { name: "Folder path" })
  await expect(path.getByRole("heading", { name: "Minutes" })).toBeVisible()
  await page.getByRole("button", { name: "Add files", exact: true }).click()
  const picker = page.getByRole("dialog", { name: "Add files to folder" })
  await expect(picker.getByRole("button", { name: "Add from Google Drive" })).toBeVisible()
  const chooser = page.waitForEvent("filechooser")
  await picker.getByRole("button", { name: "Upload files" }).click()
  expect((await chooser).isMultiple()).toBe(true)
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer()
    for (const n of [1, 2]) data.items.add(new File(["hello"], "Board " + n + ".txt", { type: "text/plain" }))
    return data
  })
  await page.getByText("This folder is empty").dispatchEvent("drop", { dataTransfer: transfer })
  await expect(page.getByRole("button", { name: "Open Board 2.txt", exact: true })).toBeVisible()
  await actions.click()
  await page.getByRole("menuitem", { name: "Add files from Google Drive" }).click()
  await expect(page.getByRole("button", { name: "Open Agenda", exact: true })).toBeVisible()
  expect(folders[1].items).toEqual(["uploaded:upload-1", "uploaded:upload-2", "drive:local-drive-id"])
  await path.getByRole("button", { name: "Board" }).click()
  await expect(page.getByRole("button", { name: "Minutes", exact: true })).toBeVisible()
  await expect(page.getByText("This folder is empty")).toHaveCount(0)
  await path.getByRole("button", { name: "Files" }).click()
  await expect(page.getByRole("button", { name: "Board", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Minutes", exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Open Board 2.txt", exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Open Agenda", exact: true })).toHaveCount(0)
})

for (const surface of ["standalone", "canvas"]) {
  test(`drags a file card into a folder on the ${surface} surface`, async ({ page }) => {
    const folder = { id: "00000000-0000-4000-8000-000000000021", name: "Core Documents", revision: 1, items: [] as string[] }
    const writes: string[] = []
    let held = false
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    await page.route("**/api/account/document-folders?**", async route => {
      if (route.request().method() === "GET") {
        if (writes.length && !held) { held = true; await gate }
        return route.fulfill({ json: { canEdit: true, canManage: true, folders: [folder] } })
      }
      const command = route.request().postDataJSON()
      expect(command).toEqual({ action: "move", folderId: folder.id, item: "roadmap:budget", fromFolderIds: [] })
      writes.push(command.item)
      folder.items = [command.item]
      return route.fulfill({ json: { saved: true } })
    })
    await ready(page)
    await page.route(profilePath, route => route.fulfill({ json: { ...data, roadmapSections: [
      { ...data.roadmapSections[0], id: "budget", slug: "budget", title: "Budget" },
    ] } }))
    await page.goto(surface === "canvas" ? "/profile-library.html?canvas" : "/profile-library.html")
    if (surface === "standalone") await page.getByRole("button", { name: "List view", exact: true }).click()
    const card = page.getByRole("button", { name: "Open Budget", exact: true })
    const target = page.getByRole("button", { name: "Core Documents", exact: true })
    const originalTarget = await target.elementHandle()
    if (surface === "standalone") await page.getByRole("link", { name: "Open Budget editor" }).dragTo(target)
    else await card.dragTo(target, { sourcePosition: { x: 80, y: 70 } })
    await expect.poll(() => writes).toEqual(["roadmap:budget"])
    await expect.poll(() => held).toBe(true)
    await expect(card).toHaveCount(0)
    await expect(target).toBeVisible()
    expect(await originalTarget!.evaluate(node => node.isConnected)).toBe(true)
    await target.click()
    await expect(card).toBeVisible()
    release()
    await page.reload()
    await expect(target).toBeVisible()
    await expect(card).toHaveCount(0)
    const search = page.getByRole("textbox", { name: "Search documents" })
    await search.fill("Budget")
    await expect(card).toBeVisible()
    await search.fill("")
    await expect(card).toHaveCount(0)
    await target.click()
    await expect(card).toBeVisible()
    await expect(policyButton(page)).toHaveCount(0)
  })
}

test("moves a roadmap file from its menu, then drags it out to Files", async ({ page }) => {
  const starter = { id: "00000000-0000-4000-8000-000000000031", name: "Strategic Roadmap", revision: 1, items: ["roadmap:vision"] }
  const board = { id: "00000000-0000-4000-8000-000000000032", name: "Board", revision: 1, items: [] as string[] }
  const folders = [starter, board]
  await page.route("**/api/account/document-folders?**", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { folders, canEdit: true, canManage: true } })
    const command = route.request().postDataJSON()
    expect(command.action).toBe("move")
    expect(command.fromFolderIds).toEqual(folders.filter(f => f.items.includes(command.item)).map(f => f.id))
    for (const f of folders) f.items = f.id === command.folderId ? [command.item] : []
    return route.fulfill({ json: { saved: true } })
  })
  // The seeded roadmap card starts inside the folder on first render.
  await page.route(profilePath, route => route.fulfill({ json: data }))
  await page.goto("/profile-library.html?canvas")
  const card = page.getByRole("button", { name: "Open Private vision", exact: true })
  await page.getByRole("button", { name: starter.name, exact: true }).click()
  await page.getByRole("button", { name: "Manage Private vision" }).click()
  await page.getByRole("menuitem", { name: "Move to folder", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Move Private vision" })
  await dialog.getByLabel("Destination").selectOption(board.id)
  await dialog.getByRole("button", { name: "Move", exact: true }).click()
  await expect(card).toHaveCount(0)
  const root = page.getByRole("navigation", { name: "Folder path" }).getByRole("button", { name: "Files", exact: true })
  await root.click()
  await page.getByRole("button", { name: "Board", exact: true }).click()
  await card.dragTo(root, { sourcePosition: { x: 80, y: 70 } })
  await expect(card).toHaveCount(0)
  await root.click()
  await expect(card).toBeVisible()
  await page.reload()
  await expect(card).toBeVisible()
})

test("shows the certificate upload slot and saved file only inside Strategic Roadmap", async ({ page }) => {
  const starter = { id: "00000000-0000-4000-8000-000000000031", name: "Strategic Roadmap", revision: 1, items: ["upload:good-standing-certificate"] }
  const other = { ...starter, id: "00000000-0000-4000-8000-000000000032", name: "Board", items: [] }
  await page.route("**/api/account/document-folders?**", route => route.fulfill({ json: {
    folders: [starter, other], roadmapFolderId: starter.id, canEdit: true, canManage: true,
  } }))
  await ready(page)
  const slot = page.getByRole("button", { name: "Upload Certificate of good standing", exact: true })
  const stored = page.getByRole("button", { name: "Open Certificate of good standing", exact: true })
  const search = page.getByRole("textbox", { name: "Search documents" })
  await expect(slot).toHaveCount(0)
  await search.fill("good standing")
  await expect(slot).toHaveCount(0)
  await search.fill("")
  await page.getByRole("button", { name: "Board", exact: true }).click()
  await expect(slot).toHaveCount(0)
  await page.getByRole("button", { name: "Back to all files" }).click()
  await page.getByRole("button", { name: "Strategic Roadmap", exact: true }).click()
  let uploaded = false
  await page.route(profilePath, route => route.fulfill({ json: { ...data, documents: uploaded ? {
    ...data.documents, goodStandingCertificate: { name: "certificate.pdf", path: "org/certificate.pdf", mime: "application/pdf" },
  } : data.documents } }))
  await page.route("**/api/account/org-documents?kind=good-standing-certificate", route => {
    expect(route.request().method()).toBe("POST")
    uploaded = true
    return route.fulfill({ json: { ok: true } })
  })
  const chooser = page.waitForEvent("filechooser")
  await slot.click()
  await (await chooser).setFiles({ name: "certificate.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") })
  await expect(stored).toBeVisible()
  await page.getByRole("button", { name: "Back to all files" }).click()
  await search.fill("good standing")
  await expect(stored).toHaveCount(0)
  await page.reload()
  await expect(stored).toHaveCount(0)
  await search.fill("")
  await expect(page.getByRole("button", { name: "Strategic Roadmap", exact: true })).toBeVisible()
  await expect(stored).toHaveCount(0)
  await page.getByRole("button", { name: "Strategic Roadmap", exact: true }).click()
  await expect(stored).toBeVisible()
})

test("folder tiles preview their files and distinguish empty folders from folders with children", async ({ page }, testInfo) => {
  const board = { id: "00000000-0000-4000-8000-000000000031", name: "Board", revision: 1, items: ["roadmap:vision", "policy:policy-1", "upload:w9"] }
  const empty = { ...board, id: "00000000-0000-4000-8000-000000000032", name: "Archive", items: ["upload:good-standing-certificate"] }
  await page.setViewportSize({ width: 510, height: 850 })
  await ready(page)
  const minutes = { ...empty, id: "00000000-0000-4000-8000-000000000033", parentId: board.id, name: "Minutes", items: [] }
  const year = { ...minutes, id: "00000000-0000-4000-8000-000000000034", parentId: minutes.id, name: "2026" }
  await page.route("**/api/account/document-folders?**", route => route.fulfill({ json: {
    folders: [board, empty, minutes, year], canEdit: true, canManage: true,
  } }))
  await invalidate(page)
  const group = page.getByRole("group", { name: "Folders", exact: true })
  const filledTile = group.getByRole("button", { name: "Board", exact: true })
  const emptyTile = group.getByRole("button", { name: "Archive", exact: true })
  await expect(filledTile.getByText("Private core content")).toBeVisible()
  await expect(emptyTile.locator("[data-library-surface] > svg")).toBeVisible()
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  await group.locator("..").screenshot({ animations: "disabled", path: testInfo.outputPath("folder-tiles-dark.png") })
  await page.evaluate(() => document.documentElement.classList.remove("dark"))
  await group.locator("..").screenshot({ animations: "disabled", path: testInfo.outputPath("folder-tiles-light.png") })
  await page.getByRole("textbox", { name: "Search documents" }).fill("Board")
  await expect(filledTile.getByText("Private core content")).toBeVisible()
  await page.getByRole("textbox", { name: "Search documents" }).fill("")
  await filledTile.focus()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("heading", { name: "Board", exact: true })).toBeVisible()
  await expect(group.getByRole("button", { name: "Minutes", exact: true }).getByText("2026")).toBeVisible()
})

test("folder preview cards lift and fan on hover and stay still with reduced motion", async ({ page }) => {
  await ready(page)
  const items = ["roadmap:vision", "policy:policy-1", "upload:w9"]
  const folders = items.map((_, index) => ({
    id: "00000000-0000-4000-8000-00000000003" + index,
    name: "Folder " + (index + 1), revision: 1, items: items.slice(0, index + 1),
  }))
  await page.route("**/api/account/document-folders?**", route => route.fulfill({ json: { folders, canEdit: true, canManage: true } }))
  await invalidate(page)
  for (const [index, folder] of folders.entries()) {
    const tile = page.getByRole("button", { name: folder.name, exact: true })
    const cards = tile.locator(':scope > [aria-hidden="true"] > span')
    await expect(cards).toHaveCount(index + 1)
    await tile.hover()
    await expect(cards.first()).toHaveCSS("translate", "-50% -5px")
    if (index >= 1) await expect(cards.nth(1)).toHaveCSS("rotate", "-5deg")
    if (index === 2) await expect(cards.nth(2)).toHaveCSS("rotate", "5deg")
    await page.mouse.move(0, 0)
    await expect(cards.first()).toHaveCSS("translate", "-50%")
    if (index === 2) {
      await page.emulateMedia({ reducedMotion: "reduce" })
      await tile.hover()
      await expect(cards.first()).toHaveCSS("translate", "-50%")
      await expect(cards.nth(1)).toHaveCSS("rotate", "-3deg")
      await expect(cards.nth(2)).toHaveCSS("rotate", "3deg")
    }
  }
})

test("folder and file tiles share a row, support mixed selection and manage the targeted folder", async ({ page }, testInfo) => {
  const board = { id: "00000000-0000-4000-8000-000000000041", name: "Board", revision: 1, items: [] }
  await page.route("**/api/account/document-folders?**", async route => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({ action: "rename", folderId: board.id, revision: 1, name: "Board papers" })
      board.name = "Board papers"
      return route.fulfill({ json: { saved: true } })
    }
    return route.fulfill({ json: { folders: [board], canEdit: true, canManage: true } })
  })
  await ready(page, undefined, true)
  const folder = page.getByRole("button", { name: "Board", exact: true })
  const surface = folder.locator("[data-library-surface]")
  const file = page.locator("article[data-document-id]").first()
  const fileSurface = file.locator("[data-library-surface]")
  for (const width of [1000, 430]) {
    await page.setViewportSize({ width, height: 850 })
    const a = (await surface.boundingBox())!, b = (await fileSurface.boundingBox())!
    expect(a.width / a.height).toBeCloseTo(1.4, 2)
    expect(await surface.evaluate(el => getComputedStyle(el.closest('[aria-label="Folders"]')!.parentElement!).gridTemplateColumns.split(" ").length)).toBe(width > 600 ? 3 : 2)
    expect(Math.abs(a.width - b.width)).toBeLessThan(1)
    await expect.poll(() => surface.evaluate(el => {
      const firstFile = document.querySelector("article[data-document-id] [data-library-surface]")!
      return Math.abs(el.getBoundingClientRect().y - firstFile.getBoundingClientRect().y)
    })).toBeLessThan(1)
    expect((await file.getByRole("heading").boundingBox())!.y).toBeGreaterThan(b.y + b.height)
  }
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  await folder.hover()
  const select = page.getByRole("button", { name: "Select Board", exact: true })
  await expect(select.locator("span")).toHaveCSS("background-color", "rgb(189, 189, 189)")
  await select.click()
  await page.mouse.move(0, 0)
  const checked = page.getByRole("button", { name: "Deselect Board", exact: true })
  await expect(checked).toHaveAttribute("aria-pressed", "true")
  await expect(checked).toHaveCSS("opacity", "1")
  await expect(checked.locator("span")).toHaveCSS("background-color", "rgb(255, 255, 255)")
  await expect(checked.locator("svg")).toHaveCSS("color", "rgb(0, 0, 0)")
  await expect.poll(() => surface.evaluate(el => getComputedStyle(el, "::after").borderTopWidth)).toBe("2px")
  const toolbar = page.getByRole("toolbar", { name: "Selected document actions" })
  await expect(toolbar.getByRole("button", { name: "Open folder" })).toBeVisible()
  await page.getByRole("button", { name: "Select Private policy", exact: true }).first().click()
  const selectedFile = page.locator('article[data-selected="true"]')
  expect(await selectedFile.locator("[data-library-surface]").evaluate(el => getComputedStyle(el, "::after").borderColor)).toBe("rgb(255, 255, 255)")
  await selectedFile.screenshot({ path: testInfo.outputPath("selected-file.png") })
  await expect(toolbar).toContainText("2 selected")
  await expect(toolbar.getByRole("button", { name: /Delete/ })).toBeDisabled()
  await toolbar.getByRole("button", { name: "Clear selection" }).click()
  await page.getByRole("button", { name: "Manage Board" }).focus()
  await page.keyboard.press("Enter")
  await expect(page.getByRole("menuitem", { name: "Delete folder", exact: true })).toBeVisible()
  await expect(page.getByRole("menuitem", { name: "Share" })).toHaveCount(0)
  await page.getByRole("menu").screenshot({ path: testInfo.outputPath("folder-menu.png") })
  await page.getByRole("menuitem", { name: "Rename" }).click()
  await page.getByLabel("Folder name").fill("Board papers")
  await page.getByRole("button", { name: "Save name" }).click()
  await expect(page.getByRole("button", { name: "Board papers", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Manage W-9 form" }).click()
  await expect(page.getByRole("menuitem", { name: "Delete", exact: true })).toBeVisible()
  await expect(page.getByRole("menuitem", { name: "Download" })).toBeVisible()
  await expect(page.getByRole("menuitem", { name: "Share" })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(policyButton(page)).toBeVisible()
})

test("text and CSV thumbnails replace loading previews with scoped file content", async ({ page }, testInfo) => {
  await ready(page)
  const files = ["Notes.md", "Contacts.csv", "Community pantry.webp"].map((name, i) => ({
    id: String(i + 1), name, mimeType: ["text/markdown", "text/csv", "image/webp"][i], sizeBytes: 100, deletedAt: null,
    createdAt: "2026-11-26T12:00:00Z", updatedAt: "2026-11-26T12:00:00Z",
  }))
  await page.route("**/api/account/organization-document-files?**", route => {
    const params = new URL(route.request().url()).searchParams
    if (!params.has("id")) return route.fulfill({ json: { hasStorageAccess: true, files, quota: { usedBytes: 200, limitBytes: 1000 } } })
    expect(params.get("organizationId")).toBe(organizationId)
    return route.fulfill({ json: { url: "/sample-bytes/" + params.get("id") } })
  })
  await page.route("**/api/account/document-folders?**", route => route.fulfill({ json: {
    canEdit: true, canManage: true, folders: [{ id: "00000000-0000-4000-8000-000000000041", name: "Board papers", revision: 1, items: ["roadmap:vision"] }],
  } }))
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route("**/sample-bytes/3", route => route.fulfill({ path: "public/images/public-map/guides/chicago-food-access-cover.webp", contentType: "image/webp" }))
  await page.route(/\/sample-bytes\/[12]$/, async route => {
    expect(route.request().headers().range).toBe("bytes=0-8191")
    await gate
    await route.fulfill({ body: route.request().url().endsWith("/2") ? 'Name,Role\n"Casey, Jr.",Treasurer' : "Annual planning notes" })
  })
  await invalidate(page)
  const card = page.locator('article[data-document-id="uploaded:2"]')
  await expect(card.locator(".motion-safe\\:animate-pulse")).toBeVisible()
  const before = await card.boundingBox()
  release()
  await expect(card.getByRole("cell", { name: "Casey, Jr." })).toBeVisible()
  await expect(page.getByText("Annual planning notes")).toBeVisible()
  expect(await card.boundingBox()).toEqual(before)
  const image = page.getByRole("img", { name: "Community pantry.webp preview" })
  await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await expect(image).toHaveCSS("object-fit", "contain")
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  await page.locator("#documents-index").screenshot({ path: testInfo.outputPath("files-dark.png"), animations: "disabled" })
})

test("Drive selection badges toggle independently of missing or loaded file previews", async ({ page }, testInfo) => {
  await ready(page)
  const sources = [
    ["doc", "Strategy Doc", "application/vnd.google-apps.document"],
    ["pdf", "Brandbook.pdf", "application/pdf"],
    ["sheet", "Annual budget", "application/vnd.google-apps.spreadsheet"],
    ["word", "Board letter.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ]
  await page.route("**/api/integrations/google-drive/documents?**", route => route.fulfill({
    json: { ok: true, documents: sources.map(([id, name, mimeType]) => ({ id, name, mimeType, status: "available", modifiedAt: null, webViewLink: "https://drive.google.com/open?id=" + id })) },
  }))
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route("**/api/integrations/google-drive/documents/*/preview?**", async route => {
    await gate
    if (route.request().url().includes("/sheet/")) {
      return route.fulfill({ path: "public/images/public-map/guides/chicago-food-access-cover.webp", contentType: "image/webp" })
    }
    return route.fulfill({ status: 404 })
  })
  await invalidate(page)
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  const card = (id: string) => page.locator(`article[data-document-id="drive:${id}"]`)
  const paper = (id: string) => card(id).locator("[data-preview-paper=true]")
  for (const [id, name] of sources) {
    await expect(paper(id)).toBeVisible()
    await expect(card(id).getByRole("button", { name: "Select " + name, exact: true })).toHaveCSS("opacity", "1")
  }
  for (const id of ["doc", "sheet"]) await expect(paper(id).locator("span")).toHaveCSS("background-image", /url\(/)
  await expect(paper("pdf").locator("svg")).toHaveClass(/text-red-/)
  await expect(paper("word").locator("svg")).toHaveClass(/text-blue-/)
  release()
  await expect(card("sheet").getByRole("img", { name: "Annual budget preview" })).toHaveCSS("opacity", "1")
  await expect(paper("sheet")).toHaveCount(0)
  await expect(paper("pdf")).toBeVisible()
  for (const [id, name] of sources) {
    const select = card(id).getByRole("button", { name: "Select " + name, exact: true })
    await expect(select.locator("span > span")).toHaveCSS("background-image", /url\(/)
    await select.click()
    const checked = card(id).getByRole("button", { name: "Deselect " + name, exact: true, pressed: true })
    await expect(checked.locator("svg")).toBeVisible()
    await expect(checked.locator("span > span")).toHaveCount(0)
    await checked.press("Space")
    await expect(select).toHaveAttribute("aria-pressed", "false")
  }
  await page.getByRole("textbox", { name: "Search documents" }).focus()
  await page.mouse.move(0, 0)
  await card("doc").screenshot({ path: testInfo.outputPath("drive-doc.png") })
  await card("pdf").screenshot({ path: testInfo.outputPath("drive-pdf.png") })
  await page.route("**/api/integrations/google-drive/documents/doc?**", route => route.fulfill({
    headers: { "Content-Disposition": "attachment; filename*=UTF-8''Strategy%20Doc.docx" },
    body: "Drive export bytes",
  }))
  const pendingDownload = page.waitForEvent("download")
  await card("doc").getByRole("button", { name: "Manage Strategy Doc" }).click()
  await page.getByRole("menuitem", { name: "Download", exact: true }).click()
  const result = await pendingDownload
  expect(result.suggestedFilename()).toBe("Strategy Doc.docx")
  expect(await (await import("node:fs/promises")).readFile((await result.path())!, "utf8")).toBe("Drive export bytes")
})

test("file menus persist workspace names and personal favorites, download full files and nested folders, and move folders", async ({ page }) => {
  const { readFile } = await import("node:fs/promises")
  const { unzipSync, strFromU8 } = await import("fflate")
  await ready(page)
  const board = { id: "00000000-0000-4000-8000-000000000071", parentId: null as string | null, name: "Board", revision: 1, items: ["roadmap:vision"] }
  const sub = { ...board, id: "00000000-0000-4000-8000-000000000072", parentId: board.id, name: "Minutes", items: ["uploaded:file1"] }
  const dest = { ...board, id: "00000000-0000-4000-8000-000000000073", name: "Archive", items: [] }
  const aliases: Record<string,string> = {}
  const favorites = new Set<string>()
  await page.route("**/api/account/document-folders?**", async route => {
    if (route.request().method() === "POST") {
      const c = route.request().postDataJSON()
      if (c.action === "favorite") { if (c.enabled) favorites.add(c.item); else favorites.delete(c.item) }
      else if (c.action === "rename_file") { expect(c.previous).toBe(null); aliases[c.item] = c.name }
      else if (c.action === "move_folder") { expect(c.folderId).toBe(board.id); expect(c.revision).toBe(1); board.parentId = c.parentId; board.revision++ }
      else throw Error("Unexpected command")
      return route.fulfill({ json: { saved: true } })
    }
    return route.fulfill({ json: { canEdit: true, canManage: true, aliases, favorites: [...favorites], folders: [board, sub, dest] } })
  })
  const file = { id:"file1", name:"Minutes.pdf", mimeType:"application/pdf", sizeBytes:12, deletedAt:null, createdAt:"2026-11-26", updatedAt:"2026-11-26" }
  await page.route("**/api/account/organization-document-files?**", route => route.fulfill({
    json: new URL(route.request().url()).searchParams.has("id") ? { url: "/fixture-file-bytes" } : { hasStorageAccess:true, files:[file], quota:{usedBytes:12,limitBytes:200} }
  }))
  await page.route("**/fixture-file-bytes", route => route.fulfill({body:"%PDF-fixture"}))
  await invalidate(page)
  const button = (name: string) => page.getByRole("button",{name,exact:true})
  const menu = async (name: string, action: string) => { await button("Manage " + name).press("Enter"); await page.getByRole("menuitem",{name:action,exact:true}).click() }
  await menu("Board","Add to Favorites")
  await page.getByRole("tab",{name:"Favorites"}).click()
  await expect(button("Archive")).toHaveCount(0)
  await button("Board").click()
  await menu("Private vision","Rename")
  await page.getByLabel("File name").fill("Strategy")
  await button("Save name").click()
  await expect(button("Open Strategy")).toBeVisible()
  await menu("Strategy","Add to Favorites")
  await page.reload()
  await page.getByRole("tab",{name:"Favorites"}).click()
  await expect(button("Open Strategy")).toBeVisible()
  const download = async (name: string) => {
    const event = page.waitForEvent("download")
    await menu(name,"Download")
    const result = await event
    return { name:result.suggestedFilename(), bytes:await readFile((await result.path())!) }
  }
  const search = page.getByRole("textbox", { name: "Search documents" })
  await search.fill("Strategy")
  await expect(button("Open Strategy")).toBeVisible()
  await search.fill("")
  const doc = await download("Strategy")
  expect(doc.name).toBe("Strategy.html")
  expect(doc.bytes.toString()).toContain("Private core content")
  const archive = await download("Board")
  expect(archive.name).toBe("Board.zip")
  const entries = unzipSync(archive.bytes)
  expect(strFromU8(entries["Board/Minutes/Minutes.pdf"])).toBe("%PDF-fixture")
  expect(strFromU8(entries["Board/Strategy.html"])).toContain("Private core content")
  await menu("Board","Move to folder")
  const dialog = page.getByRole("dialog",{name:"Move Board"})
  await expect(dialog.getByRole("option",{name:"Board / Minutes"})).toHaveJSProperty("disabled", true)
  await dialog.getByLabel("Destination").selectOption(dest.id)
  await dialog.getByRole("button",{name:"Move",exact:true}).click()
  await page.getByRole("tab",{name:"All",exact:true}).click()
  await expect(button("Board")).toHaveCount(0)
  await button("Archive").click()
  await expect(button("Board")).toBeVisible()
})

test("list view aligns folders and files, reveals actions, and fits a narrow window", async ({ page }, testInfo) => {
  await ready(page)
  const folder = { id: "00000000-0000-4000-8000-000000000091", name: "Board papers", revision: 1, items: [] }
  await page.route("**/api/account/document-folders?**", route => route.fulfill({ json: { folders: [folder], canEdit: true, canManage: true } }))
  await page.route("**/api/account/organization-document-files?**", route => route.fulfill({ json: {
    hasStorageAccess: true, quota: { usedBytes: 2048, limitBytes: 4096 },
    files: [{ id: "one", name: "Minutes.pdf", mimeType: "application/pdf", sizeBytes: 2048, isMine: true, createdAt: "2026-11-24", updatedAt: "2026-11-24", deletedAt: null }],
  } }))
  await page.goto("/profile-library.html?canvas")
  await page.getByRole("button", { name: "List view" }).click()
  const files = page.locator("#documents-index")
  const folderRow = files.getByRole("group", { name: "Folders" }).locator(":scope > div").first()
  const fileRow = files.locator('article[data-document-id="uploaded:one"]')
  const add = files.getByRole("button", { name: "Add Minutes.pdf to…", exact: true })
  await expect(add).toHaveAttribute("aria-haspopup", "menu")
  for (const width of [1100, 740, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(fileRow).toContainText("2.0 KB")
    await expect(folderRow).toContainText("0 items")
    const rect = (el: typeof fileRow) => el.evaluate(node => {
      const { x, width, height } = node.getBoundingClientRect()
      return { x, width, height }
    })
    expect(await rect(folderRow)).toEqual(await rect(fileRow))
    expect(await files.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    if (width > 600) {
      const identity = fileRow.getByText("You", { exact: true })
      await expect(identity).toBeVisible()
      expect((await identity.boundingBox())!.x).toBe((await folderRow.getByText("Workspace", { exact: true }).boundingBox())!.x)
    }
    else await expect(fileRow.getByText("You", { exact: true })).toBeHidden()
  }
  await page.setViewportSize({ width: 1100, height: 900 })
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  await folderRow.hover()
  await expect(folderRow.getByRole("button", { name: "Manage Board papers" })).toHaveCSS("opacity", "1")
  const checkHighlight = async () => {
    const highlight = await folderRow.evaluate(el => {
      const fill = getComputedStyle(el, "::before")
      return { top: fill.top, bottom: fill.bottom, color: fill.backgroundColor, divider: getComputedStyle(el, "::after").opacity }
    })
    expect(highlight).toMatchObject({ top: "3px", bottom: "4px", divider: "1" })
    expect(highlight.color).not.toBe("rgba(0, 0, 0, 0)")
  }
  await checkHighlight()
  await files.screenshot({ path: testInfo.outputPath("files-list.png") })
  await folderRow.getByRole("button", { name: "Select Board papers" }).click()
  await expect(folderRow.getByRole("button", { name: "Deselect Board papers" })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "Clear selection" }).focus()
  await page.mouse.move(0, 0)
  await checkHighlight()
  await page.getByRole("button", { name: "Clear selection" }).click()
  await fileRow.getByRole("button", { name: "Manage Minutes.pdf" }).press("Enter")
  await expect(page.getByRole("menuitem", { name: "Download", exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await folderRow.getByRole("button", { name: "Board papers", exact: true }).click()
  await expect(page.getByRole("button", { name: "Back to all files" })).toBeVisible()
})
