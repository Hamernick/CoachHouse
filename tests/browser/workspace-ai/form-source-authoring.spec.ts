import { expect, test } from "@playwright/test"
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const definition = { questions: [{ id: id(90), type: "text", label: "Name", required: true }] }
const version = { schemaVersion: 1, id: id(80), formId: id(20), revision: 1, title: "Published form", description: "", definition }
const source = { formId: id(20), revision: "a".repeat(64), title: "Saved draft", description: "", definition }

test("external editor preserves its operation after a lost save reply and reloads the mobile draft", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 950 }); await page.emulateMedia({ reducedMotion: "reduce" })
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message))
  let accepted = false, attempts = 0; let saved = source
  const writes: unknown[] = []
  await page.route("**/api/public/forms/intake", async (route) => {
    const command = route.request().postDataJSON()
    if (command.action === "responses") return route.fulfill(accepted ? { json: { value: { version, permissions: { canCorrect: true, canEditDefinition: true, canManageAccess: false }, responses: [], next: null } } }
      : { status: 403, json: { error: "Form access required.", uncertain: false } })
    if (command.action === "viewer_offer") return route.fulfill({ json: { value: { invitationId: id(700), versionId: id(80), title: version.title, accepted: false, expiresAt: "2026-12-01T00:00:00Z", responsePermission: "edit" } } })
    if (command.action === "accept_viewer") { accepted = true; return route.fulfill({ json: { value: { invitationId: id(700), versionId: id(80), accepted: true } } }) }
    if (command.action === "read_form_source") return route.fulfill({ json: { value: saved } })
    expect(command.action).toBe("save_form_source"); writes.push(command)
    saved = { ...source, ...command.content, revision: "b".repeat(64) }
    // The canonical write completed, but no HTTP status/body reached the client.
    if (++attempts === 1) return route.abort("connectionreset")
    return route.fulfill({ json: { value: { formId: id(20), operationId: command.operationId, revision: saved.revision } } })
  })
  await page.goto("/?form-intake&direct-responses")
  await expect(page.getByText(/Saving changes the draft/)).toBeVisible()
  await page.getByRole("button", { name: "Accept form editing" }).click()
  await page.getByRole("button", { name: "Edit form", exact: true }).focus(); await page.keyboard.press("Enter")
  await expect(page.getByRole("heading", { name: "Edit form" })).toBeFocused()
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("New draft title")
  await page.getByRole("textbox", { name: "Question 1 label" }).fill("Full name")
  await page.getByRole("button", { name: "Duplicate question 1", exact: true }).click()
  await page.getByRole("textbox", { name: "Question 2 label" }).fill("Contact name")
  await page.getByRole("button", { name: "Reorder question 2: Contact name", exact: true }).focus()
  await page.keyboard.press("Space"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("Space")
  await expect(page.getByRole("button", { name: "Reorder question 1: Contact name", exact: true })).toBeFocused()
  await page.getByRole("button", { name: "Save form" }).click()
  await expect(page.getByRole("button", { name: "Duplicate question 1", exact: true })).toBeDisabled()
  await expect(page.getByRole("button", { name: "Reorder question 1: Contact name", exact: true })).toBeDisabled()
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toBeDisabled()
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled()
  await page.getByRole("button", { name: "Retry save" }).click()
  expect(writes[0]).toEqual(writes[1])
  await expect(page.getByRole("status")).toHaveText("Form saved. Published versions are unchanged.")
  await page.getByRole("button", { name: "Done", exact: true }).click()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Published form")
  await expect(page.getByRole("button", { name: "Edit form", exact: true })).toBeFocused()
  await page.reload(); await page.getByRole("button", { name: "Edit form", exact: true }).click()
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("New draft title")
  await expect(page.getByRole("textbox", { name: "Question 1 label" })).toHaveValue("Contact name")
  expect(saved.definition.questions.map(question => question.label)).toEqual(["Contact name", "Full name"])
  expect(saved.definition.questions[1].id).toBe(id(90))
  expect(saved.definition.questions[0].id).not.toBe(id(90))
  expect(version.definition.questions).toEqual(definition.questions)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(errors).toEqual([])
})

