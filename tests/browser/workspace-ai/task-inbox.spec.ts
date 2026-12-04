import { expect, test } from "@playwright/test"
import { scope } from "./fixture-data"

test("Tasks matches an expanded chat window in its separate overlay", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const id = "00000000-0000-4000-8000-000000000976"
  const turn = { id, rootId: id, turn: 1, createdAt: "2026-11-19T12:00:00Z", status: "succeeded",
    responseKind: "answer", title: "Saved chat", prompt: "Earlier question", summary: "Earlier answer", unavailable: false }
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: route.request().postDataJSON().rootId
    ? { entries: [turn], turns: [turn] } : { entries: [turn] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 30, tariffVersion: "fixture-v1" } }))
  await page.goto("/?revisions&staging-quote&chat=managed&visible-placement&context-pickers&document-library-files")
  const frame = page.locator("[data-workspace-chat-frame]")
  await expect(frame.getByRole("button", { name: "Minimize chat" })).toBeVisible()
  await expect(page.getByText("Earlier answer", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Tasks", exact: true }).click()
  const tasks = page.getByRole("region", { name: "My tasks" })
  await expect(tasks).toBeVisible()
  await expect(frame.getByRole("region", { name: "My tasks" })).toHaveCount(0)
  const taskSize = (await tasks.boundingBox())!
  const frameSize = (await frame.boundingBox())!
  expect(taskSize.width).toBeCloseTo(frameSize.width, 0)
  expect(taskSize.height).toBeCloseTo(frameSize.height, 0)
  await page.getByRole("button", { name: "Tools", exact: true }).click()
  const tools = page.getByRole("region", { name: "Workspace tools" })
  await expect(tools).toBeVisible()
  const toolSize = (await tools.boundingBox())!
  expect(toolSize.width).toBeCloseTo(taskSize.width, 0)
  expect(toolSize.height).toBeCloseTo(taskSize.height, 0)
  await expect(tasks).toBeHidden()
})

test("quick add, drop and review a personal task over the chat transcript", async ({ page }) => {
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 30, tariffVersion: "fixture-v1" } }))
  await page.goto("/?revisions&staging-quote&chat=managed&visible-placement&context-pickers&document-library-files")
  const message = page.getByRole("textbox", { name: "Message" })
  await message.fill("Existing draft")
  const tasks = page.getByRole("button", { name: "Tasks", exact: true })
  const frame = page.locator("[data-workspace-chat-frame]")
  const originalFrame = await frame.boundingBox()
  const originalMessage = await message.boundingBox()
  await tasks.click()
  const inbox = page.getByRole("region", { name: "My tasks" })
  await expect(inbox).toBeVisible()
  await expect(frame.getByRole("region", { name: "My tasks" })).toHaveCount(0)
  await expect(inbox.getByRole("button", { name: "0 to do" })).toBeVisible()
  expect(await frame.boundingBox()).toEqual(originalFrame)
  expect(await message.boundingBox()).toEqual(originalMessage)
  await expect(page.locator("[data-chat-transcript-layer]")).not.toHaveAttribute("inert", "")
  await expect(page.locator("[data-workspace-chat-panel-host]")).toBeHidden()
  await expect(inbox.getByRole("button", { name: "0 completed" })).toHaveAttribute("aria-expanded", "false")
  await message.fill("Existing draft, edited with Tasks open")
  await inbox.getByRole("button", { name: "0 to do" }).focus()
  await page.keyboard.press("Escape")
  await expect(tasks).toBeFocused()
  await tasks.click()
  const transfer = await page.evaluateHandle(() => {
    const dt = new DataTransfer()
    dt.items.add(new File(["Review the November packet."], "Minutes.txt", { type: "text/plain" }))
    return dt
  })
  await inbox.dispatchEvent("drop", { dataTransfer: transfer })
  await inbox.getByRole("group", { name: "Selected task" }).getByRole("button", { name: /Minutes.txt/ }).click()
  await expect(inbox.getByText("Review the November packet.")).toBeVisible()
  expect(await frame.boundingBox()).toEqual(originalFrame)
  expect(await message.boundingBox()).toEqual(originalMessage)
  await inbox.getByRole("button", { name: "Mark reviewed" }).click()
  await inbox.getByRole("button", { name: "Close task" }).click()
  await expect(inbox.getByRole("button", { name: "1 completed" })).toHaveAttribute("aria-expanded", "true")
  await expect(inbox.getByRole("group", { name: "Completed tasks" }).getByRole("button", { name: /Minutes.txt Complete/ })).toBeVisible()
  await page.reload()
  await expect(message).toBeEditable()
  await tasks.click()
  await inbox.getByRole("button", { name: "1 completed" }).click()
  await inbox.getByRole("button", { name: /Minutes.txt/ }).click()
  await expect(inbox.getByRole("button", { name: "Discuss in chat" })).toHaveCount(0)
  await expect(message).toHaveValue("Existing draft, edited with Tasks open")
  await inbox.getByRole("button", { name: "Close task" }).click()
  const invite = await page.evaluateHandle(() => {
    const dt = new DataTransfer()
    dt.items.add(new File(["BEGIN:VCALENDAR\nEND:VCALENDAR"], "Board meeting.ics", { type: "text/calendar" }))
    return dt
  })
  await inbox.dispatchEvent("drop", { dataTransfer: invite })
  await inbox.getByRole("group", { name: "Selected task" }).getByRole("button", { name: /Board meeting.ics/ }).click()
  await inbox.getByText("Accept", { exact: true }).click()
  await inbox.getByRole("button", { name: "Save response" }).click()
  await expect(inbox.getByRole("group", { name: "Selected task" }).getByRole("button", { name: /Board meeting.ics Accept/ })).toBeVisible()
})

