import { mkdir } from "node:fs/promises"
import { resolve } from "node:path"
import { expect, test } from "@playwright/test"

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: "dark" })

test("touch drags pan the canvas through the clear chat area", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 30, tariffVersion: "fixture-v1" } }))
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed&visible-placement")
  const editor = page.getByRole("textbox", { name: "Message" })
  await editor.fill("Keep this draft")
  const camera = () => page.locator(".react-flow__viewport").evaluate(el => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(el).transform)
    return { x: matrix.e, y: matrix.f, zoom: matrix.a }
  })
  const input = await page.context().newCDPSession(page)
  async function swipe(x: number, y: number) {
    await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
    for (const distance of [12, 24, 40, 56]) {
      await input.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + distance, y: y + distance }] })
    }
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  }

  const originalBounds = await editor.boundingBox()
  const start = await camera()
  await swipe(250, 120)
  await expect.poll(async () => (await camera()).x).toBeCloseTo(start.x + 56, 0)
  const welcome = await page.getByRole("region", { name: "Chat conversation" }).boundingBox()
  if (!welcome) throw new Error("The chat welcome area is missing.")
  const beforeChatDrag = await camera()
  await swipe(welcome.x + 18, welcome.y + welcome.height / 2)
  await expect.poll(() => camera()).toEqual({
    x: beforeChatDrag.x + 56, y: beforeChatDrag.y + 56, zoom: beforeChatDrag.zoom,
  })
  await expect(editor).toHaveValue("Keep this draft")
  await page.getByRole("button", { name: "Add files and more" }).tap()
  await expect(page.getByRole("menuitem", { name: "Attach a file" })).toBeVisible()
  await page.keyboard.press("Escape")

  const beforePinch = await camera()
  const pinch = (radius: number) => [{ id: 0, x: 210 - radius, y: 120 }, { id: 1, x: 210 + radius, y: 120 }]
  await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pinch(28) })
  for (const radius of [36, 44, 56]) {
    await input.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pinch(radius) })
  }
  await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  await expect.poll(async () => (await camera()).zoom).toBeGreaterThan(beforePinch.zoom)
  await expect.poll(() => editor.boundingBox()).toEqual(originalBounds)
})

