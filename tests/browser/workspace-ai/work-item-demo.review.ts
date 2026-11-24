import { mkdir, readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { expect, test, type Page } from "@playwright/test"

const fixture = "/work-item-demo/work-item-demo.html"
const screenshots = resolve(".tmp/unified-delivery/work-item-demo")
const work = (page: Page) => page.getByRole("complementary", { name: "Work", exact: true })
const board = (page: Page) => page.getByRole("region", { name: "Workspace canvas" }).locator(".demo-canvas")
const chat = (page: Page) => page.getByRole("list", { name: "Conversation" })

async function select(page: Page, title: string) {
  const row = work(page).getByRole("button", { name: title, exact: true })
  if (await row.getAttribute("aria-pressed") !== "true") await row.click()
  await expect(row).toHaveAttribute("aria-pressed", "true")
}

test.beforeEach(async ({ page }) => {
  await page.route("**/*", route => {
    const url = new URL(route.request().url())
    return url.protocol === "data:" || (url.origin === "http://localhost:3190"
      && (url.protocol === "blob:" || url.pathname.startsWith("/work-item-demo/")))
      ? route.continue() : route.abort()
  })
})

test("prepared chat has three Work items with native particles and readable demo sources", async ({ page }) => {
  await page.goto(fixture)
  await expect(chat(page).getByText(/Saved all three examples in Work/)).toBeVisible()
  await expect(work(page).getByRole("button", { name: "Workshop room research", exact: true })).toHaveCount(1)
  await expect(work(page).getByRole("button", { name: "Demo: Workshop budget by category", exact: true })).toHaveCount(1)
  await expect(work(page).locator('[data-work-item-kind="opportunity"]').getByRole("button", { name: "Tool Library Mini-Grant (demo)", exact: true })).toHaveCount(1)
  await mkdir(screenshots, { recursive: true })

  await select(page, "Workshop room research")
  await expect(board(page).getByText(/Apply at least 14 days ahead/)).toBeVisible()
  const source = chat(page).getByRole("link", { name: "Room policy" })
  await expect(source).toHaveAttribute("href", fixture + "?source=research-0")
  const detail = await page.context().newPage()
  await detail.goto(fixture + "?source=research-0")
  await expect(detail.getByText(/The workshop room seats up to 28/)).toBeVisible()
  await detail.close()
  await page.screenshot({ path: resolve(screenshots, "research.png"), fullPage: true })

  await select(page, "Demo: Workshop budget by category")
  const table = board(page).getByRole("region", { name: "Saved data view" })
  await expect(table.getByRole("row", { name: /Outreach.*870/ })).toBeVisible()
  const csv = page.waitForEvent("download")
  await table.getByRole("button", { name: "Export view (CSV)" }).click()
  expect(await readFile((await (await csv).path())!, "utf8")).toContain('"Outreach","900","870","-30"')
  await page.screenshot({ path: resolve(screenshots, "budget.png"), fullPage: true })

  await select(page, "Tool Library Mini-Grant (demo)")
  await expect(board(page).getByText(/Harborview Tool Library requests \$6,000/)).toBeVisible()
  await page.screenshot({ path: resolve(screenshots, "funding.png"), fullPage: true })
})

test("each chat result can be saved twice and reopens as one Work item after reload", async ({ page }) => {
  await page.goto(fixture + "?empty=1")
  const editor = page.getByRole("textbox", { name: "Message" })
  const send = page.getByRole("button", { name: "Send message" })
  const sendMessage = async (message: string) => { await editor.fill(message); await send.click() }
  const withinWork = (name: string) => work(page).getByRole("button", { name, exact: true })
  const demos = [
    { message: "Check the library room and cite the demo policies.", title: "Workshop room research", answer: /room fits your 24-person workshop/ },
    { message: "Analyze the demo budget by category.", title: "Demo: Workshop budget by category", answer: /spending was \$1,965.25/ },
    { message: "Draft the fictional tool library grant application.", title: "Tool Library Mini-Grant (demo)", answer: /requests \$6,000/ },
  ]
  await expect(withinWork(demos[0].title)).toHaveCount(0)
  for (const demo of demos) {
    if (demo === demos[1]) {
      const download = page.waitForEvent("download")
      await page.getByRole("link", { name: "Sample budget CSV" }).click()
      const file = await download
      const chooser = page.waitForEvent("filechooser")
      await page.getByRole("button", { name: "Add files and more" }).click()
      await page.getByRole("menuitem", { name: /Attach a file/ }).click()
      await (await chooser).setFiles({ name: file.suggestedFilename(), mimeType: "text/csv",
        buffer: await readFile((await file.path())!) })
      await expect(page.getByRole("button", { name: "Remove demo-workshop-budget.csv" })).toBeVisible()
    }
    await sendMessage(demo.message)
    await expect(chat(page).getByText(demo.answer).first()).toBeVisible()
    await expect(withinWork(demo.title)).toHaveCount(0)
    await sendMessage("Save this to Work")
    await expect(withinWork(demo.title)).toHaveCount(1)
    await sendMessage("Save this to Work")
    await expect(chat(page).getByText(/Select the Work row to open its particle/)).toHaveCount((demos.indexOf(demo) + 1) * 2)
    await expect(withinWork(demo.title)).toHaveCount(1)
  }
  await page.reload()
  await expect(chat(page).getByText(/requests \$6,000/).first()).toBeVisible()
  for (const demo of demos) {
    await select(page, demo.title)
    await expect(board(page).locator(".react-flow__node").first()).toBeVisible()
    await expect(withinWork(demo.title)).toHaveCount(1)
  }
})
