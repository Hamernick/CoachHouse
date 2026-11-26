import { expect, test } from "@playwright/test"
import { getDocumentEditorHref } from "../../../src/lib/workspace/editor-navigation"
import type { ResearchConversationTurn } from "../../../src/features/workspace-ai/lib/research-conversation"

test("one selected native section cites the current passage and fences revoked continuation", async ({ page }) => {
  // Exercise the actual custom composer and transcript against controlled app
  // responses. Provider requests and database authority are verified separately.
  const id = "document:native-guide"
  const title = "Board handbook"
  const question = "Which room hosts the board workshop?"
  const missingQuestion = "Who coordinates the board workshop?"
  const missingAnswer = "The supplied section does not name the board workshop coordinator."
  const currentPassage = "The board workshop meets in the Juniper Room."
  const before = { revision: "2026-11-24T12:00:00.000Z", text: "The board workshop meets in the Cedar Room." }
  const after = { revision: "2026-11-24T12:01:00.000Z", text: "The board workshop meets in the Juniper Room." }
  let storedSection = before
  let authorized = true
  const plainQuestion = "How many minutes are in one hour?"
  const plainAnswer = "There are 60 minutes in one hour."
  const sourceHref = getDocumentEditorHref("native-guide")
  type Part = { type: "input_text"; text: string } | { type: "input_tag"; id: string; data: { revision?: string } }
  const submissions: { root?: string; parts: Part[] }[] = []
  const settled: ResearchConversationTurn[] = []

  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort("blockedbyclient"))
  await page.route("**/__fixture/quote", route => route.fulfill({ json: {
    billingMode: "staging_allowance", maximumCredits: 0, tariffVersion: "native-fixture-v1",
    nativeContext: { sourceKind: "native_document", maximumSources: 1, maximumCharacters: 6000 },
  } }))
  await page.route("**/__fixture/composer-context", route => route.fulfill({ json: {
    items: authorized ? [{ id, title, revision: storedSection.revision, group: "Documents", available: true }] : [],
    unavailable: [],
  } }))
  await page.route("**/__fixture/composer-context-check", route => {
    const { references } = route.request().postDataJSON()
    return route.fulfill({ json: authorized
      ? references.filter((reference: { id: string; revision: string }) => reference.id === id && reference.revision === storedSection.revision)
      : [] })
  })
  await page.route("**/__fixture/conversation", route => {
    const { rootId } = route.request().postDataJSON()
    const nativeRoot = settled.find(turn => turn.sources?.length)?.rootId
    const visible = authorized ? settled : settled.filter(turn => turn.rootId !== nativeRoot)
    const turns = visible.filter(turn => turn.rootId === rootId)
    const entries = visible.filter(turn => !visible.some(later => later.rootId === turn.rootId && later.turn > turn.turn))
    return route.fulfill({ json: rootId ? { entries: turns, turns } : { entries } })
  })
  await page.route("**/api/workspace-ai/chatkit", route => {
    const request = route.request()
    expect(request.headers()["x-chat-client"]).toBe("managed")
    const { params } = request.postDataJSON()
    const root = params.thread_id as string | undefined
    const parts = params.input.content as Part[]
    submissions.push({ root, parts })
    expect(params.input.attachments).toEqual([])
    const run = request.headers()["x-chat-run"]
    const stream = (event: object) => route.fulfill({
      contentType: "text/event-stream", body: `data: ${JSON.stringify(event)}\n\n`,
    })
    const deny = (reason: "sources_changed" | "conversation_changed") =>
      stream({ type: "client_effect", name: "admission_denied", data: { run, reason } })
    const reference = parts.find(part => part.type === "input_tag")
    if (reference && (!authorized || reference.id !== id || reference.data.revision !== storedSection.revision)) return deny("sources_changed")
    if (root && !authorized) return deny("conversation_changed")
    const prompt = parts.flatMap(part => part.type === "input_text" ? [part.text] : []).join("").trim()
    const prior = settled.filter(turn => turn.rootId === root)
    const summary = reference ? storedSection.text : root ? missingAnswer : plainAnswer
    expect(prompt).toBe(reference ? question : root ? missingQuestion : plainQuestion)
    const end = storedSection.text.length
    const sources: ResearchConversationTurn["sources"] = reference || root ? [{
      id, title, href: sourceHref, kind: "workspace", revision: storedSection.revision, checkedAt: after.revision,
      evidence: { version: 1, coverage: "complete", scope: "record", checkedAt: after.revision, readAt: after.revision,
        characters: end, textCoverage: { totalCharacters: end, availableCharacters: end, ranges: [{ start: 0, end }], complete: true },
        location: { kind: "reader_text", start: 0, end } },
    }] : []
    settled.push({ id: run, rootId: root ?? run, turn: prior.length + 1, createdAt: after.revision, status: "succeeded",
      responseKind: "answer", title: reference || root ? "Board workshop chat" : "Ordinary chat", prompt, summary, sources, applied: false, unavailable: false })
    return stream({ type: "thread.item.done", item: { id: run + ":assistant", content: [{ text: summary }] } })
  })

  await page.goto("/managed-chat-history.html?staging-quote&chat=managed&staff")
  const editor = page.getByRole("textbox", { name: "Message" })
  const send = page.getByRole("button", { name: "Send message" })
  const transcript = page.getByRole("list", { name: "Conversation", exact: true })
  const chooseSource = async () => {
    await page.getByRole("button", { name: "Add files and more", exact: true }).click()
    await page.getByRole("menuitem", { name: /Add from workspace/ }).click()
    await page.getByRole("option", { name: title, exact: true }).click()
  }
  const citation = transcript.getByRole("button", { name: `Source details: ${title}`, exact: true })
  const checkCitation = async () => {
    await citation.click()
    const details = page.getByRole("region", { name: `Source details: ${title}`, exact: true })
    const link = details.getByRole("link", { name: "Open source", exact: true })
    await expect(link).toHaveAttribute("href", sourceHref)
    expect(new URL(sourceHref, page.url()).pathname).toBe("/workspace/roadmap/native-guide")
    await expect(details.getByText(`Read text positions: 0–${currentPassage.length}.`, { exact: true })).toBeVisible()
    await page.keyboard.press("Escape")
  }

  await editor.fill(question)
  await expect(send).toBeEnabled()
  await chooseSource()
  storedSection = after
  await send.click()
  await expect(page.getByText("Selected context changed. Select it again.", { exact: true })).toBeVisible()
  await expect(editor).toHaveValue(new RegExp(question.replace("?", "\\?")))
  expect(submissions[0]).toMatchObject({ parts: expect.arrayContaining([{ type: "input_tag", id, data: { revision: before.revision } }]) })
  expect(settled).toHaveLength(0)

  await expect(editor).toHaveValue(question)
  await chooseSource()
  await send.click()
  await expect(transcript.getByText(currentPassage, { exact: true })).toBeVisible()
  await expect(transcript.getByText(before.text, { exact: true })).toHaveCount(0)
  expect(submissions[1]).toMatchObject({ parts: expect.arrayContaining([{ type: "input_tag", id, data: { revision: after.revision } }]) })
  await checkCitation()

  const nativeRoot = settled[0].rootId
  await page.reload()
  await expect(transcript.getByText(currentPassage, { exact: true })).toBeVisible()
  await checkCitation()
  await editor.fill(missingQuestion)
  await send.click()
  await expect(transcript.getByText(missingAnswer, { exact: true })).toBeVisible()
  expect(submissions[2].root).toBe(nativeRoot)

  authorized = false
  await editor.fill(question)
  await send.click()
  await expect(page.getByText("This message wasn’t sent because the conversation changed.", { exact: true })).toBeVisible()
  expect(submissions[3]).toEqual({ root: nativeRoot, parts: [{ type: "input_text", text: question }] })
  expect(settled).toHaveLength(2)
  await expect(citation).toHaveCount(0)
  await page.reload()
  await expect(transcript.getByText(currentPassage, { exact: true })).toHaveCount(0)
  await expect(citation).toHaveCount(0)
  await page.getByRole("button", { name: "Add files and more", exact: true }).click()
  await page.getByRole("menuitem", { name: /Add from workspace/ }).click()
  await expect(page.getByRole("combobox", { name: "Search workspace sources" })).toBeVisible()
  await expect(page.getByRole("option", { name: title, exact: true })).toHaveCount(0)
  await page.keyboard.press("Escape")

  await page.getByRole("button", { name: "New chat", exact: true }).click()
  await editor.fill(plainQuestion)
  await send.click()
  await expect(transcript.getByText(plainAnswer, { exact: true })).toBeVisible()
  expect(submissions[4]).toEqual({ root: undefined, parts: [{ type: "input_text", text: plainQuestion }] })
  expect(settled).toHaveLength(3)
})
