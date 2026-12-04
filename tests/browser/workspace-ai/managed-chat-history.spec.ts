import { randomUUID } from "node:crypto"
import { expect, test, type Page } from "@playwright/test"
import { parseManagedWidget } from "../../../src/features/workspace-ai/lib/managed-widget"
import { creditOrg } from "./credit-actions"
import { startHistoryDatabase } from "./managed-chat-history-database"

const url = "/?revisions&new-objective&staging-quote&chat=managed&staff"
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true })
const transcript = (page: Page) => page.getByRole("list", { name: "Conversation", exact: true })

function savedChat(title: string, day: number, count = 1) {
  const rootId = randomUUID()
  const turns = Array.from({ length: count }, (_, index) => ({
    id: index === 0 ? rootId : randomUUID(), turn: index + 1,
    createdAt: new Date(Date.UTC(2026, 10, day, 0, index)).toISOString(),
    prompt: `${title} question ${index + 1}`, summary: `${title} answer ${index + 1}`,
  }))
  return { rootId, turns, title }
}

// Device contexts share only the disposable database. Browser storage and
// selected chat are independent. Provider output is deterministic and offline.
async function historyFixture(initial: Parameters<typeof startHistoryDatabase>[0]) {
  const database = await startHistoryDatabase(initial)
  const sends: string[] = []
  const listCursors: string[] = []
  const turnCursors: number[] = []
  async function connect(page: Page) {
    await page.route("**/__fixture/quote", route => route.fulfill({ json: {
      maximumCredits: 10, tariffVersion: "fixture-v1", billingMode: "staging_allowance",
    } }))
    await page.route("**/api/workspace-ai/chatkit", route => {
      const request = route.request(), { type, params } = request.postDataJSON()
      expect(type).toBe("threads.create")
      const prompt: string = params.input.content[0].text
      const id = request.headers()["x-chat-run"]
      const reply = "Shared saved response"
      database.create(id, prompt, reply)
      sends.push(id)
      const done = { type: "thread.item.done", item: { id: id + ":assistant", content: [{ text: reply }] } }
      return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(done)}\n\n` })
    })
    await page.route("**/__fixture/conversation", route => {
      const { target, rootId, beforeTurn, beforeChat } = route.request().postDataJSON()
      expect(target.organizationId).toBe(creditOrg)
      if (beforeTurn) turnCursors.push(beforeTurn)
      if (beforeChat) listCursors.push(beforeChat.id)
      return route.fulfill({ json: database.read(rootId, beforeTurn, beforeChat) })
    })
    await page.route("**/__fixture/conversation-update", route => {
      const { target, change } = route.request().postDataJSON()
      expect(target.organizationId).toBe(creditOrg)
      return route.fulfill({ json: database.mutate(change) })
    })
  }
  return { connect, sends, listCursors, turnCursors, database }
}

test("a typed welcome draft can start a chat after staging access is restored", async ({ page }) => {
  const history = await historyFixture([])
  try {
    await history.connect(page)
    let authorized = false
    await page.route("**/__fixture/quote", route => authorized ? route.fallback() : route.fulfill({
      json: { error: "Chat is unavailable.", failure: { code: "staging_not_authorized" } },
    }))
    await page.goto(url)
    await expect(page.getByText("What should we work on?", { exact: true })).toBeVisible()
    const field = page.getByRole("textbox", { name: "Message" })
    const send = button(page, "Send message")
    await field.fill("Draft a volunteer email")
    await expect(page.getByText("This chat is not authorized for staging. Your draft is saved.")).toBeVisible()
    await expect(send).toBeDisabled()
    authorized = true
    await expect(send).toBeEnabled({ timeout: 12000 })
    await expect(field).toHaveValue("Draft a volunteer email")
    expect(history.sends).toHaveLength(0)
    await send.click()
    await expect(transcript(page).getByText("Shared saved response")).toBeVisible()
    await expect(button(page, "Draft a volunteer email")).toHaveAttribute("aria-current", "page")
    expect(history.sends).toHaveLength(1)
  } finally {
    history.database.close()
  }
})

test("the first saved reply keeps the same composer while Recents refreshes", async ({ page }) => {
  const history = await historyFixture([])
  let releaseRecents!: () => void
  const recentsPending = new Promise<void>(resolve => { releaseRecents = resolve })
  try {
    await history.connect(page)
    const threadReads: string[] = []
    await page.route("**/__fixture/conversation", async route => {
      const { rootId } = route.request().postDataJSON()
      if (rootId) threadReads.push(rootId)
      else if (history.sends.length) await recentsPending
      return route.fallback()
    })
    await page.goto(url)
    const field = page.getByRole("textbox", { name: "Message" })
    await field.fill("Volunteer update")
    const original = await field.elementHandle()
    await field.press("Enter")
    await expect(transcript(page).getByText("Shared saved response")).toBeVisible()
    await expect(field).toHaveValue("")
    await expect(field).toBeEditable()
    expect(await field.evaluate((current, prior) => current === prior, original)).toBe(true)
    await field.fill("Follow-up draft")
    releaseRecents()
    await expect(button(page, "Volunteer update")).toHaveAttribute("aria-current", "page")
    await expect(field).toHaveValue("Follow-up draft")
    expect(history.sends).toHaveLength(1)
    expect(threadReads).toEqual(history.sends)
  } finally {
    releaseRecents()
    history.database.close()
  }
})

test("a private chat can be created on one device, renamed on another, and deleted on both", async ({ browser, page, baseURL }) => {
  const remote = await browser.newPage({ baseURL })
  const history = await historyFixture([savedChat("Existing chat", 1)])
  try {
    await Promise.all([history.connect(page), history.connect(remote)])
    await page.goto(url)
    await button(page, "New chat").click()
    const editor = page.getByRole("textbox", { name: "Message" })
    await editor.fill("Volunteer schedule")
    await button(page, "Send message").click()
    await expect(transcript(page).getByText("Shared saved response")).toBeVisible()
    await remote.goto(url)
    await expect(button(remote, "Volunteer schedule")).toHaveAttribute("aria-current", "page")
    await expect(transcript(remote).getByText("Shared saved response")).toBeVisible()
    await button(remote, "Options for Volunteer schedule").click()
    await remote.getByRole("menuitem", { name: "Rename" }).click()
    const name = remote.getByRole("textbox", { name: "Chat name" })
    await name.fill("Shift coverage")
    await name.press("Enter")
    await expect(button(remote, "Shift coverage")).toBeEnabled()
    await page.evaluate(() => window.dispatchEvent(new Event("focus")))
    await expect(button(page, "Shift coverage")).toBeEnabled()
    await button(page, "Existing chat").click()
    await expect(transcript(page).getByText("Existing chat answer 1")).toBeVisible()
    await button(page, "Shift coverage").click()
    await expect(transcript(page).getByText("Shared saved response")).toBeVisible()
    await button(page, "Options for Shift coverage").click()
    await page.getByRole("menuitem", { name: "Delete" }).click()
    const dialog = page.getByRole("alertdialog")
    let releaseDelete!: () => void
    const deletion = new Promise<void>(resolve => { releaseDelete = resolve })
    await page.route("**/__fixture/conversation-update", async route => {
      await deletion
      await route.fallback()
    }, { times: 1 })
    try {
      await dialog.getByRole("button", { name: "Delete chat", exact: true }).click()
      const pending = dialog.getByRole("button", { name: "Deleting…" })
      await expect(pending).toBeDisabled()
      await expect(pending.locator("svg")).toBeVisible()
      await expect(dialog.getByRole("status")).toHaveText("Deleting chat…")
      await page.keyboard.press("Escape")
      await expect(dialog).toBeVisible()
    } finally { releaseDelete() }
    await expect(dialog).toHaveCount(0)
    await expect(button(page, "Shift coverage")).toHaveCount(0)
    await remote.evaluate(() => window.dispatchEvent(new Event("focus")))
    await expect(button(remote, "Shift coverage")).toHaveCount(0)
    await expect(transcript(remote).getByText("Shared saved response")).toHaveCount(0)
    await expect(remote.getByRole("textbox", { name: "Message" })).toBeEditable()
    await button(remote, "Existing chat").click()
    await remote.reload()
    await expect(button(remote, "Existing chat")).toHaveAttribute("aria-current", "page")
    await expect(button(remote, "Shift coverage")).toHaveCount(0)
    await expect(transcript(remote).getByText("Shared saved response")).toHaveCount(0)
    expect(history.sends).toHaveLength(1)
  } finally {
    history.database.close()
    await remote.close()
  }
})

test("a fresh device can reopen a legacy chat and loses private history on revocation", async ({ page }) => {
  const archived = { ...savedChat("Archived chat", 1, 13), legacy: true }
  const history = await historyFixture([archived, ...Array.from({ length: 12 }, (_, i) => savedChat("Project " + (i + 1), i + 2))])
  try {
    await history.connect(page)
    await page.goto(url)
    await expect(button(page, "Project 12")).toHaveAttribute("aria-current", "page")
    await expect(button(page, "Archived chat")).toHaveCount(0)
    await button(page, "Load older chats").click()
    await button(page, "Archived chat").click()
    await expect(transcript(page).getByRole("listitem")).toHaveCount(12)
    await expect(transcript(page).getByText("Archived chat answer 1", { exact: true })).toHaveCount(0)
    const viewport = page.getByRole("region", { name: "Messages" })
    await viewport.press("Home")
    await expect(transcript(page).getByRole("listitem")).toHaveCount(13)
    await expect(transcript(page).getByText("Archived chat question 1", { exact: true })).toBeVisible()
    await expect(transcript(page).getByText("Archived chat answer 1", { exact: true })).toBeVisible()
    expect(history.turnCursors).toContain(2)
    expect(history.listCursors).toHaveLength(1)
    await page.reload()
    await expect(transcript(page).getByText("Archived chat answer 13", { exact: true })).toBeVisible()
    await button(page, "Load older chats").click()
    await expect(button(page, "Archived chat")).toHaveAttribute("aria-current", "page")
    history.database.revoke()
    await page.evaluate(orgId => window.dispatchEvent(new CustomEvent("coach-house:workspace-access-changed", { detail: { orgId } })), creditOrg)
    await expect(page.getByText("Chats temporarily unavailable.")).toBeVisible()
    await expect(button(page, "Archived chat")).toHaveCount(0)
    await expect(transcript(page).getByText("Archived chat answer 13", { exact: true })).toBeHidden()
    expect(history.sends).toHaveLength(0)
  } finally { history.database.close() }
})

test("retired ChatKit URLs open saved chats in the custom composer without SDK requests", async ({ page }) => {
  const archived = { ...savedChat("Archived chat", 1), legacy: true }
  const history = await historyFixture([archived, savedChat("Recent chat", 2)])
  try {
    await history.connect(page)
    const unexpectedRequests: string[] = []
    await page.route(/^https:\/\/cdn\.platform\.openai\.com\/deployments\/chatkit\/|\/api\/workspace-ai\/(?:chatkit|research)(?:[/?]|$)/, route => {
      unexpectedRequests.push(route.request().url())
      return route.abort()
    })

    for (const alias of ["native", "chatkit"]) {
      await page.goto(`/managed-chat-history.html?staff&chat=${alias}`)
      const archivedChat = button(page, "Archived chat")
      await archivedChat.click()
      await expect(transcript(page).getByText("Archived chat answer 1", { exact: true })).toBeVisible()
      await expect(page.getByRole("textbox", { name: "Message" })).toBeEditable()
      await expect(page.locator("openai-chatkit")).toHaveCount(0)

      await page.reload()
      await expect(archivedChat).toHaveAttribute("aria-current", "page")
      await expect(transcript(page).getByText("Archived chat answer 1", { exact: true })).toBeVisible()
    }

    expect(unexpectedRequests).toEqual([])
  } finally { history.database.close() }
})

const pinnedTest = test.extend<{ history: Awaited<ReturnType<typeof historyFixture>> }>({
  history: [async ({}, runTest) => {
    const seeds = Array.from({ length: 12 }, (_, i) => savedChat("Pinned " + (i + 1), i + 1))
    const history = await historyFixture(seeds)
    try {
      for (const chat of seeds) history.database.mutate({ rootId: chat.rootId, action: "pin", revision: 0, pinned: true })
      await runTest(history)
    } finally { history.database.close() }
  }, { timeout: 90_000 }],
})

pinnedTest("a new unpinned chat opens after send when the first page contains only pinned chats", async ({ page, history }) => {
  await history.connect(page)
  await page.goto("/managed-chat-history.html?staging-quote&chat=managed&staff")
  await expect(button(page, "Pinned 12")).toHaveAttribute("aria-current", "page")
  await button(page, "New chat").click()
  const editor = page.getByRole("textbox", { name: "Message" })
  await editor.fill("Unpinned request")
  await button(page, "Send message").click()
  await expect(transcript(page).getByText("Shared saved response")).toBeVisible()
  await expect(editor).toBeEditable()
  await expect(editor).toHaveValue("")
  await expect(button(page, "Unpinned request")).toHaveCount(0)
  await expect(button(page, "Load older chats")).toBeEnabled()
  expect(history.sends).toHaveLength(1)
})

test("hydrated widgets reject unsupported shapes, actions and excessive trees", () => {
  const leaf = { type: "Text", value: "One" }
  const card = (...children: unknown[]) => ({ type: "Card", children })
  const layout = (...children: unknown[]) => ({ type: "Col", children })
  const item = { type: "ListViewItem", children: [leaf] }
  const deep = layout(layout(layout(layout(layout(leaf)))))
  const broad = card(...Array.from({ length: 6 }, () => layout(...Array(7).fill(leaf))))
  for (const invalid of [leaf, card(), card(item), card(card(leaf)), card({ type: "Divider" }),
    { type: "ListView", children: [leaf] }, card({ ...leaf, href: "/test" }), card({ type: "Text", label: "Wrong" }),
    card({ type: "Badge", value: "Wrong" }), card({ ...item, onClickAction: { type: "submit" } }),
    card({ type: "Button", label: "Save" }), card({ type: "Text", value: " " }),
    card({ ...leaf, value: "x".repeat(601) }), card(...Array(13).fill(leaf)), card(deep), broad]) {
    expect(parseManagedWidget(JSON.stringify(invalid))).toBeNull()
  }
  expect(parseManagedWidget(JSON.stringify(card(leaf)).padEnd(12_001))).toBeNull()
  expect(parseManagedWidget("Normal chat.")).toBeNull()
  expect(parseManagedWidget("{")).toBeNull()
})

test("hydrated widgets render in chat with an external copy action after reload", async ({ page, context }) => {
  const chat = savedChat("Volunteer planning", 1, 2)
  const summary = { type: "Card", children: [
    { type: "Title", value: "Volunteer update" },
    { type: "Row", children: [{ type: "Text", value: "Garden cleanup" }, { type: "Badge", label: "Confirmed" }] },
    { type: "Divider" }, { type: "Caption", value: "Coordinator <Lee>" },
  ] }
  const checklist = { type: "ListView", children: ["Bring gloves", "Confirm venue"].map(value => ({
    type: "ListViewItem", children: [{ type: "Col", children: [{ type: "Text", value }] }],
  })) }
  chat.turns[0].summary = JSON.stringify(summary)
  chat.turns[1].summary = JSON.stringify(checklist)
  const history = await historyFixture([chat])
  try {
    await context.grantPermissions(["clipboard-read", "clipboard-write"])
    await history.connect(page)
    await page.goto(url)
    const thread = transcript(page)
    const heading = thread.getByRole("heading", { name: "Volunteer update" })
    await expect(heading).toBeVisible()
    await expect(thread.getByText("Coordinator <Lee>", { exact: true })).toBeVisible()
    const list = thread.getByRole("list")
    await expect(list.getByRole("listitem")).toHaveText(["Bring gloves", "Confirm venue"])
    await expect(list.getByRole("button")).toHaveCount(0)
    await expect(list.getByRole("checkbox")).toHaveCount(0)
    await page.reload()
    await expect(heading).toBeVisible()
    await expect(list).toBeVisible()
    const actions = thread.getByRole("group", { name: "Response actions" })
    await expect(actions).toHaveCount(2)
    await actions.first().getByRole("button", { name: "Copy response" }).click()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Volunteer update\nGarden cleanup Confirmed\nCoordinator <Lee>")
    await actions.last().getByRole("button", { name: "Copy response" }).click()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Bring gloves\nConfirm venue")
    expect(history.sends).toHaveLength(0)
  } finally {
    history.database.close()
  }
})

test("a foreground device withdraws cached and in-flight text on a remote permission change, then recovers missed access on reconnect", async ({ page }) => {
  const history = await historyFixture([savedChat("Protected", 1)])
  let revision = "00000000-0000-0000-0000-000000000000"
  let notify: (() => void) | undefined, disconnect: (() => void) | undefined
  try {
    await history.connect(page)
    await page.route("**/__fixture/access-api/rest/v1/rpc/read_workspace_access_revision", route => {
      expect(route.request().postDataJSON()).toEqual({p_org: creditOrg})
      return route.fulfill({json: revision})
    })
    await page.routeWebSocket("**/__fixture/access-api/realtime/v1/websocket*", ws => {
      ws.onMessage(message => {
        const [joinRef, ref, topic, name, payload] = JSON.parse(String(message))
        if (name !== "phx_join") return
        const filters = payload.config.postgres_changes as { event: string; schema: string; table: string; filter: string }[]
        expect(filters.map(f => [f.event, f.schema, f.table, f.filter])).toEqual(
          ["INSERT", "UPDATE"].map(e => [e, "public", "workspace_access_revisions", "org_id=eq." + creditOrg]))
        const send = (event: string, payload: unknown) => ws.send(JSON.stringify([joinRef, ref, topic, event, payload]))
        send("phx_reply", {status: "ok", response: {postgres_changes: filters.map((f, i) => ({...f, id: i + 1}))}})
        notify = () => send("postgres_changes", {ids: [2], data: {type: "UPDATE", schema: "public", table: "workspace_access_revisions",
          record: {org_id: creditOrg, revision}, old_record: {}, columns: [], commit_timestamp: new Date().toISOString(), errors: null}})
        disconnect = () => ws.close({code: 1012, reason: "fixture reconnect"})
      })
    })
    // Keep the transport's already-queued data deliverable after AbortController
    // fires, like a final frame that was decoded before withdrawal.
    await page.addInitScript(() => {
      const fetch = window.fetch.bind(window)
      window.fetch = async (url, options) => {
        if (String(url) !== "/api/workspace-ai/chatkit") return fetch(url, options)
        const run = new Headers(options?.headers).get("x-chat-run")
        return new Response(new ReadableStream({ start(controller) {
          const send = (event: unknown) => controller.enqueue(new TextEncoder().encode("data: " + JSON.stringify(event) + "\n\n"))
          send({type: "client_effect", name: "interrupted_reply", data: {run, delta: "Sensitive pending text", proof: "a".repeat(64)}})
          window.addEventListener("fixture-late-reply", () => {
            send({type: "thread.item.done", item: {id: run + ":assistant", content: [{text: "Late withdrawn text"}]}})
            controller.close()
          }, {once: true})
        } }), {headers: {"content-type":"text/event-stream"}})
      }
    })
    await page.goto(url + "&access-realtime")
    await expect(transcript(page).getByText("Protected answer 1", {exact: true})).toBeVisible()
    await expect.poll(() => Boolean(notify)).toBe(true)
    await page.getByRole("textbox", {name: "Message"}).fill("Continue using this private context")
    await button(page, "Send message").click()
    await expect(page.getByText("Sensitive pending text", {exact: true})).toBeVisible()
    history.database.restrictCanvas(true)
    revision = randomUUID()
    notify!()
    await expect(page.getByText("Protected answer 1", {exact: true})).toBeHidden()
    await expect(page.getByText("Sensitive pending text", {exact: true})).toBeHidden()
    await page.evaluate(() => window.dispatchEvent(new Event("fixture-late-reply")))
    history.database.restrictCanvas(false)
    revision = randomUUID()
    disconnect!()
    await expect(transcript(page).getByText("Protected answer 1", {exact: true})).toBeVisible()
    await expect(page.getByText("Late withdrawn text", {exact: true})).toBeHidden()
  } finally { history.database.close() }
})
