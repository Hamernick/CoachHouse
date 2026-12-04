import { expect, test } from "@playwright/test"
import type { ResearchConversationTurn } from "../../../src/features/workspace-ai/lib/research-conversation"

test("streams a Markdown reply and quotes its selection into a saved follow-up", async ({ page }) => {
  const question = "Where should the workshop volunteers meet?"
  const followUp = "What time should we arrive?"
  const revised = followUp + " We have eight people."
  const excerpt = "Juniper Room"
  const partial = "## Workshop location\n\nMeet in the **Juniper Room**"
  const summary = partial + " at noon."
  const quote = "> " + excerpt + "\n\n" + revised
  const sourceTitle = "Volunteer workshop brief"
  const sourceHref = "/workspace/roadmap/volunteer-workshop"
  const when = "2026-11-24T12:00:00.000Z"
  const turns: ResearchConversationTurn[] = []
  const sends: { id: string; root?: string; prompt: string; type: string }[] = []
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort("blockedbyclient"))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: {
    maximumCredits: 0, tariffVersion: "managed-stream-fixture", billingMode: "staging_allowance",
  } }))
  let historyReads = 0
  let resumeHistory!: () => void
  const historyGate = new Promise<void>(resolve => { resumeHistory = resolve })
  await page.route("**/__fixture/conversation", async route => {
    const { rootId } = route.request().postDataJSON()
    if (rootId && turns.length === 1 && ++historyReads === 2) await historyGate
    const entries = turns.length ? [turns[turns.length - 1]] : []
    return route.fulfill({ json: rootId ? { entries, turns: turns.filter(turn => turn.rootId === rootId) } : { entries } })
  })
  await page.route("**/__fixture/held-managed-request", route => {
    const request = route.request()
    const { type, params } = request.postDataJSON()
    expect(params.input.attachments).toEqual([])
    expect(params.input.content).toHaveLength(1)
    expect(params.input.content[0].type).toBe("input_text")
    sends.push({ id: request.headers()["x-chat-run"], root: params.thread_id, prompt: params.input.content[0].text, type })
    return route.fulfill({ json: {} })
  })

  // Gate individual frames so assertions can observe the wait and intermediate
  // rendering independently of page timing. The production SSE reader handles each frame.
  await page.addInitScript(() => {
    const localFetch = window.fetch.bind(window)
    window.fetch = async (url, options) => {
      if (String(url) !== "/api/workspace-ai/chatkit") return localFetch(url, options)
      const listeners = new AbortController()
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const frame = (event: Event) => {
            const { payload, close } = (event as CustomEvent).detail
            controller.enqueue(new TextEncoder().encode("data: " + JSON.stringify(payload) + "\n\n"))
            if (close) {
              window.removeEventListener("fixture:reply-frame", frame)
              controller.close()
            }
          }
          window.addEventListener("fixture:reply-frame", frame, {signal: listeners.signal})
        },
        cancel() { listeners.abort() },
      })
      await localFetch("/__fixture/held-managed-request", options)
      return new Response(stream, { headers: { "Content-Type": "text/event-stream" } })
    }
  })
  const deliver = (payload: object, close = false) => page.evaluate(frame =>
    window.dispatchEvent(new CustomEvent("fixture:reply-frame", { detail: frame })), { payload, close })
  const settle = async (index: number, text: string) => {
    const { id, root, prompt } = sends[index]
    turns.push({ id, rootId: root ?? id, turn: index + 1, createdAt: when, status: "succeeded", responseKind: "answer",
      title: question, prompt, summary: text, applied: false, unavailable: false, sources: index === 0 ? [{
        id: "document:volunteer-workshop", kind: "workspace", title: sourceTitle, href: sourceHref,
        revision: when, checkedAt: when,
      }] : [] })
    // The saved item is final even if a proxy keeps the SSE connection open.
    await deliver({ type: "thread.item.done", item: { id: id + ":assistant", content: [{ text }] } }, index !== 0)
  }

  await page.goto("/managed-chat-history.html?staging-quote&chat=managed&staff")
  const input = page.getByRole("textbox", { name: "Message", exact: true })
  const transcript = page.getByRole("list", { name: "Conversation", exact: true })
  const waiting = page.getByRole("status", { name: "Assistant activity" })
  const quoteAction = page.getByRole("button", { name: "Quote in chat", exact: true })
  await input.fill(question)
  await input.press("Enter")
  await expect.poll(() => sends.length).toBe(1)
  expect(sends[0]).toMatchObject({ prompt: question, type: "threads.create" })
  await expect(waiting).toContainText("Waiting for a reply…")
  await expect(waiting.locator("svg")).toHaveCSS("animation-name", "none")
  expect(await waiting.evaluate(el => el.getAnimations({ subtree: true }).filter(a => a.playState === "running").length)).toBe(0)
  await deliver({ type: "progress_update", text: "Reading the workshop brief" })
  await expect(waiting).toContainText("Reading the workshop brief")
  await deliver({ type: "client_effect", name: "interrupted_reply", data: { run: sends[0].id, delta: partial, proof: "a".repeat(64) } })
  await expect(page.getByRole("heading", { name: "Workshop location" })).toBeVisible()
  await expect(page.locator("strong").filter({ hasText: excerpt })).toBeVisible()
  await expect(waiting).toHaveCount(0)
  const activity = page.locator("details").filter({ has: page.locator("summary", { hasText: /^Activity$/ }) })
  await activity.locator("summary").click()
  await expect(activity.getByText("Reading the workshop brief")).toBeVisible()
  await expect(page.getByRole("button", { name: "Copy response" })).toHaveCount(0)
  await expect(quoteAction).toHaveCount(0)
  await deliver({ type: "client_effect", name: "interrupted_reply", data: { run: sends[0].id, delta: " at noon.", proof: "b".repeat(64) } })
  await expect(page.getByText("Meet in the Juniper Room at noon.", { exact: true })).toBeVisible()
  await settle(0, summary)
  await expect.poll(() => historyReads).toBeGreaterThanOrEqual(2)
  await expect(transcript.getByText(question, { exact: true })).toHaveCount(1)
  await expect(page.getByText("Meet in the Juniper Room at noon.", { exact: true })).toBeVisible()
  resumeHistory()

  const citation = transcript.getByRole("button", { name: "Source details: " + sourceTitle })
  await expect(citation).toBeVisible()
  await expect(transcript.getByRole("button", { name: "Copy response" })).toHaveCount(1)
  await expect(transcript.getByRole("button", { name: "Quote reply in chat", exact: true })).toHaveCount(0)
  const composer = page.getByRole("form", { name: "Chat composer" })
  const quoteGroup = composer.getByRole("group", { name: "Quoted passage", exact: true })
  const remove = quoteGroup.getByRole("button", { name: "Remove quoted passage", exact: true })
  const preview = quoteGroup.getByText(excerpt, { exact: true })
  const selectExcerpt = async () => {
    const strong = transcript.locator("[data-reply-quote-body] strong").filter({ hasText: excerpt })
    await strong.scrollIntoViewIfNeeded()
    const bounds = await strong.boundingBox()
    if (!bounds) throw new Error("Missing selectable Markdown text")
    await page.mouse.move(bounds.x + 1, bounds.y + bounds.height / 2)
    await page.mouse.down()
    await page.mouse.move(bounds.x + bounds.width - 1, bounds.y + bounds.height / 2, { steps: 8 })
    await page.mouse.up()
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(excerpt)
    await quoteAction.click()
    await expect(preview).toBeVisible()
    await expect(input).toBeFocused()
  }
  await input.fill(followUp)
  await selectExcerpt()
  await expect(input).toHaveValue(followUp)
  await input.fill("")
  await expect(composer.getByRole("button", { name: "Send message" })).toBeDisabled()
  await input.fill(revised)
  await page.reload()
  await expect(preview).toBeVisible()
  await expect(input).toHaveValue(revised)
  await remove.click()
  await expect(preview).toHaveCount(0)
  await expect(remove).toHaveCount(0)
  await expect(input).toHaveValue(revised)
  await page.reload()
  await expect(citation).toBeVisible()
  await expect(remove).toHaveCount(0)
  await expect(input).toHaveValue(revised)
  await selectExcerpt()
  await expect(input).toHaveValue(revised)
  expect(sends).toHaveLength(1)
  await input.press("Enter")
  await expect.poll(() => sends.length).toBe(2)
  expect(sends[1]).toMatchObject({ root: sends[0].id, prompt: quote, type: "threads.add_user_message" })
  await settle(1, "Arrive fifteen minutes early.")
  await expect(transcript.getByText("Arrive fifteen minutes early.", { exact: true })).toBeVisible()
  await page.reload()
  await expect(transcript.locator(':scope > [role="listitem"]')).toHaveCount(2)
  await expect(input).toHaveValue("")
  await expect(remove).toHaveCount(0)
  await expect(transcript.getByRole("button", { name: "Copy response", exact: true })).toHaveCount(2)
  await expect(transcript.getByRole("button", { name: "Quote reply in chat", exact: true })).toHaveCount(0)
  await expect(transcript.getByRole("heading", { name: "Workshop location" })).toBeVisible()
  await expect(transcript.locator("blockquote").filter({ hasText: excerpt })).toBeVisible()
  await expect(transcript.getByText(revised, { exact: true })).toBeVisible()
  await expect(transcript.getByText("Arrive fifteen minutes early.", { exact: true })).toBeVisible()
  await citation.click()
  await expect(page.getByRole("region", { name: "Source details: " + sourceTitle }).getByRole("link", { name: "Open source" }))
    .toHaveAttribute("href", sourceHref)
  expect(sends).toHaveLength(2)
  expect(errors).toEqual([])
})