test("drop a checklist onto the Tasks button on a narrow canvas", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 30, tariffVersion: "fixture-v1" } }))
  await page.goto("/?revisions&staging-quote&chat=managed&visible-placement&context-pickers&document-library-files")
  await expect(page.getByRole("textbox", { name: "Message" })).toBeEditable()
  const tasks = page.getByRole("button", { name: "Tasks", exact: true })
  await expect(page.locator('button[aria-label="Tools"] + button[aria-label="Tasks"]')).toBeVisible()
  await expect(page.locator("[data-workspace-top-navigation]")).toHaveCount(0)
  const transfer = await page.evaluateHandle(() => {
    const dt = new DataTransfer()
    dt.setData("text/plain", "- Check the agenda\n- Read committee notes\n- Review minutes\n- Confirm attendance")
    return dt
  })
  await tasks.dispatchEvent("drop", { dataTransfer: transfer })
  const panel = page.getByRole("region", { name: "My tasks" })
  await expect(panel.getByRole("button", { name: /Check the agenda/ })).toBeVisible()
  await expect(panel.getByRole("button", { name: /Read committee notes/ })).toBeVisible()
  await expect(panel.getByRole("button", { name: "4 to do" })).toBeVisible()
  const toggle = panel.getByRole("button", { name: "4 to do" })
  async function sampleToggle(reverse = false) {
    return toggle.evaluate(async (button, reverse) => {
      if (!(button instanceof HTMLButtonElement)) throw new Error("Expected a task list button")
      const content = document.getElementById(button.getAttribute("aria-controls")!)!
      const shell = button.closest("[data-task-panel]")!
      const height = () => content.getBoundingClientRect().height
      const chrome = shell.getBoundingClientRect().height - height()
      const samples = []
      let reversedAt = 0
      button.click()
      const start = performance.now()
      do {
        await new Promise(requestAnimationFrame)
        const rows = height()
        samples.push({ rows, lag: Math.abs(shell.getBoundingClientRect().height - rows - chrome) })
        if (reverse && !reversedAt && performance.now() - start >= 100) {
          reversedAt = rows
          button.click()
        }
      } while (performance.now() - start < (reverse ? 520 : 350))
      return { samples, reversedAt }
    }, reverse)
  }
  const rows = panel.getByRole("group", { name: "To do tasks" })
  const expandedHeight = await toggle.evaluate(button => document.getElementById(button.getAttribute("aria-controls")!)!.getBoundingClientRect().height)
  for (const state of ["closed", "open"]) {
    const { samples } = await sampleToggle()
    expect(samples.filter(frame => frame.rows > 0 && frame.rows < expandedHeight).length).toBeGreaterThan(2)
    expect(Math.max(...samples.map(frame => frame.lag))).toBeLessThan(2)
    if (state === "closed") await expect(rows).toBeHidden()
    else await expect(rows).toBeVisible()
  }
  const { samples, reversedAt } = await sampleToggle(true)
  expect(reversedAt).toBeGreaterThan(0)
  expect(reversedAt).toBeLessThan(expandedHeight)
  expect(Math.min(...samples.map(frame => frame.rows))).toBeGreaterThan(reversedAt - 2)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await toggle.click()
  await expect(rows).toBeHidden()
  await toggle.click()
  await expect(rows).toBeVisible()
  expect(await toggle.evaluate(button => getComputedStyle(document.getElementById(button.getAttribute("aria-controls")!)!.firstElementChild!).transitionDuration)).toBe("0s")
  const list = await panel.boundingBox()
  expect(list!.x).toBeGreaterThanOrEqual(0)
  expect(list!.x + list!.width).toBeLessThanOrEqual(391)
  await panel.getByRole("button", { name: /Check the agenda/ }).click()
  const card = panel.getByRole("group", { name: "Selected task" })
  const close = panel.getByRole("button", { name: "Close task" })
  await expect(close).toBeInViewport()
  const buttonBounds = (await close.boundingBox())!
  const cardBounds = (await card.boundingBox())!
  expect(buttonBounds.y + buttonBounds.height).toBeLessThanOrEqual(cardBounds.y)
  expect(Math.abs(buttonBounds.x + buttonBounds.width - cardBounds.x - cardBounds.width)).toBeLessThan(1)
  await close.click()
  await expect(card).toBeHidden()
  await expect(panel.getByRole("button", { name: "4 to do" })).toBeVisible()
})

