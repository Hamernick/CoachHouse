import { expect, test } from "@playwright/test"

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const version = { schemaVersion: 1, id: id(80), formId: id(20), revision: 1, title: "Sign up", description: "", definition: { questions: [{ id: id(90), type: "text", label: "Name", required: true }] } }
const now = "2026-11-01T12:00:00Z"

for (const status of [401, 403]) test(`uncertain correction retains its exact request through ${status} and restored access`, async ({ page }) => {
  let row = { id: id(91), versionId: version.id, revision: 1, submittedAt: now, updatedAt: now, answers: [{ questionId: id(90), value: "Joan" }] }
  const writes: Record<string, unknown>[] = []
  let effects = 0
  await page.route("**/api/public/forms/intake", async route => {
    const command = route.request().postDataJSON()
    if (command.action === "responses") return route.fulfill({ json: { value: {
      version, permissions: { canCorrect: true, canManageAccess: false }, responses: [row], next: null,
    } } })
    expect(command.action).toBe("correct")
    writes.push(command)
    if (writes.length === 1) {
      effects++
      row = { ...row, revision: 2, answers: [{ questionId: id(90), value: command.value }] }
      return route.abort("connectionreset") // Saved; receipt never reached the browser.
    }
    if (writes.length === 2) return route.fulfill({ status, json: { error: "Restore access before retrying.", uncertain: false } })
    expect(command).toEqual(writes[0]) // Recovery must reuse the committed operation.
    return route.fulfill({ json: { value: row } })
  })
  await page.goto("/?form-intake&direct-responses")
  await page.getByRole("button", { name: "Edit Name" }).click()
  const input = page.getByRole("textbox", { name: "Name (required)", exact: true })
  await input.fill("Joanne")
  await page.getByRole("button", { name: "Save", exact: true }).click()
  await page.getByRole("button", { name: "Retry save", exact: true }).click()
  await expect(page.getByText("Restore access before retrying.", { exact: true })).toBeVisible()
  await expect(input).toHaveValue("Joanne")
  await expect(input).toBeDisabled()
  await expect(page.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled()
  await expect(page.getByRole("button", { name: "Export all responses (CSV)" })).toBeDisabled()
  await page.getByRole("button", { name: "Retry save", exact: true }).click()
  await expect(page.getByRole("button", { name: "Edit Name" })).toHaveText("Joanne")
  expect(writes).toHaveLength(3)
  expect(writes[1]).toEqual(writes[0]); expect(writes[2]).toEqual(writes[0])
  expect(effects).toBe(1)
  await expect(page.getByRole("button", { name: "Export all responses (CSV)" })).toBeEnabled()
  await page.reload()
  await expect(page.getByRole("button", { name: "Edit Name" })).toHaveText("Joanne")
})