test("native-only managed chat offers the native document and keeps linked Drive out of the selected input", async ({ page }) => {
  const native = { id: "document:orientation", revision: "native-1", title: "Orientation briefing", group: "Documents", sourceKind: "native_document", available: true }
  const drive = { id: "document:linked-orientation", revision: "linked-1", title: "Linked Drive briefing", group: "Documents", detail: "Externally linked source", available: true }
  let submissions = 0
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort())
  await page.route("**/__fixture/quote", route => route.fulfill({ json: {
    maximumCredits: 0, tariffVersion: "native-only-fixture", billingMode: "staging_allowance",
    nativeContext: { sourceKind: "native_document", maximumSources: 1, maximumCharacters: 6000 },
  } }))
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/composer-context", route => route.fulfill({ json: { items: [native, drive], unavailable: [] } }))
  await page.route("**/__fixture/composer-context-check", route => route.fulfill({ json: [{ id: native.id, revision: native.revision }] }))
  await page.route("**/api/workspace-ai/chatkit", async route => {
    const input = route.request().postDataJSON().params.input.content
    expect(input).toEqual(expect.arrayContaining([expect.objectContaining({ id: native.id })]))
    expect(JSON.stringify(input)).not.toContain(drive.id)
    submissions++
    return route.fulfill({ status: 503, json: { error: "End of controlled dispatch." } })
  })
  await page.goto("/managed-chat-history.html?staff&staging-quote&chat=managed")
  const field = page.getByRole("textbox", { name: "Message", exact: true })
  await field.fill("Use @")
  await expect(page.getByRole("option", { name: native.title })).toBeVisible()
  await expect(page.getByRole("option", { name: drive.title })).toHaveCount(0)
  await field.press("Enter")
  await expect(field).toHaveValue(/Orientation briefing/)
  await field.press("Enter")
  await expect.poll(() => submissions).toBe(1)
})

