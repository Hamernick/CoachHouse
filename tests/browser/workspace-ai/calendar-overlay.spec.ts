import { expect, test } from "@playwright/test"

for (const width of [1100, 390]) test(`Calendar centers in the Tools frame at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 950 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.goto("/?revisions&staging-quote&chat=managed&visible-placement&context-pickers&document-library-files")
  const frame = page.locator("[data-workspace-chat-panel-host]")
  await page.getByRole("button", { name: "Tools", exact: true }).click()
  const tools = (await frame.getByRole("region", { name: "Workspace tools" }).boundingBox())!
  await page.getByRole("button", { name: "Show calendar" }).click()
  const calendar = frame.getByRole("region", { name: "Workspace calendar" })
  await expect(calendar).toBeVisible()
  const body = page.locator('[data-chat-calendar-slot] button[aria-expanded=true]')
  const contentId = await body.getAttribute("aria-controls")
  const content = page.locator(`[id="${contentId}"]`)
  await expect(content.getByRole("button").first()).toBeVisible()
  const layout = await content.evaluate(el => {
    const card = el.firstElementChild as HTMLElement
    const area = el.getBoundingClientRect(), box = card.getBoundingClientRect()
    return { width: card.offsetWidth, x: box.x + box.width / 2 - area.x - area.width / 2,
      y: box.y + box.height / 2 - area.y - area.height / 2, fits: box.height < area.height }
  })
  expect(layout.width).toBeLessThanOrEqual(376)
  expect(Math.abs(layout.x)).toBeLessThan(1)
  if (layout.fits) expect(Math.abs(layout.y)).toBeLessThan(1)
  const calendarBounds = (await calendar.boundingBox())!
  expect(calendarBounds.width).toBeCloseTo(tools.width, 0)
  expect(calendarBounds.height).toBeCloseTo(tools.height, 0)
  await calendar.getByRole("button", { name: "Back to chat" }).press("Enter")
  const show = page.getByRole("button", { name: "Show calendar" })
  await expect(show).toBeFocused()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("coach-house:workspace-calendar-open", {
    cancelable: true, detail: { at: new Date(2031, 5, 12).getTime() },
  })))
  await expect(calendar).toContainText("2031")
  await content.getByRole("button", { name: "Go to today" }).press("Escape")
  await expect(show).toBeFocused()
})
