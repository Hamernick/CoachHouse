import { expect, test, type Route } from "@playwright/test"
import type { OrganizationDocumentFile } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-organization-document-files"
import { scope } from "./fixture-data"

const documents = Array.from({ length: 8 }, (_, index) => ({
  id: `document:source-${index + 1}`,
  revision: "1",
  title: `Workshop notes ${index + 1}`,
  group: "Documents",
  available: true,
}))
const uploaded = {
  id: "file:budget", revision: "1", title: "Budget.csv", group: "Documents", available: true,
}

async function openComposer(page: import("@playwright/test").Page, native = false, files = [...documents, uploaded]) {
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: {
    maximumCredits: 10, availableCredits: 0, tariffVersion: "fixture-v1",
    ...(native ? { billingMode: "staging_allowance", nativeContext: true } : {}),
  } }))
  await page.route("**/__fixture/composer-context", route => {
    const { query } = route.request().postDataJSON()
    return route.fulfill({ json: {
      items: files.filter(item => item.title.toLowerCase().includes(query)),
      unavailable: [],
    } })
  })
  await page.route("**/__fixture/composer-context-check", route => route.fulfill({ json: route.request().postDataJSON().references }))
  await page.goto("/?revisions&staging-quote&chat=managed&visible-placement&context-pickers")
}

