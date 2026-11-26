import { expect, test } from "@playwright/test"
import { creditOrg } from "./credit-actions"
import { startHistoryDatabase } from "./managed-chat-history-database"

test("a factual question and no-save planning retain only the private conversation", async ({ page }) => {
  // The turn and signed-in identity are simulated. History readback uses
  // the application's scoped PostgreSQL reader.
  const database = await startHistoryDatabase([])
  const factualPrompt = "How many minutes are in two hours?"
  const factualAnswer = "There are 120 minutes in two hours."
  const planningPrompt = "Help plan a two-hour volunteer orientation. Keep the ideas in chat."
  const planningAnswer = "Orientation plan\n\n| Activity | Minutes |\n| --- | ---: |\n| Introductions | 30 |\n| Practice | 60 |\n| Questions | 30 |"
  const sent: string[] = []
  try {
    await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue() : route.abort("blockedbyclient"))
    await page.route("**/__fixture/quote", route => route.fulfill({ json: {
      maximumCredits: 0, tariffVersion: "fixture-v1", billingMode: "staging_allowance",
    } }))
    await page.route("**/__fixture/conversation", route => {
      const { target, rootId, beforeTurn, beforeChat } = route.request().postDataJSON()
      expect(target).toMatchObject({ organizationId: creditOrg, canvasId: null })
      return route.fulfill({ json: database.read(rootId, beforeTurn, beforeChat) })
    })
    await page.route("**/api/workspace-ai/chatkit", route => {
      const request = route.request()
      expect(request.headers()["x-chat-client"]).toBe("managed")
      const runId = request.headers()["x-chat-run"]
      const rootId = sent[0]
      const body = request.postDataJSON()
      expect(body).toMatchObject({
        type: rootId ? "threads.add_user_message" : "threads.create",
        params: {
          ...(rootId ? { thread_id: rootId } : {}),
          input: {
            content: [{ type: "input_text", text: rootId ? planningPrompt : factualPrompt }],
            attachments: [],
          },
        },
      })
      const reply = rootId ? planningAnswer : factualAnswer
      database.create(runId, body.params.input.content[0].text, reply, rootId)
      sent.push(runId)
      const done = { type: "thread.item.done", item: { id: runId + ":assistant", content: [{ text: reply }] } }
      return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(done)}\n\n` })
    })
    await page.goto("/?revisions&new-objective&staging-quote&chat=managed&staff&visible-placement")
    const editor = page.getByRole("textbox", { name: "Message" })
    const send = page.getByRole("button", { name: "Send message" })
    const transcript = page.getByRole("list", { name: "Conversation", exact: true })
    await editor.fill(factualPrompt)
    await send.click()
    await expect(transcript.getByText(factualAnswer, { exact: true })).toBeVisible()
    await expect(editor).toHaveValue("")
    await editor.fill(planningPrompt)
    await send.click()
    await expect(transcript.getByRole("columnheader", { name: "Minutes" })).toHaveCSS("text-align", "right")
    await expect(transcript.getByRole("row", { name: "Practice 60" })).toBeVisible()

    await page.reload()
    await expect(transcript.getByText(factualAnswer, { exact: true })).toBeVisible()
    await expect(transcript.getByRole("columnheader", { name: "Minutes" })).toHaveCSS("text-align", "right")
    await expect(transcript.getByRole("row", { name: "Practice 60" })).toBeVisible()
    await expect(page.getByRole("region", { name: "Planning review" })).toHaveCount(0)
    await expect(page.getByTestId("research-drop-canvas").locator(".react-flow__node")).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem("revision-graph"))).toBeNull()
    expect(sent).toHaveLength(2)
    expect(database.read(sent[0])).toMatchObject({ turns: [
      { id: sent[0], rootId: sent[0], turn: 1, prompt: factualPrompt, summary: factualAnswer, responseKind: "answer" },
      { id: sent[1], rootId: sent[0], turn: 2, prompt: planningPrompt, summary: planningAnswer, responseKind: "answer" },
    ] })
  } finally {
    database.close()
  }
})
