import { test, expect } from "@playwright/test"

test("an exhausted owner keeps the same draft through verified refill, manual resume and reload", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  let balance = 0
  let receipt: { id: string; rootId: string; prompt: string; summary: string; status: string; turn: number; unavailable: boolean } | null = null
  const sends: { id: string; text: string }[] = []
  await page.route("**/__fixture/quote", route => {
    // A concurrent spend can exhaust the account after the displayed quote.
    const availableCredits = sends.length === 0 ? 10 : balance
    return route.fulfill({ json: { maximumCredits: 10, tariffVersion: "fixture-v1", availableCredits } })
  })
  await page.route("**/__fixture/conversation", route => {
    const selected = route.request().postDataJSON().rootId
    return route.fulfill({ json: { entries: receipt ? [receipt] : [], ...(selected ? { turns: receipt && receipt.id === selected ? [receipt] : [] } : {}) } })
  })
  await page.route("**/api/workspace-ai/chatkit", route => {
    const request = route.request(), id = request.headers()["x-chat-run"]
    expect(request.headers()["x-chat-client"]).toBe("managed")
    expect(request.headers()["x-chat-upload-scope"]).toBe(id)
    const text = request.postDataJSON().params.input.content[0].text
    sends.push({ id, text })
    if (balance > 0) receipt = { id, rootId: id, prompt: text, summary: "**Resumed** saved request.", status: "succeeded", turn: 1, unavailable: false }
    const event = !receipt ? { type: "client_effect", name: "admission_denied", data: { run: id, reason: "credits_unavailable" } }
      : { type: "thread.item.done", item: { id: id + ":assistant", content: [{ text: receipt.summary }] } }
    return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(event)}\n\n` })
  })
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed")
  const editor = page.getByRole("textbox", { name: "Message" })
  const send = page.getByRole("button", { name: "Send message" })
  const prompt = "Finish our neighborhood grant plan."
  await editor.fill(prompt)
  await editor.press("Enter")
  await expect(page.getByText(/insufficient credits/)).toBeVisible()
  await expect(editor).toHaveValue(prompt)
  await expect(send).toBeDisabled()
  await page.reload()
  await expect(editor).toHaveValue(prompt)
  await page.getByRole("button", { name: "Buy credits" }).click()
  await expect(page.getByRole("combobox", { name: "Credit pack" })).toContainText("1,000 credits")
  const checkout = page.waitForEvent("popup")
  await page.getByRole("button", { name: "Pay", exact: true }).click()
  const popup = await checkout
  await expect(popup).toHaveURL(/fixture-checkout/)
  await popup.close()
  await expect(send).toBeDisabled()
  expect(sends).toHaveLength(1)
  balance = 1000
  await page.evaluate(() => { localStorage.setItem("credit-paid", "true"); window.dispatchEvent(new Event("focus")) })
  await expect(page.getByText(/1,000 workspace credits available/)).toBeVisible()
  await expect(send).toBeEnabled()
  expect(sends).toHaveLength(1)
  await send.click()
  await expect(page.getByText("Resumed", { exact: true })).toBeVisible()
  await expect(editor).toHaveValue("")
  expect(sends).toEqual([sends[0], { id: sends[0].id, text: prompt }])
  await page.reload()
  await expect(editor).toHaveValue("")
  await expect(page.getByText("Resumed", { exact: true })).toBeVisible()
})

test("a capped member keeps their draft and has no checkout control", async ({ page }) => {
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { error: "Chat is unavailable.", failure: { code: "usage_limit" } } }))
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed&staff")
  const editor = page.getByRole("textbox", { name: "Message" })
  await editor.fill("Continue the saved plan.")
  await expect(page.getByText(/spending or usage limit/)).toBeVisible()
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled()
  await expect(page.getByRole("button", { name: "Buy credits" })).toHaveCount(0)
  await page.reload()
  await expect(editor).toHaveValue("Continue the saved plan.")
})

test("private attachment receipt survives reload and only that reference enters the turn", async ({ page }) => {
  const ref = { id: "e2d08f9b-0289-4a1e-a8d1-0d05df98b666", revision: "41525d69-8fde-4149-813d-ad79e66f8e61" }
  const uploads: string[] = []
  const scopes: string[] = []
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 1, tariffVersion: "fixture-v1" } }))
  await page.route("**/api/workspace-ai/attachments", route => {
    const body = route.request().postData() ?? ""
    expect(body).toContain("Private local input.")
    expect(body).toContain('filename="notes.md"')
    const id = /name="uploadScope"\r\n\r\n([^\r]+)/.exec(body)?.[1]
    expect(id).toBeTruthy()
    uploads.push(id!)
    return route.fulfill({ json: { reference: ref, name: "notes.md" } })
  })
  await page.route("**/api/workspace-ai/chatkit", route => {
    const headers = route.request().headers(), input = route.request().postDataJSON().params.input
    expect(headers["x-chat-upload-scope"]).toBe(uploads[0])
    scopes.push(headers["x-chat-run"])
    expect(input.attachments).toEqual([ref])
    expect(input.content).toEqual([{ type: "input_text", text: "Summarize this file." }])
    return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "client_effect", name: "admission_denied", data: { run: headers["x-chat-run"], reason: "credits_unavailable" } })}\n\n` })
  })
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed")
  const composer = page.getByRole("form", { name: "Chat composer" })
  await composer.locator('input[type=file]').setInputFiles({ name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from("Private local input.") })
  await expect(composer.getByRole("button", { name: "Remove notes.md" })).toBeVisible()
  const editor = composer.getByRole("textbox", { name: "Message" })
  await editor.fill("Summarize this file.")
  await page.reload()
  await expect(editor).toHaveValue("Summarize this file.")
  await expect(composer.getByRole("button", { name: "Remove notes.md" })).toBeVisible()
  await editor.press("Enter")
  await expect(page.getByText(/insufficient credits/)).toBeVisible()
  expect(scopes).toEqual(uploads)
  expect(scopes).toHaveLength(1)
})