test("choose an objective and add a file from the list or grid browser", async ({ page }) => {
  let sends = 0
  await page.route("**/api/workspace-ai/chatkit", route => { sends++; return route.abort() })
  const extraFiles = Array.from({ length: 10 }, (_, i) => ({
    ...documents[0], id: `document:extra-${i}`, title: `Board packet ${i + 1}`,
  }))
  await openComposer(page, false, [...documents, uploaded, ...extraFiles])
  const bar = page.locator("[data-composer-context-bar]")
  const message = page.getByRole("textbox", { name: "Message" })
  await expect(bar).toBeVisible()
  const composer = page.locator("[data-composer-surface]")
  await expect(bar).toHaveCSS("border-top-width", "0px")
  await expect(bar).not.toHaveCSS("border-top-left-radius", "0px")
  await expect(composer).toHaveCSS("border-bottom-color", "rgba(0, 0, 0, 0)")
  const composerSurface = (await composer.boundingBox())!
  const shelf = (await bar.boundingBox())!
  expect(shelf.x).toBeGreaterThan(composerSurface.x)
  expect(shelf.width).toBeLessThan(composerSurface.width)
  expect(shelf.y).toBeLessThan(composerSurface.y + composerSurface.height)
  const objectives = bar.getByRole("button", { name: "Objectives", exact: true })
  await expect(objectives).toHaveText("Objectives")
  expect((await objectives.boundingBox())!.y).toBeGreaterThanOrEqual(composerSurface.y + composerSurface.height)
  const restingBackground = await objectives.evaluate(element => getComputedStyle(element).backgroundColor)
  await objectives.hover()
  await expect(page.getByRole("tooltip", { name: "Objectives", exact: true })).toBeVisible()
  await expect.poll(() => objectives.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(restingBackground)
  await message.fill("Keep this draft")
  await bar.getByRole("button", { name: "Objectives" }).click()
  await page.getByRole("searchbox", { name: "Search objectives" }).fill("workshop")
  await page.getByText("Community workshop", { exact: true }).click()
  await expect(page.getByRole("searchbox", { name: "Search objectives" })).toBeVisible()
  await page.getByRole("searchbox", { name: "Search objectives" }).fill("")
  await page.getByRole("button", { name: "New objective" }).click()
  await expect(message).toHaveValue("/objective ")
  await message.press("Escape")
  await expect(message).toHaveValue("Keep this draft")

  await bar.getByRole("button", { name: "Files" }).click()
  await expect(page.getByRole("button", { name: "Workshop notes 1", exact: true })).toBeVisible()
  const quickList = page.getByRole("list", { name: "Files" })
  await expect(quickList.getByRole("listitem")).toHaveCount(19)
  await quickList.hover()
  await page.mouse.wheel(0, 1200)
  await expect.poll(() => quickList.evaluate(list => list.scrollTop)).toBeGreaterThan(0)
  await quickList.getByRole("button", { name: "Board packet 10", exact: true }).click()
  await expect(message).toHaveValue("Keep this draft @{Board packet 10} ")
  await message.fill("Keep this draft")
  await bar.getByRole("button", { name: "Files" }).click()
  await page.getByRole("button", { name: "Browse all" }).click()
  const dialog = page.getByRole("dialog", { name: "Workspace files" })
  await expect(dialog.getByRole("button", { name: "Workshop notes 8" })).toBeVisible()
  const view = dialog.getByRole("button", { name: "Grid view" })
  await expect(view).toHaveAttribute("aria-pressed", "false")
  await view.click()
  await expect(view).toHaveAttribute("aria-pressed", "true")
  await view.click()
  await expect(view).toHaveAttribute("aria-pressed", "false")
  const search = dialog.getByRole("searchbox", { name: "Search workspace files" })
  await search.fill("no such file")
  await expect(dialog.getByText("No matching files")).toBeVisible()
  await dialog.getByRole("button", { name: "Clear search" }).click()
  await expect(search).toHaveValue("")
  await expect(search).toBeFocused()
  await search.fill("budget")
  await dialog.getByRole("button", { name: "Budget.csv" }).click()
  await expect(dialog).toBeHidden()
  await expect(message).toBeFocused()
  await expect(message).toHaveValue("Keep this draft @{Budget.csv} ")
  await bar.getByRole("button", { name: "Files" }).click()
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Upload file" }).click()
  await chooser
  expect(sends).toBe(0)
})

test("Files keeps rows usable while searching contents and checking a selected file", async ({ page }) => {
  const original: OrganizationDocumentFile = {
    id: "00000000-0000-4000-8000-000000000921", name: "Original budget.txt", mimeType: "text/plain", sizeBytes: 256,
    createdAt: "2026-11-24T12:00:00Z", updatedAt: "2026-11-24T12:00:00Z", deletedAt: null,
  }
  let showFolders!: () => void
  const folderResponse = new Promise<void>(resolve => { showFolders = resolve })
  await page.route("**/api/account/document-folders?*", async route => {
    await folderResponse
    await route.fulfill({ json: { canEdit: true, canManage: true, folders: [] } })
  })
  let savedFiles = [original]
  let reusedNotes = 0
  const note = {
    id: "organization-note:00000000-0000-4000-8000-000000000922", title: "Workshop notes", summary: "The accreditation date is in spring.", updatedAt: original.updatedAt,
    source: { kind: "organization_note", organizationId: scope.organizationId, noteId: "00000000-0000-4000-8000-000000000922" },
  }
  await page.route("**/api/account/organization-document-library?*", route => route.fulfill({ json: {
    ...scope, canEdit: true, documents: {}, policyEntries: [], policyProgramOptions: [], policyPeopleOptions: [],
    roadmapSections: [], publicSlug: null,
  } }))
  await page.route("**/api/account/organization-document-files?*", route => {
    const url = new URL(route.request().url())
    expect(url.searchParams.get("organizationId")).toBe(scope.organizationId)
    if (url.searchParams.get("id") === original.id)
      return route.fulfill({ json: { url: "/__fixture/quick-file-original" } })
    expect(url.searchParams.get("expectedUserId")).toBe(scope.userId)
    return route.fulfill({ json: { files: savedFiles, hasStorageAccess: true, quota: { usedBytes: 256, limitBytes: 10_000 } } })
  })
  await page.route("**/__fixture/quick-file-original", route => route.fulfill({ contentType: "text/plain", body: "This is the selected budget." }))
  await page.route("**/api/account/workspace-notes?*", route => {
    const etag = '"notes-1"'
    if (route.request().headers()["if-none-match"] === etag) {
      reusedNotes++
      return route.fulfill({ status: 304, headers: { etag } })
    }
    return route.fulfill({ json: { notes: [note] }, headers: { etag } })
  })
  await page.route("**/api/integrations/google-drive/connection?*", route => route.fulfill({ json: { ok: true, connection: { connected: false } } }))
  await page.route("**/api/integrations/google-drive/documents?*", route => route.fulfill({ json: { ok: true, documents: [] } }))
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 0, tariffVersion: "fixture-v1" } }))
  let accessCheck: Route | undefined
  await page.route("**/__fixture/composer-restore", route => {
    const { references: [reference] } = route.request().postDataJSON()
    if (reference.id === `file:${original.id}`) { accessCheck = route; return }
    const row = savedFiles.find(file => `file:${file.id}` === reference.id && file.updatedAt === reference.revision && !file.deletedAt)
    return route.fulfill({ json: row ? [{ ...reference, title: row.name }] : [] })
  })
  let contentSearch: Route | undefined
  await page.route("**/__fixture/composer-file-contents", route => {
    if (route.request().postDataJSON().query === "scholarships") { contentSearch = route; return }
    return route.fulfill({ json: [] })
  })
  await page.route("**/__fixture/composer-context-check", route => route.fulfill({ json: route.request().postDataJSON().references }))
  await page.goto("/?revisions&staging-quote&chat=managed&visible-placement&context-pickers&document-library-files")
  const files = page.getByRole("button", { name: "Files", exact: true })
  const attachFile = async () => {
    await page.getByRole("button", { name: "Add files and more" }).click()
    await page.getByRole("menuitem", { name: "Attach workspace file" }).click()
  }
  await expect(page.getByRole("tab", { name: "Files", exact: true })).toHaveCount(0)
  const message = page.getByRole("textbox", { name: "Message" })
  await message.fill("Keep this draft")
  const chatFrame = page.locator("[data-workspace-chat-frame]")
  const chatWidth = (await chatFrame.boundingBox())!.width
  const composer = page.getByRole("form", { name: "Chat composer" })
  const composerBefore = (await composer.boundingBox())!
  await files.focus()
  await files.press("Enter")
  await expect(page.getByRole("tabpanel", { name: "Files" })).toBeVisible()
  const library = chatFrame.getByRole("region", { name: "Workspace files" })
  const back = library.getByRole("button", { name: "Back to chat" })
  await expect(back).toBeFocused()
  const loading = library.getByRole("status", { name: "Loading files" })
  await expect(loading).toBeVisible()
  await expect(library.locator("[data-slot=skeleton]").first()).toBeVisible()
  await expect(message).toBeEditable()
  await message.fill("Edited while browsing files")
  await expect(files).toHaveAttribute("aria-expanded", "true")
  expect((await composer.boundingBox())!.y).toBeCloseTo(composerBefore.y, 0)
  showFolders()
  await expect(loading).toHaveCount(0)
  expect((await library.boundingBox())!.width).toBeCloseTo(chatWidth, 0)
  await expect.poll(() => library.boundingBox()).toEqual(await chatFrame.boundingBox())
  const desktopFiles = (await library.boundingBox())!
  expect(desktopFiles.y + desktopFiles.height).toBeLessThanOrEqual((await composer.boundingBox())!.y)
  await expect(page.getByRole("dialog", { name: "Choose file" })).toHaveCount(0)
  const searchFiles = library.getByRole("textbox", { name: "Search documents" })
  await searchFiles.fill("Workshop notes")
  await page.route("**/__fixture/organization-note", route => route.fulfill({ json: { ok: true, value: {
    organizationId: scope.organizationId, noteId: note.source.noteId, body: { content: "Full workshop note body" },
    updatedAt: note.updatedAt, revision: "1".repeat(64), canEdit: true,
  } } }))
  let noteUploads = 0
  await page.route("**/api/workspace-ai/attachments", route => {
    expect(route.request().postDataBuffer()?.toString()).toContain("Full workshop note body")
    noteUploads++
    return route.fulfill({ json: { name: "Workshop notes.txt", reference: { id: note.source.noteId, revision: note.source.noteId } } })
  })
  const noteAdd = library.getByRole("button", { name: "Add Workshop notes to…" })
  await noteAdd.focus()
  await noteAdd.press("Enter")
  await expect(page.getByRole("menuitem")).toHaveCount(2)
  await expect(page.getByRole("menuitem", { name: "Add to Workspace" })).toBeEnabled()
  await page.getByRole("menuitem", { name: "Add to chat", exact: true }).click()
  const attachment = page.getByRole("button", { name: "Remove Workshop notes.txt" })
  await expect(attachment).toBeVisible()
  expect(noteUploads).toBe(1)
  await expect(message).toHaveValue("Edited while browsing files")
  await attachment.click()
  await searchFiles.fill("budget")
  const viewport = page.viewportSize()!
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => (await library.boundingBox())!.width).toBeLessThan(chatWidth)
  expect(await library.boundingBox()).toEqual(await chatFrame.boundingBox())
  const mobileFiles = (await library.boundingBox())!
  expect(mobileFiles.y + mobileFiles.height).toBeLessThanOrEqual((await composer.boundingBox())!.y)
  await expect(message).toBeEditable()
  await page.setViewportSize(viewport)
  await back.click()
  await expect(files).toBeFocused()
  await expect(message).toHaveValue("Edited while browsing files")
  await files.click()
  await expect(searchFiles).toHaveValue("budget")
  await expect(loading).toHaveCount(0)
  const addBudget = library.getByRole("button", { name: "Add Original budget.txt to…" })
  await addBudget.focus()
  await addBudget.press("Enter")
  await page.getByRole("menuitem", { name: "Add to chat", exact: true }).click()
  await expect.poll(() => Boolean(accessCheck)).toBe(true)
  await accessCheck!.fulfill({ json: [{ id: `file:${original.id}`, revision: original.updatedAt, title: original.name }] })
  const menuAccessCheck = accessCheck
  await expect(message).toHaveValue("Edited while browsing files @{Original budget.txt} ")
  await back.press("Escape")
  await expect(files).toBeFocused()
  await message.fill("")
  await expect(page.getByRole("tabpanel", { name: "Files" })).toHaveCount(0)
  await attachFile()
  const originalRow = page.getByRole("button", { name: /Original budget\.txt Updated/ })
  const notesRow = page.getByRole("button", { name: /Workshop notes Updated/ })
  await expect(originalRow).toBeEnabled()
  await expect(originalRow.locator("time")).toHaveAttribute("datetime", original.updatedAt)
  await originalRow.click()
  await expect.poll(() => Boolean(accessCheck && accessCheck !== menuAccessCheck)).toBe(true)
  await expect(notesRow).toBeEnabled()
  await page.getByRole("button", { name: "Open Original budget.txt full screen" }).click()
  const preview = page.getByRole("dialog", { name: original.name })
  await expect(preview.getByText("This is the selected budget.")).toBeVisible()
  const box = await preview.boundingBox()
  expect(box?.width).toBeCloseTo(page.viewportSize()!.width, 0)
  expect(box?.height).toBeCloseTo(page.viewportSize()!.height, 0)
  await expect(page.getByRole("tabpanel", { name: "Files" })).toHaveCount(0)
  await accessCheck!.fulfill({ json: [{ id: `file:${original.id}`, revision: original.updatedAt, title: original.name }] })
  await preview.getByRole("button", { name: "Close", exact: true }).click()
  await expect(files).toBeFocused()
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("")
  savedFiles = [
    { ...original, deletedAt: original.updatedAt },
    { ...original, id: "00000000-0000-4000-8000-000000000923", name: "Revised budget.txt", updatedAt: "2026-11-25T12:00:00Z" },
  ]
  await attachFile()
  await expect(page.getByRole("button", { name: /Revised budget\.txt Updated/ })).toBeEnabled()
  await expect(page.getByRole("button", { name: /Original budget\.txt Updated/ })).toHaveCount(0)
  await page.getByRole("button", { name: "Browse all" }).click()
  const dialog = page.getByRole("dialog", { name: "Workspace files" })
  const search = dialog.getByRole("searchbox", { name: "Search workspace files" })
  await search.fill("accreditation")
  await expect(dialog.getByRole("button", { name: /Workshop notes Updated/ })).toBeEnabled()
  expect(reusedNotes).toBeGreaterThan(0)
  await search.fill("scholarships")
  await expect.poll(() => Boolean(contentSearch)).toBe(true)
  const revised = savedFiles[1]
  await contentSearch!.fulfill({ json: [{ id: `file:${revised.id}`, revision: revised.updatedAt }] })
  const revisedRow = dialog.getByRole("button", { name: /Revised budget\.txt Updated/ })
  await expect(revisedRow).toBeEnabled()
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect(revisedRow).toBeEnabled()
  await revisedRow.click()
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("@{Revised budget.txt} ")
  await message.fill("")
  await attachFile()
  const quickSearch = page.getByRole("searchbox", { name: "Search workspace files" })
  await expect(quickSearch).toBeFocused()
  await quickSearch.press("ArrowDown")
  const quickRow = page.getByRole("button", { name: /Revised budget\.txt Updated/ })
  await expect(quickRow).toBeFocused()
  await quickRow.press("Enter")
  await expect(message).toHaveValue("@{Revised budget.txt} ")

  await page.route("**/api/account/organization-document-library?*", route => route.fulfill({ json: {
    ...scope, canEdit: true, documents: {}, policyEntries: [], policyProgramOptions: [], policyPeopleOptions: [], publicSlug: null,
    roadmapSections: [{ id: "values", slug: "values", title: "Values", subtitle: "", status: "in_progress",
      hasContent: true, content: "<p>Community first.</p>", lastUpdated: original.updatedAt, isPublic: false }],
  } }))
  await page.route("**/workspace/roadmap/values?*", route => route.fulfill({ contentType: "text/html", body: "<title>Values</title>" }))
  await attachFile()
  await page.getByRole("button", { name: "Open Values full screen" }).click()
  await expect(page).toHaveURL(/\/workspace\/roadmap\/values\?returnTo=/)
  expect(page.context().pages()).toHaveLength(1)
})