test("Add documents searches the library, accepts uploads and drops, and saves the edited list", async ({ page }, testInfo) => {
  const id = "00000000-0000-4000-8000-000000000921"
  const date = "2026-11-24T12:00:00Z"
  let allowed = false
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 30, tariffVersion: "fixture-v1" } }))
  await page.route("**/api/account/organization-document-library?*", route => route.fulfill({ json: {
    ...scope, canEdit: true, documents: {}, policyEntries: [], policyProgramOptions: [], policyPeopleOptions: [], roadmapSections: [], publicSlug: null,
  } }))
  await page.route("**/api/account/workspace-notes?*", route => route.fulfill({ json: { notes: [] } }))
  await page.route("**/api/integrations/google-drive/documents?*", route => route.fulfill({ json: { ok: true, documents: [] } }))
  await page.route("**/api/account/organization-document-files?*", route => {
    const url = new URL(route.request().url())
    expect(url.searchParams.get("organizationId")).toBe(scope.organizationId)
    expect(url.searchParams.get("expectedUserId")).toBe(scope.userId)
    if (url.searchParams.get("id") === id) return allowed
      ? route.fulfill({ json: { url: "/__fixture/review-file" } }) : route.fulfill({ status: 403 })
    return route.fulfill({ json: { files: [{ id, name: "Board packet.txt", mimeType: "text/plain", sizeBytes: 12000, createdAt: date, updatedAt: date, deletedAt: null }],
      hasStorageAccess: true, quota: { usedBytes: 12000, limitBytes: 50000 } } })
  })
  await page.route("**/__fixture/review-file", route => route.fulfill({ contentType: "text/plain", body: "Agenda notes. ".repeat(900) + "End of packet." }))
  await page.goto("/?revisions&staging-quote&chat=managed&visible-placement&context-pickers&document-library-files")
  await expect(page.getByRole("textbox", { name: "Message" })).toBeEditable()
  const tasks = page.getByRole("button", { name: "Tasks", exact: true })
  await tasks.click()
  const inbox = page.getByRole("region", { name: "My tasks" })
  await inbox.getByRole("button", { name: "Add", exact: true }).click()
  const form = inbox.getByRole("form", { name: "Create task" })
  const documents = form.getByRole("region", { name: "Documents", exact: true })
  const attached = documents.getByRole("list", { name: "Attached documents" })
  const addDocuments = documents.getByRole("button", { name: "Add documents" })
  await expect(form.getByRole("button", { name: /^(Subtask|Calendar invite|Document review)$/ })).toHaveCount(0)
  await expect(form.getByRole("region", { name: "Questions" }).getByRole("button", { name: "Question" })).toBeVisible()
  await expect(documents.getByRole("button", { name: "Question" })).toHaveCount(0)
  await addDocuments.click()
  const picker = page.getByRole("dialog", { name: "Choose documents" })
  const search = picker.getByRole("searchbox")
  await expect(search).toBeFocused()
  await search.fill("missing")
  await expect(picker.getByText("No matching files.")).toBeVisible()
  await search.fill("packet")
  await picker.getByRole("button", { name: "Board packet.txt" }).click()
  await expect(picker.getByRole("alert")).toContainText("access")
  allowed = true
  await picker.getByRole("button", { name: "Board packet.txt" }).click()
  await expect(attached.getByText("Board packet.txt")).toBeVisible()
  await addDocuments.click()
  const upload = page.waitForEvent("filechooser")
  await picker.getByRole("button", { name: "Upload files" }).click()
  await (await upload).setFiles({ name: "Desktop.txt", mimeType: "text/plain", buffer: Buffer.from("Local file") })
  await expect(attached.getByText("Desktop.txt")).toBeVisible()
  const transfer = await page.evaluateHandle(() => {
    const dt = new DataTransfer()
    dt.items.add(new File(["Dropped file"], "Notes.txt", { type: "text/plain" }))
    dt.items.add(new File(["Do not save"], "Discard.txt", { type: "text/plain" }))
    return dt
  })
  await form.dispatchEvent("drop", { dataTransfer: transfer })
  await expect(attached.getByRole("listitem")).toHaveCount(2)
  await documents.dispatchEvent("dragenter", { dataTransfer: transfer })
  await expect(documents.getByText("Release to add")).toBeVisible()
  await documents.dispatchEvent("dragover", { dataTransfer: transfer })
  await documents.dispatchEvent("drop", { dataTransfer: transfer })
  await expect(attached.getByRole("listitem")).toHaveCount(4)
  await attached.getByRole("button", { name: "Remove Discard.txt" }).press("Enter")
  await expect(addDocuments).toBeFocused()
  await expect(attached.getByText("Discard.txt")).toHaveCount(0)
  await expect(attached.getByText("Notes.txt")).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath("task-creator-documents.png") })
  await form.getByRole("button", { name: "Save task" }).click()
  await expect(inbox.getByRole("heading", { name: "Board packet.txt" })).toBeVisible()
  await page.reload()
  await tasks.click()
  await inbox.getByRole("button", { name: "Board packet.txt Start" }).click()
  const card = inbox.getByRole("group", { name: "Selected task" })
  const savedDocuments = card.getByRole("region", { name: "Documents", exact: true })
  await expect(savedDocuments.getByRole("listitem")).toHaveCount(3)
  await expect(savedDocuments.getByText("Desktop.txt")).toBeVisible()
  await expect(savedDocuments.getByText("Discard.txt")).toHaveCount(0)
  await savedDocuments.getByRole("button", { name: /Board packet.txt/ }).click()
  await expect(savedDocuments.locator("pre")).toContainText("End of packet.")
  await savedDocuments.getByRole("button", { name: /Notes.txt/ }).click()
  await expect(savedDocuments.locator("pre")).toContainText("Dropped file")
  await expect(card.getByText(/of \d+ complete/)).toHaveCount(0)
  await expect(card.getByRole("button", { name: "Mark done" })).toBeVisible()
})