test("a mismatched receipt keeps the draft locked for exact retry", async ({ page }) => {
  const writes: Record<string, unknown>[] = []
  await page.route("**/api/public/forms/intake", async (route) => {
    const command = route.request().postDataJSON()
    if (command.action === "responses") return route.fulfill({ json: { value: { version, permissions: { canCorrect: true, canEditDefinition: true, canManageAccess: false }, responses: [], next: null } } })
    if (command.action === "read_form_source") return route.fulfill({ json: { value: source } })
    expect(command.action).toBe("save_form_source"); writes.push(command)
    return route.fulfill({ json: { value: { formId: source.formId, operationId: writes.length === 1 ? id(999) : command.operationId, revision: "b".repeat(64) } } })
  })
  await page.goto("/?form-intake&direct-responses")
  await page.getByRole("button", { name: "Edit form", exact: true }).click()
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Preserved draft")
  await page.getByRole("button", { name: "Save form", exact: true }).click()
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Preserved draft")
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toBeDisabled()
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled()
  await page.getByRole("button", { name: "Retry save", exact: true }).click()
  expect(writes[1]).toEqual(writes[0])
  await expect(page.getByRole("status")).toHaveText("Form saved. Published versions are unchanged.")
})

test("conflicts require saved-form review; revocation preserves drafts and blocks saving", async ({ page }) => {
  let revision = source.revision, denied = false
  const writes: { expectedRevision: string; content: { title: string } }[] = []
  await page.route("**/api/public/forms/intake", async (route) => {
    const command = route.request().postDataJSON()
    if (command.action === "responses") return route.fulfill({ json: { value: { version, permissions: { canCorrect: true, canEditDefinition: true, canManageAccess: false }, responses: [], next: null } } })
    if (denied) return route.fulfill({ status: 403, json: { error: "Form editing is unavailable. Your draft is preserved.", uncertain: false } })
    if (command.action === "read_form_source") return route.fulfill({ json: { value: { ...source, title: revision === source.revision ? source.title : "Someone else's edit", revision } } })
    expect(command.action).toBe("save_form_source"); writes.push(command); revision = "b".repeat(64)
    return route.fulfill({ status: 409, json: { error: "This form changed. Review the saved form before saving.", uncertain: false } })
  })
  await page.goto("/?form-intake&direct-responses")
  await page.getByRole("button", { name: "Edit form", exact: true }).click()
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("My draft")
  await page.getByRole("button", { name: "Save form" }).click()
  await expect(page.getByRole("button", { name: "Save form" })).toBeDisabled()
  await page.getByRole("button", { name: "Review saved form" }).click()
  await expect(page.getByRole("heading", { name: "Saved: Someone else's edit" })).toBeVisible()
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("My draft")
  await page.getByRole("button", { name: "Keep my draft" }).click()
  await page.getByRole("button", { name: "Save form" }).click()
  expect(writes[1].expectedRevision).toBe(revision); expect(writes[1].content.title).toBe("My draft")
  denied = true
  await page.getByRole("button", { name: "Review saved form" }).click()
  await expect(page.getByRole("alert")).toHaveText("Form editing is unavailable. Your draft is preserved.")
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("My draft")
  await expect(page.getByRole("button", { name: "Save form" })).toBeDisabled()
  denied = false
  await page.getByRole("button", { name: "Review saved form" }).click()
  await page.getByRole("button", { name: "Use saved form" }).click()
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Someone else's edit")
  await page.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
})

