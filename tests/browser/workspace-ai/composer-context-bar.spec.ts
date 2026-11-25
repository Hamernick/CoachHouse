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
  await openComposer(page)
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
  await expect(objectives).toHaveAccessibleDescription("1 active objective")
  expect((await objectives.boundingBox())!.y).toBeGreaterThanOrEqual(composerSurface.y + composerSurface.height)
  const restingBackground = await objectives.evaluate(element => getComputedStyle(element).backgroundColor)
  await objectives.hover()
  await expect.poll(() => objectives.evaluate(element => getComputedStyle(element).backgroundColor)).not.toBe(restingBackground)
  await message.fill("Keep this draft")
  await bar.getByRole("button", { name: "Objectives" }).click()
  await page.getByRole("searchbox", { name: "Search objectives" }).fill("workshop")
  await page.getByRole("button", { name: "Community workshop 50% work", exact: true }).click()
  await expect(page.getByTestId("opened-objective")).toHaveText("00000000-0000-4000-8000-000000000101")
  await bar.getByRole("button", { name: "Objectives" }).click()
  await page.getByRole("button", { name: "New objective" }).click()
  await expect(message).toHaveValue("/objective ")
  await message.press("Escape")
  await expect(message).toHaveValue("Keep this draft")

  await bar.getByRole("button", { name: "Files" }).click()
  await expect(page.getByRole("button", { name: "Workshop notes 1", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Workshop notes 8", exact: true })).toHaveCount(0)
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
  let savedFiles = [original]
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
  await page.route("**/api/account/workspace-notes?*", route => route.fulfill({ json: { notes: [note] } }))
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
  await files.click()
  const originalRow = page.getByRole("button", { name: /Original budget\.txt Updated/ })
  const notesRow = page.getByRole("button", { name: /Workshop notes Updated/ })
  await expect(originalRow).toBeEnabled()
  await expect(originalRow.locator("time")).toHaveAttribute("datetime", original.updatedAt)
  await originalRow.click()
  await expect.poll(() => Boolean(accessCheck)).toBe(true)
  await expect(notesRow).toBeEnabled()
  await page.getByRole("button", { name: "Open Original budget.txt full screen" }).click()
  const preview = page.getByRole("dialog", { name: original.name })
  await expect(preview.getByText("This is the selected budget.")).toBeVisible()
  const box = await preview.boundingBox()
  expect(box?.width).toBeCloseTo(page.viewportSize()!.width, 0)
  expect(box?.height).toBeCloseTo(page.viewportSize()!.height, 0)
  await expect(page.getByRole("region", { name: "Documents library" })).toHaveCount(0)
  await accessCheck!.fulfill({ json: [{ id: `file:${original.id}`, revision: original.updatedAt, title: original.name }] })
  await preview.getByRole("button", { name: "Close", exact: true }).click()
  await expect(files).toBeFocused()
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("")
  savedFiles = [
    { ...original, deletedAt: original.updatedAt },
    { ...original, id: "00000000-0000-4000-8000-000000000923", name: "Revised budget.txt", updatedAt: "2026-11-25T12:00:00Z" },
  ]
  await files.click()
  await expect(page.getByRole("button", { name: /Revised budget\.txt Updated/ })).toBeEnabled()
  await expect(page.getByRole("button", { name: /Original budget\.txt Updated/ })).toHaveCount(0)
  await page.getByRole("button", { name: "Browse all" }).click()
  const dialog = page.getByRole("dialog", { name: "Workspace files" })
  const search = dialog.getByRole("searchbox", { name: "Search workspace files" })
  await search.fill("accreditation")
  await expect(dialog.getByRole("button", { name: /Workshop notes Updated/ })).toBeEnabled()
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
  const message = page.getByRole("textbox", { name: "Message" })
  await message.fill("")
  await files.click()
  const quickSearch = page.getByRole("searchbox", { name: "Search workspace files" })
  await expect(quickSearch).toBeFocused()
  await quickSearch.press("ArrowDown")
  const quickRow = page.getByRole("button", { name: /Revised budget\.txt Updated/ })
  await expect(quickRow).toBeFocused()
  await quickRow.press("Enter")
  await expect(message).toHaveValue("@{Revised budget.txt} ")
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
  await page.getByRole("button", { name: "Community workshop 50% work", exact: true }).click()
  await expect(page.getByTestId("opened-objective")).toHaveText("00000000-0000-4000-8000-000000000101")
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
  await expect(page.getByRole("button", { name: "Annual event Not started", exact: true })).toBeVisible()
})

test("objective progress and item actions are available without opening the objective", async ({ page }) => {
  await openComposer(page)
  const message = page.getByRole("textbox", { name: "Message" })
  await message.fill("Keep this draft")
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
  const copy = picker.getByRole("button", { name: "Neighborhood workshop (copy) Not started", exact: true })
  await expect(copy.getByText("Not started")).toHaveClass("sr-only")
  await expect(picker.getByText("50% work")).toBeVisible()
  await expect(page.getByTestId("opened-objective")).toBeEmpty()
  await expect(message).toHaveValue("Keep this draft")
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