test("queue and task details share one composer-width panel", async ({ page }) => {
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 30, tariffVersion: "fixture-v1" } }))
  await page.goto("/?revisions&staging-quote&chat=managed&visible-placement&context-pickers&document-library-files")
  await expect(page.getByRole("textbox", { name: "Message" })).toBeEditable()
  const tasks = page.getByRole("button", { name: "Tasks", exact: true })
  await tasks.click()
  const inbox = page.getByRole("region", { name: "My tasks" })
  const surface = inbox
  const original = await surface.elementHandle()
  const initialHeight = (await surface.boundingBox())!.height
  const bar = page.locator("[data-managed-composer] [data-composer-surface]")
  async function checkPanel() {
    expect(await surface.evaluate((node, first) => node === first, original)).toBe(true)
    const a = (await surface.boundingBox())!
    const b = (await bar.boundingBox())!
    expect(Math.abs(a.x - b.x)).toBeLessThan(1)
    expect(Math.abs(a.width - b.width)).toBeLessThan(1)
    expect(a.height).toBeCloseTo(initialHeight, 0)
  }
  await checkPanel()
  async function add(kind: string, placeholder: string, title: string) {
    await inbox.getByRole("button", { name: kind === "New task" ? "Add" : "Add actions", exact: true }).click()
    if (kind !== "New task") await inbox.getByRole("button", { name: kind, exact: true }).click()
    await inbox.getByRole("textbox", { name: placeholder }).fill(title)
    await checkPanel()
    await inbox.getByRole("button", { name: "Save task" }).click()
  }
  await add("New task", "Task title", "Prepare board packet")
  await add("Question", "Ask a yes/no question", "Approve minutes?")
  await add("Question", "Ask a yes/no question", "Send agenda?")
  const card = inbox.getByRole("group", { name: "Selected task" })
  await expect(card.getByText("0 of 2 complete")).toBeVisible()
  await checkPanel()
  await card.getByRole("button", { name: /Not started Approve minutes/ }).click()
  await expect(card.getByRole("img", { name: "In progress" })).toBeVisible()
  await card.getByText("Yes", { exact: true }).click()
  await card.getByRole("button", { name: "Save response" }).click()
  await expect(card.getByText("1 of 2 complete")).toBeVisible()
  await card.getByRole("button", { name: /Not started Send agenda/ }).click()
  await card.getByRole("group", { name: "Send agenda?" }).getByText("Yes", { exact: true }).click()
  await card.getByRole("button", { name: "Save response" }).click()
  await expect(card.getByText("2 of 2 complete")).toBeVisible()
  await expect(inbox.getByRole("group", { name: "To do tasks" })).toHaveCount(0)
  await add("Question", "Ask a yes/no question", "File the minutes?")
  await expect(card.getByText("2 of 3 complete")).toBeVisible()
  await inbox.getByRole("button", { name: "Close task" }).click()
  await expect(inbox.getByRole("button", { name: "1 to do" })).toHaveAttribute("aria-expanded", "true")
  await add("New task", "Task title", "Call the chair")
  await inbox.getByRole("button", { name: "Close task" }).click()
  const pendingRows = inbox.getByRole("group", { name: "To do tasks" })
  const plainStatus = pendingRows.getByRole("button", { name: "Call the chair Start" }).getByText("Start")
  const expandableStatus = pendingRows.getByRole("button", { name: "Prepare board packet In progress" }).getByText("In progress")
  await expect(plainStatus).toBeVisible()
  const plain = (await plainStatus.boundingBox())!
  const expandable = (await expandableStatus.boundingBox())!
  expect(Math.abs(plain.x + plain.width - expandable.x - expandable.width)).toBeLessThan(1)
  async function sampleTransition(button: ReturnType<typeof page.getByRole>, next: "queue" | "detail") {
    const animated = await button.evaluate(async (element, next) => {
      const panel = element.closest('[aria-label="My tasks"]')!.querySelector("[data-task-panel]")!
      const end = performance.now() + 350
      ;(element as HTMLButtonElement).click()
      do {
        await new Promise(requestAnimationFrame)
        const incoming = panel.querySelector(`[data-task-view="${next}"]:not([inert])`)
        if (incoming) {
          const opacity = Number(getComputedStyle(incoming).opacity)
          if (opacity > 0 && opacity < 1 && panel.querySelector("[data-task-view][inert]")) return true
        }
      } while (performance.now() < end)
      return false
    }, next)
    expect(animated).toBe(true)
  }
  const call = pendingRows.getByRole("button", { name: /Call the chair/ })
  await sampleTransition(call, "detail")
  await sampleTransition(inbox.getByRole("button", { name: "Close task" }), "queue")
  await expect(call).toBeFocused()
  await call.click()
  await card.getByRole("button", { name: "Next task" }).click()
  await expect(card.getByRole("heading", { name: "Prepare board packet" })).toBeVisible()
  await page.reload()
  await tasks.click()
  await inbox.getByRole("group", { name: "To do tasks" }).getByRole("button", { name: /Prepare board packet/ }).click()
  await expect(card.getByText("2 of 3 complete")).toBeVisible()
})