test("migrated inspector saves its source identity and refreshes without a board mutation", async ({ page }) => {
  const sourceId = id(120), commands: Record<string, unknown>[] = []
  let title = "Independent source", revision = "a".repeat(64), boardWrites = 0, loads = 0
  await page.route("**/api/public/forms/intake", async route => {
    const command = route.request().postDataJSON(); commands.push(command)
    expect(command.formId).toBe(sourceId)
    if (command.action === "recoverable_forms") return route.fulfill({ json: { value: { forms: [], next: null } } })
    if (command.action === "source_access") return route.fulfill({ json: { value: { formId: sourceId, canEdit: true, canManageAccess: false } } })
    if (command.action === "read_form_source") return route.fulfill({ json: { value: { ...source, formId: sourceId, title, revision } } })
    expect(command.action).toBe("save_form_source")
    expect(command.expectedRevision).toBe(revision)
    title = command.content.title; revision = "b".repeat(64)
    return route.fulfill({ json: { value: { formId: sourceId, operationId: command.operationId, revision } } })
  })
  await page.route("**/fixture-board-write", route => { boardWrites++; return route.fulfill({ json: { ok: false, code: "unavailable", error: "Unexpected board write" } }) })
  await page.route("**/fixture-canonical-form", route => {
    loads++
    const graph = { schemaVersion: 1, workspaceId: id(1), revision: 0, minimumBaseRevision: 0, rootId: null, receipts: [], connections: [], particles: [{
      id: id(20), workspaceId: id(1), type: "activity", title, status: "backlog", revision: 0,
      position: { x: 0, y: 0 }, positionMode: "managed", locked: false,
      createdAt: "2026-11-01T12:00:00Z", updatedAt: "2026-11-01T12:00:00Z",
      data: { template: "task", steps: [], widget: { kind: "form", definition,
        source: { schemaVersion: 1, kind: "workspace_form", organizationId: id(1), id: sourceId }, sourceRevision: revision } },
    }] }
    return route.fulfill({ json: { ok: true, value: graph } })
  })
  await page.goto("/?form-source&canonical-form")
  const input = page.getByRole("textbox", { name: "Title", exact: true })
  await expect(input).toHaveValue("Independent source")
  await expect(page.getByLabel("Draft dirty")).toHaveText("false")
  await input.fill("Saved independent source")
  await expect(page.getByLabel("Draft dirty")).toHaveText("true")
  await page.getByRole("button", { name: "Save form", exact: true }).click()
  await expect(page.getByLabel("Projection title")).toHaveText("Saved independent source")
  await expect(page.getByLabel("Draft dirty")).toHaveText("false")
  expect(commands.filter(command => command.action === "save_form_source")).toHaveLength(1)
  expect(boardWrites).toBe(0); expect(loads).toBe(1)
})

test("projection refresh neither replays an uncertain board write nor retains denied canvas data", async ({ page }) => {
  let boardWrites = 0, loads = 0
  await page.route("**/api/public/forms/intake", route => {
    const command = route.request().postDataJSON()
    const value = command.action === "recoverable_forms" ? { forms: [], next: null }
      : command.action === "source_access" ? { formId: id(120), canEdit: true, canManageAccess: false }
      : { ...source, formId: id(120) }
    return route.fulfill({ json: { value } })
  })
  await page.route("**/fixture-board-write", route => { boardWrites++; return route.fulfill({ json: { ok: false, code: "unavailable", error: "Unconfirmed board write" } }) })
  await page.route("**/fixture-canonical-form", route => { loads++; return route.fulfill({ json: { ok: false, code: "scope", error: "Canvas access revoked" } }) })
  await page.goto("/?form-source&canonical-form")
  await page.getByRole("button", { name: "Move placement", exact: true }).click()
  await expect(page.getByText("Unconfirmed board write", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Refresh projection", exact: true }).click()
  await expect(page.getByLabel("Projection refresh")).toHaveText("false")
  expect(boardWrites).toBe(1); expect(loads).toBe(0)
  // A fresh session has no uncertain write; a denied read must clear old content.
  await page.reload()
  await page.getByRole("button", { name: "Refresh projection", exact: true }).click()
  await expect(page.getByLabel("Projection title")).toHaveText("Unavailable")
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveCount(0)
  expect(loads).toBe(1); expect(boardWrites).toBe(1)
})