test("explicit Stop uses the signed partial and reloads its saved result without another turn", async ({ page }) => {
  let receipt: { id: string; rootId: string; status: string; prompt: string; summary: string; turn: number; unavailable: boolean } | null = null
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: {
    entries: receipt ? [receipt] : [], ...(route.request().postDataJSON().rootId ? { turns: receipt ? [receipt] : [] } : {}),
  } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 1, tariffVersion: "fixture-v1" } }))
  await page.route("**/__fixture/managed-stop", route => {
    const { id, partial } = route.request().postDataJSON()
    expect(partial).toEqual({ text: "Work so far", proof: "a".repeat(64) })
    receipt = { id, rootId: id, status: "canceled", prompt: "Draft a plan", summary: partial.text, turn: 1, unavailable: false }
    return route.fulfill({ json: { ok: true, requested: true } })
  })
  await page.addInitScript(() => {
    const original = window.fetch.bind(window)
    window.fetch = async (url, options) => {
      if (String(url) !== "/api/workspace-ai/chatkit") return original(url, options)
      const id = new Headers(options?.headers).get("x-chat-run")
      sessionStorage.setItem("fixture-starts", String(Number(sessionStorage.getItem("fixture-starts")) + 1))
      return new Response(new ReadableStream({ start(controller) {
        const frame = { type: "client_effect", name: "interrupted_reply", data: { run: id, delta: "Work so far", proof: "a".repeat(64) } }
        controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(frame)}\n\n`))
        options?.signal?.addEventListener("abort", () => controller.close(), { once: true })
      } }), { headers: { "content-type": "text/event-stream" } })
    }
  })
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed")
  const editor = page.getByRole("textbox", { name: "Message" })
  await editor.fill("Draft a plan")
  await editor.press("Enter")
  await expect(page.getByText("Work so far", { exact: true })).toBeVisible()
  await editor.press("Tab")
  const stop = page.getByRole("button", { name: "Stop response" })
  await expect(stop).toBeFocused()
  await stop.press("Enter")
  await expect(editor).toHaveValue("")
  await expect(editor).toBeFocused()
  await page.reload()
  await expect(page.getByText("Stopped · partial reply")).toBeVisible()
  await expect(page.getByText("Work so far", { exact: true })).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem("fixture-starts"))).toBe("1")
})

test("an interrupted turn reopens its later durable receipt without dispatching twice", async ({ page }) => {
  let run = "", known = false, sends = 0, stops = 0
  const prompt = "Save this private turn."
  await page.route("**/__fixture/conversation", route => {
    const found = known ? [{ id: run, rootId: run, prompt, summary: "Recovered reply", status: "succeeded", turn: 1, unavailable: false }] : []
    return route.fulfill({ json: { entries: found, ...(route.request().postDataJSON().rootId ? { turns: found } : {}) } })
  })
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 1, tariffVersion: "fixture-v1" } }))
  await page.route("**/__fixture/managed-stop", route => { stops++; return route.fulfill({ json: { ok: true } }) })
  await page.route("**/api/workspace-ai/chatkit", route => {
    sends++; run = route.request().headers()["x-chat-run"]
    return route.fulfill({ contentType: "text/event-stream", body: 'data: {"type":"progress_update","text":"Working"}\n\n' })
  })
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed")
  const editor = page.getByRole("textbox", { name: "Message" })
  await editor.fill(prompt)
  await editor.press("Enter")
  await expect.poll(() => sends).toBe(1)
  await expect(page.getByRole("button", { name: "Check saved chat" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Retry message" })).toBeVisible()
  await expect(editor).toHaveValue("")
  await expect(editor).not.toBeEditable()
  known = true
  await expect(page.getByText("Recovered reply", { exact: true })).toBeVisible({ timeout: 12000 })
  await expect(editor).toHaveValue("")
  expect(sends).toBe(1)
  expect(stops).toBe(0)
})

test("retrying an interrupted plain message uses the original run ID after reload", async ({ page }) => {
  const ids: string[] = []
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [], turns: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 1, tariffVersion: "fixture-v1" } }))
  await page.route("**/api/workspace-ai/chatkit", route => {
    const run = route.request().headers()["x-chat-run"]
    ids.push(run)
    const event = ids.length === 1 ? { type: "error" } :
      { type: "client_effect", name: "admission_denied", data: { run, reason: "managed_profile_changed" } }
    return route.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify(event) + "\n\n" })
  })
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed")
  const editor = page.getByRole("textbox", { name: "Message" })
  await editor.fill("Draft me an email please")
  await editor.press("Enter")
  const retry = page.getByRole("button", { name: "Retry message" })
  await expect(retry).toBeVisible()
  await page.reload()
  await expect(editor).toHaveValue("")
  await retry.click()
  await expect(editor).toHaveValue("Draft me an email please")
  await expect(editor).toBeEditable()
  expect(ids).toEqual([ids[0], ids[0]])
})

test("literal prose survives, while selected context requires current source authority after reload", async ({ page }) => {
  const item = { id: "document:budget", revision: "r1", title: "Private budget", group: "Documents", available: true }
  let allowed = true, sent = 0
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 1, tariffVersion: "fixture-v1" } }))
  await page.route("**/__fixture/composer-context", route => route.fulfill({ json: { items: [item], unavailable: [] } }))
  await page.route("**/__fixture/composer-context-check", route => route.fulfill({ json: allowed ? [{ id: item.id, revision: item.revision }] : [] }))
  await page.route("**/__fixture/composer-restore", route => {
    expect(route.request().postDataJSON().references).toEqual([{ id: item.id, revision: item.revision }])
    return route.fulfill({ json: allowed ? [{ id: item.id, revision: item.revision, title: item.title }] : [] })
  })
  await page.route("**/api/workspace-ai/chatkit", route => { sent++; return route.abort() })
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed")
  const editor = page.getByRole("textbox", { name: "Message" })
  await editor.fill("Keep @{literal}. Consult @bud")
  await page.getByRole("option", { name: "Private budget" }).click()
  await expect(editor).toHaveValue("Keep @{literal}. Consult @{Private budget} ")
  const stored = await page.evaluate(() => JSON.stringify(sessionStorage))
  expect(stored).not.toContain("Private budget")
  expect(stored).toContain("@{literal}")
  await page.reload()
  await expect(editor).toHaveValue("Keep @{literal}. Consult @{Private budget} ")
  allowed = false
  await page.reload()
  await expect(page.getByRole("button", { name: "Remove selected context" })).toBeVisible()
  await expect(editor).toHaveValue("Keep @{literal}. Consult [Selected source] ")
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled()
  await page.getByRole("button", { name: "Remove selected context" }).click()
  await expect(editor).toHaveValue("Keep @{literal}. Consult  ")
  expect(sent).toBe(0)
})

test("a held chat turn recovers without exposing the planning form or asking for a status check", async ({ page }) => {
  const id = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa"
  let settled = false, reads = 0, sends = 0
  await page.route("**/__fixture/conversation", route => {
    const entry = { id, rootId: id, turn: 1, prompt: "My existing question", unavailable: false,
      summary: null, status: settled ? "canceled" : "running" }
    return route.fulfill({ json: { entries: [entry], ...(route.request().postDataJSON().rootId ? { turns: [entry] } : {}) } })
  })
  await page.route("**/__fixture/quote", route => route.fulfill({ json: settled ? { maximumCredits: 0, tariffVersion: "personal" } :
    { error: "Chat is unavailable.", failure: { code: "staging_capacity_busy" } } }))
  await page.route("**/__fixture/revision-read", route => {
    reads++
    return route.fulfill({ json: { run: { version: 1, id, status: settled ? "canceled" : "running", result: null,
      resultRevision: null, credits: null, applicability: "unavailable" } } })
  })
  await page.route("**/api/workspace-ai/chatkit", route => { sends++; return route.abort() })
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed")
  await expect.poll(() => reads).toBeGreaterThan(0)
  await expect(page.getByRole("form", { name: "Plan a new objective" })).toHaveCount(0)
  await expect(page.getByText("Chat is unavailable.", { exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Check status", exact: true })).toHaveCount(0)
  await page.getByRole("textbox", { name: "Message" }).fill("My next question")
  settled = true
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled({ timeout: 12000 })
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("My next question")
  expect(sends).toBe(0)
})