test("narrow touch composer supports IME, multiline and command dismissal in an empty chat", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  let sends = 0
  await page.route("**/api/workspace-ai/chatkit", route => { sends++; return route.abort() })
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 0, tariffVersion: "fixture-v1" } }))
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed&visible-placement")
  const editor = page.getByRole("textbox", { name: "Message" })
  await expect(editor).toBeInViewport({ ratio: .98 })
  await editor.fill("/create")
  await expect(page.getByRole("listbox", { name: "Commands" })).toBeVisible()
  await editor.press("ArrowDown")
  await editor.press("Escape")
  await expect(page.getByRole("listbox")).toHaveCount(0)
  await editor.fill("Plan our next grant")
  await editor.dispatchEvent("keydown", { key: "Enter", code: "Enter", isComposing: true })
  await expect(editor).toHaveValue("Plan our next grant")
  await editor.press("Shift+Enter")
  await editor.pressSequentially("Keep the existing draft.")
  await expect(editor).toHaveValue("Plan our next grant\nKeep the existing draft.")
  const metrics = await editor.evaluate(el => {
    if (!(el instanceof HTMLTextAreaElement)) throw new Error("Expected the composer textarea.")
    const local = getComputedStyle(el)
    const zoom = el.getBoundingClientRect().width / el.offsetWidth
    return { font: parseFloat(local.fontSize) * zoom, line: parseFloat(local.lineHeight) * zoom }
  })
  expect(metrics.font).toBeGreaterThanOrEqual(15.9)
  expect(metrics.line).toBeGreaterThan(metrics.font)
  const attachment = page.getByRole("button", { name: "Add files and more" })
  await expect(attachment).toBeInViewport({ ratio: .98 })
  expect(await attachment.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
  let fileChoosers = 0
  page.on("filechooser", () => { fileChoosers++ })
  await attachment.tap()
  await page.getByRole("menuitem", { name: /Workspace commands/ }).tap()
  const commandSearch = page.getByRole("combobox", { name: "Search commands" })
  await commandSearch.fill("create objective")
  await expect(page.getByRole("option", { name: "Create objective" })).toBeVisible()
  await commandSearch.press("Escape")
  await expect(editor).toBeFocused()
  expect(fileChoosers).toBe(0)
  await attachment.tap()
  const upload = page.getByRole("menuitem", { name: "Attach a file", exact: true })
  await expect(upload).toBeVisible()
  const chooser = page.waitForEvent("filechooser")
  await upload.tap()
  await chooser
  const composer = page.getByRole("form", { name: "Chat composer" })
  expect(await composer.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await expect(page.getByRole("button", { name: "Minimize chat" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Open chat" })).toHaveCount(0)
  await expect(page.getByRole("region", { name: "Chat conversation" })).toContainText("What should we work on?")
  await expect(editor).toBeInViewport({ ratio: .98 })
  await expect(editor).toHaveValue("Plan our next grant\nKeep the existing draft.")
  expect(sends).toBe(0)
  const destination = resolve(".tmp/unified-delivery")
  await mkdir(destination, { recursive: true })
  await page.screenshot({ path: resolve(destination, "chat-narrow-refill.png") })
})

test.describe("desktop composer", () => {
  test.use({ viewport: { width: 1440, height: 900 }, hasTouch: false })

  test("keeps docked text and actions readable and caps multiline growth", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
    await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 30, tariffVersion: "fixture-v1" } }))
    await page.goto("/?revisions&new-objective&staging-quote&chat=managed&visible-placement")
    const field = page.getByRole("textbox", { name: "Message" })
    await expect(field).toBeVisible()
    await page.mouse.move(1080, 878)
    await page.mouse.down()
    await page.mouse.move(504, 878, { steps: 10 })
    await page.mouse.up()
    await expect(field).toBeInViewport({ ratio: 1 })

    const height = () => field.evaluate(el => el.getBoundingClientRect().height)
    await expect.poll(height).toBeCloseTo(44, 0)
    const send = page.getByRole("button", { name: "Send message" })
    expect((await send.boundingBox())?.height).toBeCloseTo(28, 0)
    await field.fill("First\nSecond\nThird\nFourth")
    const fourLines = await height()
    expect(fourLines).toBeGreaterThanOrEqual(80)
    await field.fill(Array(20).fill("Long draft").join("\n"))
    expect(await height()).toBeGreaterThan(fourLines)
    expect(await height()).toBeLessThanOrEqual(225.5)
    expect(await field.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  })
})

test("inline objectives use the same chat field and save with zero AI credits", async ({ page }) => {
  let sends = 0
  await page.route("**/api/workspace-ai/chatkit", route => { sends++; return route.abort() })
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 0, tariffVersion: "fixture-v1" } }))
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed&work-objective-command")
  const message = page.getByRole("textbox", { name: "Message" })
  const fieldId = await message.getAttribute("id")
  const normalColor = await message.evaluate(field => getComputedStyle(field).color)
  await message.fill("/objective")
  await message.press("Enter")
  await expect(message).toBeFocused()
  await expect(message).toHaveValue("/objective ")
  await expect.poll(() => message.evaluate(field => getComputedStyle(field).color)).not.toBe(normalColor)
  await message.press("Escape")
  await expect(message).toHaveValue("")

  await message.fill("Keep this chat draft")
  await page.getByRole("button", { name: "Start Work objective" }).click()
  await expect(message).toBeFocused()
  await expect(message).toHaveValue("/objective ")
  await expect(message).toHaveAttribute("id", fieldId!)
  await expect(page.getByRole("button", { name: "Remove /objective command" })).toHaveCount(0)
  await message.fill("/objective Plan the spring workshop")
  await message.press("Enter")
  await expect(message).toHaveValue("Keep this chat draft")

  await message.fill("/objective Publish the spring schedule")
  await expect(message).toHaveValue("/objective Publish the spring schedule")
  await message.press("Enter")
  await expect(message).toHaveValue("")
  const objectives = await page.evaluate(() => JSON.parse(localStorage.getItem("revision-graph") ?? "{}").particles)
  expect(objectives).toMatchObject([
    { type: "objective", title: "Plan the spring workshop" },
    { type: "objective", title: "Publish the spring schedule" },
  ])
  expect(sends).toBe(0)
})