for (const theme of ["light", "dark"] as const) {
  test.skip(`schedule picker matches the ${theme} theme and points at the date value (hidden in the creator)`, async ({ page }, testInfo) => {
    const width = theme === "light" ? 320 : 1100
    await page.setViewportSize({ width, height: 844 })
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" })
    await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
    await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 30, tariffVersion: "fixture-v1" } }))
    await page.goto("/?revisions&staging-quote&chat=managed&visible-placement&context-pickers&document-library-files")
    await page.getByRole("button", { name: "Tasks", exact: true }).click()
    const inbox = page.getByRole("region", { name: "My tasks" })
    await inbox.getByRole("button", { name: "Add", exact: true }).click()

    for (const label of ["Start", "Due"]) {
      const trigger = inbox.getByRole("button", { name: label, exact: true })
      const value = trigger.getByText("Set date", { exact: true })
      await trigger.click()
      const schedule = page.getByRole("dialog", { name: label + " date and time" })
      const arrow = schedule.locator('[data-slot="task-schedule-arrow"]')
      await expect(arrow).toBeVisible()
      await expect.poll(async () => {
        const anchorBounds = await value.boundingBox()
        const arrowBounds = await arrow.boundingBox()
        if (!anchorBounds || !arrowBounds) return Infinity
        return Math.abs(arrowBounds.x + arrowBounds.width / 2 - (anchorBounds.x + anchorBounds.width / 2))
      }).toBeLessThan(2)

      const styles = await schedule.evaluate(panel => {
        const arrow = panel.querySelector('[data-slot="task-schedule-arrow"]')!
        const wheels = panel.querySelector("[data-rwp-wrapper]")!
        const theme = getComputedStyle(panel)
        return {
          background: theme.backgroundColor,
          popoverToken: theme.getPropertyValue("--popover").trim(),
          border: theme.borderTopColor,
          arrowFill: getComputedStyle(arrow).fill,
          arrowStroke: getComputedStyle(arrow.lastElementChild!).stroke,
          band: getComputedStyle(wheels, "::before").backgroundColor,
          accentToken: theme.getPropertyValue("--accent").trim(),
        }
      })
      expect(styles.background).toBe(styles.popoverToken)
      expect(styles.arrowFill).toBe(styles.background)
      expect(styles.arrowStroke).toBe(styles.border)
      expect(styles.band).toBe(styles.accentToken)
      await expect(schedule.locator("[data-rwp]").first()).toBeFocused()
      const bounds = await schedule.boundingBox()
      expect(bounds!.x).toBeGreaterThanOrEqual(0)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
      if (label === "Start") await page.screenshot({ path: testInfo.outputPath(`task-schedule-${theme}.png`) })
      await page.keyboard.press("Escape")
      await expect(schedule).toBeHidden()
      await expect(trigger).toBeFocused()
    }
  })
}

