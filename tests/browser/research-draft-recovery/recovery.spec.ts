import { expect, test, type Page } from "@playwright/test"

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const draft = (title: string) => ({ version: 4, title, summary: "", decisions: [], addedItems: [], removedKeys: [],
  items: [{ key: "first", title: "Note", description: `${title} body`, dependsOn: [] }] })
const state = async (page: Page) => JSON.parse(await page.getByTestId("state").textContent() ?? "{}")

test("returning to a saved run during another read reloads its checkpoint and ignores the late read", async ({ page }) => {
  let aReads = 0
  let release: () => void = () => undefined
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route("**/fixture-draft", async route => {
    const request = route.request().postDataJSON()
    if (request.id === id(4)) await gate
    else aReads++
    await route.fulfill({ json: { checkpoint: { revision: request.id === id(3) ? 5 : 8,
      draft: draft(request.id === id(3) ? "A saved" : "B saved"), attempted: false } } })
  })
  await page.goto("/")
  await expect.poll(() => state(page)).toMatchObject({ ready: true, revision: 5, restored: "A saved" })
  await page.getByRole("button", { name: "Open B" }).click()
  await expect.poll(() => state(page)).toMatchObject({ selected: "B", busy: true })
  await page.getByRole("button", { name: "Open A" }).click()
  await expect.poll(() => aReads).toBe(2)
  await expect.poll(() => state(page)).toMatchObject({ selected: "A", ready: true, revision: 5, restored: "A saved" })
  const lateResponse = page.waitForResponse(response => response.url().endsWith("/fixture-draft") && response.request().postDataJSON().id === id(4))
  release()
  await (await lateResponse).finished()
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  expect(await state(page)).toMatchObject({ selected: "A", ready: true, revision: 5, restored: "A saved" })
})

test("temporary source withholding keeps the current draft and exact uncertain-save identity", async ({ page }) => {
  const writes: unknown[] = []
  let reads = 0
  await page.route("**/fixture-draft", async route => {
    const { input } = route.request().postDataJSON()
    if (!input) { reads++; await route.fulfill({ json: { checkpoint: { revision: 5, draft: draft("A saved"), attempted: false } } }); return }
    writes.push(input)
    await route.fulfill({ json: writes.length === 1 ? { error: "Reply lost" } : {
      checkpoint: { revision: input.revision + 1, draft: input.draft, attempted: input.attempted },
    } })
  })
  await page.goto("/")
  await expect.poll(() => state(page)).toMatchObject({ ready: true, revision: 5 })
  await page.getByRole("button", { name: "Save", exact: true }).click()
  await expect.poll(() => state(page)).toMatchObject({ uncertain: true })
  await page.getByRole("button", { name: "Withhold result" }).click()
  await page.getByRole("button", { name: "Open A" }).click()
  await page.getByRole("button", { name: "Retry", exact: true }).click()
  await expect.poll(() => state(page)).toMatchObject({ ready: true, revision: 6, uncertain: false, draft: { title: "Edited body" } })
  expect(reads).toBe(1)
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual(writes[0])
})
