import { randomUUID } from "node:crypto"
import { expect, test, type BrowserContext, type CDPSession, type Locator, type Page } from "@playwright/test"

const fixtureName = "Disposable Workspace Performance Fixture"
const panelSelector = '[data-workspace-organization-drawer-panel="true"]'
const cardSelector = '[data-workspace-card="organization-overview"]'

test.skip(process.env.WORKSPACE_MEMBER_JOURNEY !== "1", "Requires a disposable local workspace.")

async function editLink(page: Page) {
  const card = page.locator(cardSelector)
  if (await page.evaluate(() => matchMedia("(hover: hover)").matches)) await card.hover()
  return card.getByRole("link", { name: "Edit Organization", exact: true })
}

async function openEditor(page: Page) {
  await (await editLink(page)).click()
  const panel = page.locator(panelSelector)
  await expect(panel.locator('input[name="name"]')).toHaveValue(fixtureName)
  return panel
}

async function allowLocalRequests(context: BrowserContext) {
  await context.route(/^https?:\/\//, (route) => {
    const host = new URL(route.request().url()).hostname
    return ["localhost", "127.0.0.1"].includes(host) ? route.continue() : route.abort()
  })
}

async function measurePan(page: Page, android: CDPSession | undefined) {
  const pane = page.locator('[data-workspace-canvas-flow-frame="true"] .react-flow__pane')
  const start = await pane.evaluate((element) => {
    const box = element.getBoundingClientRect()
    for (const row of [0.2, 0.4, 0.6, 0.8]) {
      for (const column of [0.1, 0.3, 0.5, 0.7]) {
        const x = box.left + box.width * column
        const y = box.top + box.height * row
        if (document.elementFromPoint(x, y) === element) return { x, y }
      }
    }
    throw new Error("Seed the board with an exposed canvas area for panning.")
  })
  const viewport = page.locator('[data-workspace-canvas-flow-frame="true"] .react-flow__viewport')
  const transform = () => viewport.evaluate((element) => getComputedStyle(element).transform)
  const initial = await transform()
  const sample = await page.evaluateHandle(() => {
    const intervals: number[] = []
    let last: number | undefined
    const tick = (now: number) => {
      if (last !== undefined) intervals.push(now - last)
      last = now
      frame = requestAnimationFrame(tick)
    }
    let frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      return intervals
    }
  })
  if (android) await android.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] })
  else {
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
  }
  for (let step = 1; step <= 20; step++) {
    const point = { x: start.x + step * 3, y: start.y }
    if (android) await android.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] })
    else await page.mouse.move(point.x, point.y)
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
  }
  if (android) await android.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  else await page.mouse.up()
  const intervals = await sample.evaluate((stop) => stop())
  await sample.dispose()
  await expect.poll(transform).not.toBe(initial)
  expect(intervals.length).toBeGreaterThan(1)
  return intervals
}

test("pan, zoom, edit, save, and reopen the member organization card", async ({ page, context, browser }, testInfo) => {
  await allowLocalRequests(context)
  const android = testInfo.project.name === "android" ? await context.newCDPSession(page) : undefined
  if (android) {
    await android.send("Emulation.setCPUThrottlingRate", { rate: 4 })
    await android.send("Network.enable")
    await android.send("Network.emulateNetworkConditions", {
      offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 100_000,
    })
  }

  const started = performance.now()
  await page.goto("/workspace", { waitUntil: "domcontentloaded" })
  const edit = await editLink(page)
  await edit.click({ trial: true })
  const firstUsableCardMs = Math.round(performance.now() - started)
  const panFrameIntervalsMs = await measurePan(page, android)

  const viewport = page.locator('[data-workspace-canvas-flow-frame="true"] .react-flow__viewport')
  const readZoom = () => viewport.evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a)
  const beforeZoom = await readZoom()
  await page.getByRole("button", { name: "Zoom in", exact: true }).click()
  await expect.poll(readZoom).toBeGreaterThan(beforeZoom)
  await page.getByRole("button", { name: "Zoom out", exact: true }).click()

  const panel = await openEditor(page)
  const tagline = panel.locator('input[name="tagline"]')
  const original = await tagline.inputValue()
  const marker = `Performance fixture ${randomUUID()}`
  await tagline.fill("")
  await tagline.pressSequentially(marker)
  const { baseURL, viewport: size, userAgent, isMobile, hasTouch, deviceScaleFactor, storageState } = testInfo.project.use
  const fresh = await browser.newContext({
    baseURL, viewport: size, userAgent, isMobile, hasTouch, deviceScaleFactor, storageState,
    serviceWorkers: "block",
  })
  await allowLocalRequests(fresh)
  const readback = await fresh.newPage()
  const openPersisted = async () => {
    await readback.goto("/workspace", { waitUntil: "domcontentloaded" })
    return openEditor(readback)
  }
  let reopened: Locator | undefined
  try {
    const saveStarted = performance.now()
    await page.getByRole("button", { name: "Save changes", exact: true }).click()
    await expect(page.locator('[data-tour="org-profile-edit"]:visible')).toBeVisible()
    const saveConfirmationMs = Math.round(performance.now() - saveStarted)
    reopened = await openPersisted()
    await expect(reopened.locator('input[name="tagline"]')).toHaveValue(marker)
    await testInfo.attach("workspace-timings.json", {
      body: JSON.stringify({ firstUsableCardMs, saveConfirmationMs, panFrameIntervalsMs,
        panInput: android ? "touch" : "mouse" }),
      contentType: "application/json",
    })
  } finally {
    try {
      const editor = reopened ?? await openPersisted()
      const persisted = editor.locator('input[name="tagline"]')
      if (await persisted.inputValue() === marker) {
        await persisted.fill(original)
        await readback.getByRole("button", { name: "Save changes", exact: true }).click()
        await expect(readback.locator('[data-tour="org-profile-edit"]:visible')).toBeVisible()
      }
    } finally {
      await fresh.close()
    }
  }
})