test("creator grows above the composer and saves an undated task with assignees, documents and a question", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, availableCredits: 30, tariffVersion: "fixture-v1" } }))
  await page.goto("/?revisions&staging-quote&chat=managed&visible-placement&context-pickers&document-library-files")
  const message = page.getByRole("textbox", { name: "Message" })
  await message.fill("Working draft")
  const tasks = page.getByRole("button", { name: "Tasks", exact: true })
  await tasks.click()
  const inbox = page.getByRole("region", { name: "My tasks" })
  await expect(inbox.getByRole("button", { name: "0 to do" })).toBeVisible()
  const composer = await message.boundingBox()
  const reveal = await inbox.getByRole("button", { name: "Add", exact: true }).evaluate(async button => {
    const panel = button.closest("[data-task-panel]")!
    const taskWindow = panel.closest('[aria-label="My tasks"]')!
    const before = panel.getBoundingClientRect()
    const windowBounds = taskWindow.getBoundingClientRect()
    if (!(button instanceof HTMLButtonElement)) throw new Error("Expected the Add button")
    button.click()
    const frames = []
    const start = performance.now()
    do {
      await new Promise(requestAnimationFrame)
      const rect = panel.getBoundingClientRect()
      const frame = taskWindow.getBoundingClientRect()
      frames.push({ height: rect.height, windowShift: Math.max(Math.abs(frame.top - windowBounds.top), Math.abs(frame.bottom - windowBounds.bottom)) })
    } while (performance.now() - start < 450)
    return { frames, from: before.height, to: panel.getBoundingClientRect().height }
  })
  expect(reveal.to).toBeGreaterThan(reveal.from + 20)
  expect(reveal.frames.filter(frame => frame.height > reveal.from + 1 && frame.height < reveal.to - 1).length).toBeGreaterThan(2)
  expect(Math.max(...reveal.frames.map(frame => frame.windowShift))).toBeLessThan(1)
  const form = inbox.getByRole("form", { name: "Create task" })
  await expect(form.getByRole("textbox", { name: "Task title" })).toBeFocused()
  expect(await message.boundingBox()).toEqual(composer)
  await form.getByRole("button", { name: "Back to tasks" }).click()
  await expect(inbox.getByRole("button", { name: "0 to do" })).toBeVisible()
  await inbox.getByRole("button", { name: "Add", exact: true }).click()
  await form.getByLabel("Task title").fill("November packet")
  await expect(form.getByRole("button", { name: /^(Start|Due)$/ })).toHaveCount(0)
  await form.getByRole("button", { name: "Add description" }).click()
  await form.getByLabel("Description", { exact: true }).fill("For the finance committee")
  const assign = form.getByRole("button", { name: "Assign people" })
  await assign.click()
  const roster = page.getByRole("dialog", { name: "Assign people" })
  const search = roster.getByRole("combobox", { name: "Search team" })
  await expect(roster.getByRole("option", { name: "Casey Morgan" })).toHaveCount(0)
  await search.fill("Riley")
  const riley = roster.getByRole("option", { name: "Riley Bennett" })
  await expect(roster.getByRole("option")).toHaveCount(1)
  await expect(riley).toHaveAttribute("aria-selected", "true")
  await search.press("Enter")
  await expect(riley).toHaveAttribute("aria-checked", "true")
  await riley.click()
  await expect(riley).toHaveAttribute("aria-checked", "false")
  await riley.click()
  await search.clear()
  const jordan = roster.getByRole("option", { name: "Jordan Ellis" })
  await jordan.click()
  await expect(jordan).toHaveAttribute("aria-checked", "true")
  await page.keyboard.press("Escape")
  await expect(roster).toBeHidden()
  await expect(assign).toBeFocused()
  await expect(assign).toContainText("Riley Bennett")
  await expect(assign).toContainText("Jordan Ellis")
  const documents = form.getByRole("region", { name: "Documents", exact: true })
  const file = await page.evaluateHandle(() => {
    const dt = new DataTransfer()
    dt.items.add(new File(["Read the agenda"], "Agenda.txt", { type: "text/plain" }))
    return dt
  })
  await documents.dispatchEvent("drop", { dataTransfer: file })
  await expect(documents.getByRole("list", { name: "Attached documents" })).toContainText("Agenda.txt")
  const questions = form.getByRole("region", { name: "Questions" })
  await questions.getByRole("button", { name: "Question", exact: true }).click()
  await questions.getByLabel("Ask a yes/no question").fill("Approve the minutes?")
  await form.getByRole("button", { name: "Save task" }).click()
  await expect(inbox.getByText("0 of 1 complete")).toBeVisible()
  await page.reload()
  await tasks.click()
  await inbox.getByRole("button", { name: /November packet Start/ }).click()
  await expect(inbox.getByRole("group", { name: "Assignees" })).toContainText("Riley Bennett, Jordan Ellis")
  await expect(inbox.getByText("For the finance committee")).toBeVisible()
  await expect(inbox.locator("time")).toHaveCount(0)
  await expect(inbox.getByRole("region", { name: "Documents", exact: true })).toContainText("Agenda.txt")
  await expect(inbox.getByText("0 of 1 complete")).toBeVisible()
  await expect(message).toHaveValue("Working draft")
})