test("the worksheet report quote submits only the member-selected placement with explicit report fields",async ({page}) => {
  const id = "particle:a845d8ec-a0b6-4587-97a7-14ae8be3abc1"
  const prompt = "Show budget vs actual for 2026-12 in USD grouped by Program (budget=budget, actual=actual, currency=currency, period=period)."
  let submitted = 0
  await page.route("**/*",route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort())
  await page.route("**/__fixture/quote",route => route.fulfill({json:{billingMode:"staging_allowance",maximumCredits:0,tariffVersion:"managed-plain-chat-staging-v1",provider:"OpenAI",model:"gpt-6.1-sol",worksheetReport:true}}))
  await page.route("**/__fixture/conversation",route => route.fulfill({json:{entries:[]}}))
  await page.route("**/__fixture/worksheet-report-sources",route => route.fulfill({json:{items:[{id,title:"Program finance",revision:"1",group:"Particles",sourceKind:"native_worksheet",available:true}],unavailable:[]}}))
  await page.route("**/api/workspace-ai/chatkit",route => {
    const input = route.request().postDataJSON().params.input
    expect(input.content.filter((item: {type:string}) => item.type === "input_tag")).toEqual([{type:"input_tag",id,data:{revision:"1"}}])
    expect(input.content.filter((item: {type:string}) => item.type === "input_text").map((item:{text:string}) => item.text).join("").trim()).toBe(prompt)
    expect(input).not.toHaveProperty("worksheetSelection")
    submitted++
    return route.fulfill({status:409,json:{error:"End of composer verification."}})
  })
  await page.goto("/managed-chat-history.html?staff&staging-quote&chat=managed")
  const field = page.getByRole("textbox",{name:"Message",exact:true})
  await field.fill(prompt + " @")
  await page.getByRole("option",{name:"Program finance"}).click()
  await field.press("Enter")
  await expect.poll(() => submitted).toBe(1)
})
