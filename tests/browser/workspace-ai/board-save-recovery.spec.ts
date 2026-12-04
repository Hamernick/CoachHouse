import { test, expect } from "@playwright/test"

test("a dropped card keeps its position through failed saves, retry, reload and another drag", async ({ page }) => {
  let positionAttempts = 0, layoutAttempts = 0, commits = 0
  await page.route("**/__fixture/board-save/*", async route => {
    const position = route.request().url().endsWith("/position")
    if (position ? ++positionAttempts === 1 : ++layoutAttempts === 1) return route.abort()
    if (position) await new Promise(resolve => setTimeout(resolve, 800)) // Slower than the layout debounce.
    const state = route.request().postDataJSON()
    state.updatedAt = new Date().toISOString()
    await page.evaluate(value => localStorage.setItem("saved-board", JSON.stringify(value)), state)
    commits++
    await route.fulfill({ json: { ok: true, boardState: state } })
  })
  await page.goto("/?board-save")
  const move = page.getByRole("button", { name: "Move card" })
  await move.waitFor()
  const start = Number(await page.locator("output").innerText())
  await move.click()
  const retry = page.getByRole("button", { name: "Retry", exact: true })
  await expect(retry).toBeVisible()
  await expect(page.locator("output")).toHaveText(String(start + 30))
  expect(commits).toBe(0)
  await retry.click()
  await expect.poll(() => commits).toBe(1)
  await page.waitForTimeout(750) // A confirmed layout must stay clean past the autosave debounce.
  expect(layoutAttempts).toBe(2)
  await page.reload()
  await expect(page.locator("output")).toHaveText(String(start + 30))
  await move.click()
  await expect.poll(() => positionAttempts).toBe(2)
  await expect.poll(() => commits).toBe(2)
  await page.waitForTimeout(700) // Let the full-layout debounce expire after the position receipt.
  expect(layoutAttempts).toBe(2)
})