test("reload keeps Accelerator by Files and Tasks by Tools while chat loads and sends from the open library", async ({ page }) => {
  const url = "/?revisions&staging-quote&chat=managed&visible-placement&context-pickers&document-library-files"
  const topFiles = page.getByRole("tab", { name: "Files", exact: true })
  const message = page.getByRole("textbox", { name: "Message" })
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 30, tariffVersion: "fixture-v1" } }))
  await page.goto(url)
  await expect(message).toBeEditable()
  let resumeChat!: () => void
  const history = new Promise<void>(resolve => { resumeChat = resolve })
  await page.route("**/__fixture/conversation", async route => {
    await history
    await route.fulfill({ json: { entries: [] } })
  })
  await page.addInitScript(() => {
    const oldTab = "[data-workspace-top-navigation]"
    new MutationObserver(records => {
      if (records.some(record => Array.from(record.addedNodes).some(node =>
        node instanceof Element && (node.matches(oldTab) || node.querySelector(oldTab))
      ))) document.documentElement.dataset.sawOldRailControl = "true"
    }).observe(document, { childList: true, subtree: true })
  })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.reload()
  const placeholder = page.getByRole("group", { name: "Loading chat composer" })
  await expect(placeholder).toBeVisible()
  await expect(topFiles).toHaveCount(0)
  const rail = page.locator("[data-workspace-top-navigation]")
  const tasks = page.getByRole("button", { name: "Tasks", exact: true })
  const taskPanel = page.getByRole("region", { name: "Tasks", exact: true })
  const accelerator = page.getByRole("button", { name: "Accelerator", exact: true })
  const acceleratorPanel = page.getByRole("tabpanel", { name: "Accelerator", exact: true })
  const besideFiles = page.locator('[data-composer-context-bar] button[data-setup-guide-tab="documents"] + button[data-setup-guide-tab="accelerator"]')
  const besideTools = page.locator('[data-composer-start] button[aria-label="Tools"] + button[aria-label="Tasks"]')
  await expect(rail).toHaveCount(0)
  await expect(besideTools).toBeVisible()
  await placeholder.getByRole("button", { name: "Tasks", exact: true }).click()
  const taskWindow = taskPanel.getByRole("region", { name: "My tasks" })
  await expect(taskWindow).toBeVisible()
  const taskSize = (await taskWindow.boundingBox())!
  await expect(tasks).toHaveAttribute("aria-controls", (await taskPanel.getAttribute("id"))!)
  await expect(besideFiles).toHaveText("Accelerator")
  await expect(besideFiles).toBeVisible()
  await placeholder.getByRole("button", { name: "Accelerator", exact: true }).click()
  await expect(taskPanel).toBeHidden()
  await expect(acceleratorPanel.getByRole("heading", { name: "Accelerator lessons" })).toBeVisible()
  await expect(accelerator).toHaveAttribute("aria-controls", (await acceleratorPanel.getAttribute("id"))!)
  await expect(accelerator).toHaveAttribute("aria-expanded", "true")
  await expect(page.locator("[data-workspace-chat-panel-host]")).toBeHidden()
  const tools = page.getByRole("button", { name: "Tools", exact: true })
  const toolWindow = page.locator("[data-workspace-chat-frame]").getByRole("region", { name: "Workspace tools" })
  await expect(page.getByRole("tab", { name: "Tools", exact: true })).toHaveCount(0)
  await tools.hover()
  await expect(page.getByRole("tooltip", { name: "Tools", exact: true })).toBeVisible()
  await placeholder.getByRole("button", { name: "Tools", exact: true }).click()
  await expect(toolWindow.getByRole("heading", { name: "Plugins" })).toBeVisible()
  const toolSize = (await toolWindow.boundingBox())!
  expect(toolSize.width).toBeCloseTo(taskSize.width, 0)
  expect(toolSize.height).toBeCloseTo(taskSize.height, 0)
  await expect(acceleratorPanel).toBeHidden()
  await expect(toolWindow.getByRole("button", { name: "Back to chat" })).toBeFocused()
  const filesButton = page.getByRole("button", { name: "Files", exact: true })
  const filesIcon = filesButton.locator("svg")
  await expect(filesIcon).toHaveAttribute("fill", "none")
  await placeholder.getByRole("button", { name: "Files", exact: true }).click()
  await expect(filesIcon).toHaveAttribute("fill", "currentColor")
  const library = page.locator("[data-workspace-chat-frame]").getByRole("region", { name: "Workspace files" })
  await expect(library).toBeVisible()
  const fileSize = (await library.boundingBox())!
  expect(fileSize.width).toBeCloseTo(taskSize.width, 0)
  expect(fileSize.height).toBeCloseTo(taskSize.height, 0)
  await expect(page.locator("[data-workspace-chat-panel-host]")).toHaveCSS("animation-name", "none")
  resumeChat()
  await expect(message).toBeEditable()
  await expect(besideFiles).toBeVisible()
  await expect(besideTools).toBeVisible()
  await expect(tasks).toHaveCount(1)
  await expect(filesIcon).toHaveAttribute("fill", "currentColor")
  await expect(library).toBeVisible()
  await expect(topFiles).toHaveCount(0)
  await filesButton.hover()
  await expect(page.getByRole("tooltip", { name: "Files", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Send message" }).hover()
  await expect(page.getByRole("tooltip", { name: "Send", exact: true })).toBeVisible()
  await message.fill("Keep this draft")
  await message.press("Tab")
  await expect(page.getByRole("button", { name: "Add files and more" })).toBeFocused()
  await expect(page.getByRole("tooltip", { name: "Add", exact: true })).toBeVisible()
  await expect(page.locator('[aria-label="Add files and more"] + [data-composer-panel-controls] > button[aria-label="Tools"]:first-child')).toBeVisible()
  await tools.click()
  await expect(library).toBeHidden()
  await expect(toolWindow.getByRole("heading", { name: "Plugins" })).toBeVisible()
  await expect(message).toHaveValue("Keep this draft")
  await toolWindow.getByRole("button", { name: "Back to chat" }).press("Escape")
  await expect(tools).toBeFocused()
  await expect(toolWindow).toBeHidden()
  await accelerator.hover()
  await expect(page.getByRole("tooltip", { name: "Accelerator", exact: true })).toBeVisible()
  await accelerator.press("Enter")
  await expect(acceleratorPanel).toBeVisible()
  await expect(message).toHaveValue("Keep this draft")
  await tasks.press("Enter")
  await expect(tasks).toHaveAttribute("aria-expanded", "true")
  await expect(taskPanel.getByRole("region", { name: "My tasks" })).toBeVisible()
  await expect(acceleratorPanel).toBeHidden()
  await taskPanel.getByRole("button", { name: "Add", exact: true }).press("Escape")
  await expect(tasks).toBeFocused()
  await expect(taskPanel).toBeHidden()
  await filesButton.click()
  await page.route("**/api/workspace-ai/chatkit", route => route.fulfill({ status: 503, json: { error: "Fixture unavailable" } }))
  await message.fill("Draft a thank-you note")
  const sent = page.waitForRequest("**/api/workspace-ai/chatkit")
  await page.getByRole("button", { name: "Send message" }).click()
  await sent
  await expect(library).toBeHidden()
  await expect(filesIcon).toHaveAttribute("fill", "none")
  await expect(message).toBeVisible()
  await expect(page.locator("html")).not.toHaveAttribute("data-saw-old-rail-control", "true")
})

test("use Objectives and Files while writing an objective", async ({ page }) => {
  await openComposer(page)
  const message = page.getByRole("textbox", { name: "Message" })
  const objectives = page.getByRole("button", { name: "Objectives", exact: true })
  const files = page.getByRole("button", { name: "Files", exact: true })
  await page.route("**/api/workspace-ai/attachments", route => route.fulfill({ json: {
    name: "agenda.txt",
    reference: { id: "00000000-0000-4000-8000-000000000901", revision: "00000000-0000-4000-8000-000000000902" },
  } }))

  await message.fill("Keep this draft")
  await objectives.click()
  await page.getByRole("button", { name: "New objective" }).click()
  await expect(message).toHaveValue("/objective ")
  await message.fill("/objective Neighborhood plan")
  await objectives.click()
  await page.getByText("Community workshop", { exact: true }).click()
  await expect(page.getByRole("searchbox", { name: "Search objectives" })).toBeVisible()
  await objectives.click()
  await files.click()
  await page.getByRole("button", { name: "Workshop notes 1", exact: true }).click()
  await expect(message).toHaveValue("/objective Neighborhood plan")

  await files.click()
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Upload file" }).click()
  await (await chooser).setFiles({ name: "agenda.txt", mimeType: "text/plain", buffer: Buffer.from("Agenda") })
  await expect(page.getByRole("button", { name: "Remove agenda.txt" })).toBeVisible()
  await expect(message).toHaveValue("/objective Neighborhood plan")
  await message.press("Escape")
  await expect(message).toHaveValue("Keep this draft @{Workshop notes 1} ")

  await message.fill("/objective Annual event")
  await objectives.click()
  await page.getByRole("button", { name: "New objective" }).click()
  await expect(message).toHaveValue("/objective Annual event")
  await files.click()
  await page.getByRole("button", { name: "Workshop notes 2", exact: true }).click()
  await expect(message).toHaveValue("/objective Annual event")
  await page.getByRole("button", { name: "Add objective", exact: true }).click()
  await expect(message).toHaveValue("@{Workshop notes 2} ")
  await objectives.click()
  await expect(page.getByText("Annual event", { exact: true })).toBeVisible()
})

test("Objectives counts saved edits and remembers which updates were read", async ({ page }) => {
  await openComposer(page)
  const trigger = page.getByRole("button", { name: "Objectives", exact: true })
  await expect(trigger).toHaveText("Objectives")
  await trigger.click()
  const picker = page.getByRole("dialog", { name: "Choose objective" })
  for (const [original, next] of [["Community workshop", "Workshop outline"], ["Workshop outline", "Workshop agenda"]]) {
    await picker.getByRole("button", { name: "Options for " + original }).click()
    await page.getByRole("menuitem", { name: "Rename" }).click()
    const name = picker.getByRole("textbox", { name: "Work item name" })
    await name.fill(next)
    await name.press("Enter")
    await expect(picker.getByRole("button", { name: "Options for " + next })).toBeVisible()
  }
  await page.reload()
  await expect(trigger).toHaveAccessibleDescription("2 unread objective updates")
  await trigger.click()
  await page.keyboard.press("Escape")
  await expect(trigger).toHaveText("Objectives")
  await page.reload()
  await expect(trigger).toHaveText("Objectives")
})

test("objective progress and item actions are available without opening the objective", async ({ page }) => {
  await openComposer(page)
  const message = page.getByRole("textbox", { name: "Message" })
  const originalDraft = "Keep this draft"
  await message.fill(originalDraft)
  await page.getByRole("button", { name: "Objectives", exact: true }).click()
  const picker = page.getByRole("dialog", { name: "Choose objective" })
  await expect(picker.getByText("50% work")).toBeVisible()
  await picker.getByRole("button", { name: "Options for Community workshop" }).press("Enter")
  await page.getByRole("menuitem", { name: "Rename" }).click()
  const title = picker.getByRole("textbox", { name: "Work item name" })
  await title.fill("Neighborhood workshop")
  await title.press("Enter")
  const options = picker.getByRole("button", { name: "Options for Neighborhood workshop" })
  await expect(options).toBeVisible()
  await options.click()
  await page.getByRole("menuitem", { name: "Delete" }).click()
  const confirmation = page.getByRole("alertdialog", { name: "Delete work item?" })
  await expect(confirmation).toContainText("Neighborhood workshop")
  await confirmation.getByRole("button", { name: "Cancel" }).click()
  await expect(options).toBeVisible()
  await options.click()
  await page.getByRole("menuitem", { name: "Duplicate" }).click()
  await expect(picker.getByRole("button", { name: "Options for Neighborhood workshop (copy)" })).toBeVisible()
  const copy = picker.getByRole("listitem").filter({ has: picker.getByText("Neighborhood workshop (copy)", { exact: true }) })
  await expect(copy.getByText("Not started")).toHaveClass("sr-only")
  await expect(picker.getByText("50% work")).toBeVisible()
  await expect(message).toHaveValue(originalDraft)
})

test("native document mode only offers permitted files and keeps its one-document limit", async ({ page }) => {
  await openComposer(page, true)
  const files = page.getByRole("button", { name: "Files", exact: true })
  await files.click()
  const search = page.getByRole("searchbox", { name: "Search workspace files" })
  await search.fill("budget")
  await expect(page.getByText("No matching files", { exact: true })).toBeVisible()
  await search.fill("workshop notes 1")
  await page.getByRole("button", { name: "Workshop notes 1" }).click()
  await files.click()
  await search.fill("workshop notes 2")
  await page.getByRole("button", { name: "Workshop notes 2" }).click()
  await expect(page.getByRole("alert")).toContainText("Remove the selected document")
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("@{Workshop notes 1} ")
})

test("the empty file browser keeps its layout and offers upload", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openComposer(page, false, [])
  await page.getByRole("button", { name: "Files", exact: true }).click()
  await page.getByRole("button", { name: "Browse all" }).click()
  const dialog = page.getByRole("dialog", { name: "Workspace files" })
  await expect(dialog.getByText("No files available")).toBeVisible()
  await expect(dialog.getByText("Upload a file to add it to your message.")).toBeVisible()
  expect((await dialog.boundingBox())!.height).toBeGreaterThan(300)
  const chooser = page.waitForEvent("filechooser")
  await dialog.getByRole("button", { name: "Upload file" }).click()
  await chooser
  await expect(dialog).toBeHidden()
})
