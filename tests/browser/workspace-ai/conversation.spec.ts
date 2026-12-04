import { createUIMessageStream, createUIMessageStreamResponse } from "ai"
import { scope } from "./fixture-data"
import { expect, test, type Page } from "@playwright/test"
import type { ResearchRequest, ResearchResult, ManagedQuestionResponseRequest } from "../../../src/features/workspace-ai/research-types"
import type { ManagedQuestionProjection } from "../../../src/features/workspace-ai/managed-conversation-types"

for (const protocol of ["json", "stream"] as const) test(`private conversation reloads, refines and adds only the latest plan (${protocol})`, async ({ page }) => {
  let historyOffline = false
  let recoveryReads = 0
  let threadReads = 0
  let readGate: Promise<void> | undefined
  const turns: { request: ResearchRequest; result: ResearchResult; rootId: string }[] = []
  await page.route("**/__fixture/conversation", async route => {
    if (historyOffline) return route.fulfill({ json: { error: "Chat could not be loaded. Retry." } })
    await readGate
    const rootId = route.request().postDataJSON().rootId
    if (rootId) threadReads++
    const selected = rootId ? turns.filter(turn => turn.rootId === rootId) : turns.filter(turn => !turns.some(other => other.request.parentRunId === turn.request.id))
    const entries = selected.map(turn => ({ id: turn.request.id, rootId: turn.rootId,
      turn: turns.filter(other => other.rootId === turn.rootId).indexOf(turn) + 1,
      createdAt: `2026-11-05T12:00:0${turns.indexOf(turn)}Z`, status: "succeeded", title: turn.result.title }))
    await route.fulfill({ json: { entries, ...(rootId ? { turns: selected.map((turn, index) => ({ ...entries[index], prompt: turn.request.prompt,
      title: turn.result.title, summary: turn.result.summary, applied: false, unavailable: false })) } : {}) } })
  })
  await page.route("**/api/workspace-ai/research", async route => {
    const request = route.request().postDataJSON() as ResearchRequest
    const parent = turns.find(turn => turn.request.id === request.parentRunId)
    const result: ResearchResult = { runId: request.id, target: request.target, title: parent ? "Smaller garden pilot" : "Community garden", summary: parent ? "Start with one raised bed." : "Prepare the garden and invite volunteers.",
      questions: [], decisions: [], removeReferences: [], sources: [], items: [
        { key: "first", title: parent ? "Prepare one raised bed" : "Prepare the garden", kind: "note", description: request.prompt, referenceId: null, evidenceIds: [], dependsOn: [] },
      ] }
    turns.push({ request, result, rootId: parent?.rootId ?? request.id })
    await page.evaluate(result => localStorage.setItem(`revision-result:${result.runId}`, JSON.stringify(result)), result)
    const run = { version: 1, resultRevision: 1, applicability: "review_required", id: request.id, credits: 1, status: "succeeded", result }
    expect(route.request().headers()["x-coach-house-chat"]).toBe("1")
    if (protocol === "json") await route.fulfill({ json: { run } })
    else {
      const identity = { version: 1, streamId: crypto.randomUUID(), runId: request.id, requestId: request.id, target: request.target,
        scope: { organizationId: request.target.organizationId, canvasId: null, userId: scope.userId }, emittedAt: new Date().toISOString() }
      const response = createUIMessageStreamResponse({ stream: createUIMessageStream({ execute: ({writer}) => {
        writer.write({ type: "start", messageId: request.id })
        const events = [{ kind: "run.started", payload: {} }, { kind: "phase.changed", payload: { phase: "reading" } },
          { kind: "phase.changed", payload: { phase: "reading" } }, { kind: "phase.changed", payload: { phase: "validating" } },
          { kind: "run.snapshot", payload: { watermark: 5, run } }, { kind: "run.terminal", payload: { status: "succeeded" } }]
        events.forEach((event, index) => writer.write({ type: "data-research", data: { ...identity, sequence: index + 1, ...event }, transient: true }))
        writer.write({ type: "finish" })
      } }) })
      await route.fulfill({ status: 200, headers: Object.fromEntries(response.headers), body: await response.text() })
    }
  })
  await page.route("**/__fixture/revision-read", async route => {
    recoveryReads += 1
    await readGate
    const id = route.request().postDataJSON().id
    return route.fulfill({ json: { run: { version: 1, resultRevision: 1, applicability: "review_required", id, credits: 1, status: "succeeded", result: turns.find(turn => turn.request.id === id)?.result } } })
  })
  await page.goto("/?revisions&new-objective")
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  await input.fill("Plan a community garden")
  await input.press("Enter")
  await page.getByRole("button", { name: "Generate plan", exact: true }).click()
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeEnabled()
  if (protocol === "stream") {
    const activity = page.locator("details").filter({ has: page.getByText("Activity", { exact: true }) })
    await activity.locator("summary").press("Enter")
    await expect(activity.getByRole("listitem")).toHaveText(["Request started.", "Reading workspace sources…", "Checking the proposed plan…", "Response saved."])
    await activity.locator("summary").press("Enter")
  }
  await expect(input).toBeEnabled()
  await expect(input).toHaveText("")
  await input.fill("Make it smaller: one raised bed")
  await input.press("Enter")
  await expect.poll(() => turns.length).toBe(2)
  expect(turns[1].request.parentRunId).toBe(turns[0].request.id)
  expect(turns[1].request.prompt).toBe("Make it smaller: one raised bed")
  await expect(page.getByRole("region", { name: "Chat conversation" }).getByText("Smaller garden pilot", { exact: true })).toBeVisible()
  await expect(page.getByRole("combobox", { name: "Choose chat" })).toHaveCount(0)
  await expect(page.getByRole("complementary", { name: "App sidebar" }).getByRole("button", { name: "New chat", exact: true })).toBeVisible()
  expect(recoveryReads).toBe(0)
  historyOffline = protocol === "json"
  await page.reload()
  if (historyOffline) {
    const retry = page.getByText("Chats temporarily unavailable.", { exact: true })
    await expect(retry).toBeVisible()
    historyOffline = false
    await expect(retry).toHaveCount(0)
  }
  await expect(page.getByRole("region", { name: "Chat conversation" })).not.toBeVisible()
  await input.hover()
  await page.getByRole("button", { name: "Open", exact: true }).click()
  await expect(page.getByRole("region", { name: "Chat conversation" }).getByText("Smaller garden pilot", { exact: true })).toBeVisible()
  await expect(page.getByRole("list", { name: "Conversation", exact: true }).getByRole("listitem")).toHaveCount(2)
  await expect(page.getByRole("textbox")).toHaveCount(1)
  expect(turns).toHaveLength(2)
  // Returning focus revalidates without clearing bubbles, the preview or draft.
  await input.fill("Keep this draft during revalidation")
  let releaseRead = () => {}
  readGate = new Promise<void>(resolve => { releaseRead = resolve })
  const beforeFocusReads = recoveryReads, beforeFocusThreads = threadReads
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"))
    document.dispatchEvent(new Event("visibilitychange"))
    window.dispatchEvent(new Event("focus"))
  })
  await expect.poll(() => recoveryReads).toBe(beforeFocusReads + 1)
  await expect(page.getByRole("list", { name: "Conversation", exact: true }).getByRole("listitem")).toHaveCount(2)
  await expect(page.getByRole("region", { name: "Chat conversation" }).getByText("Smaller garden pilot", { exact: true })).toBeVisible()
  await expect(input).toHaveText("Keep this draft during revalidation")
  await expect(input).toHaveAttribute("contenteditable", "true")
  await input.fill("Keep typing during revalidation")
  await expect(page.getByRole("button", { name: "Generate plan", exact: true })).toBeDisabled()
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeDisabled()
  releaseRead(); readGate = undefined
  await expect.poll(() => threadReads).toBe(beforeFocusThreads + 1)
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeEnabled()
  await expect(input).toHaveText("Keep typing during revalidation")
  await input.fill("")
  const readsBeforeReopen = threadReads
  await page.evaluate(() => { (window as unknown as { chatFrame: Element | null }).chatFrame = document.querySelector('[data-workspace-chat-session]') })
  await page.getByRole("button", { name: "Minimize chat", exact: true }).click()
  await expect.poll(async () => (await page.locator('[data-workspace-chat-session]').boundingBox())!.height).toBeLessThan(80)
  await page.evaluate(() => {
    const state = window as unknown as { chatHeights: number[] }
    state.chatHeights = []
    const sample = () => {
      state.chatHeights.push(document.querySelector('[data-workspace-chat-session]')!.getBoundingClientRect().height)
      if (state.chatHeights.length < 45) requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
  await page.getByRole("complementary", { name: "App sidebar" }).getByRole("button", { name: "Smaller garden pilot", exact: true }).click()
  await expect(page.getByRole("region", { name: "Chat conversation" })).toBeVisible()
  await expect(page.getByRole("button", { name: "New chat", exact: true })).toBeEnabled()
  expect(threadReads).toBe(readsBeforeReopen + 1)
  await page.waitForFunction(() => (window as unknown as { chatHeights: number[] }).chatHeights.length === 45)
  const heights = await page.evaluate(() => (window as unknown as { chatHeights: number[] }).chatHeights)
  expect(heights.some(height => height > Math.min(...heights) + 5 && height < Math.max(...heights) - 5)).toBe(true)
  expect(await page.evaluate(() => (window as unknown as { chatFrame: Element | null }).chatFrame === document.querySelector('[data-workspace-chat-session]'))).toBe(true)
  await input.fill("Keep this unsent draft")
  const expandedInput = await input.boundingBox()
  await page.getByRole("button", { name: "Minimize chat", exact: true }).click()
  await expect(page.getByRole("region", { name: "Chat conversation" })).not.toBeVisible()
  await expect(input).toHaveText("Keep this unsent draft")
  await input.hover()
  await page.getByRole("button", { name: "Open", exact: true }).click()
  await expect(page.getByRole("region", { name: "Chat conversation" })).toBeVisible()
  await expect(input).toHaveText("Keep this unsent draft")
  await expect.poll(async () => Math.abs((await input.boundingBox())!.y - expandedInput!.y)).toBeLessThan(1)
  await input.fill("")
  expect(turns).toHaveLength(2)
  await expect(page.getByText(/credits charged|Maximum approved|OpenAI ·/)).toHaveCount(0)
  await page.screenshot({path: `.tmp/chat-ui-${protocol}-light.png`})
  if (protocol === "stream") {
    const before = await input.boundingBox()
    await page.locator('[data-slot="message-scroller-viewport"]').evaluate(node => { node.scrollTop = 0 })
    const after = await input.boundingBox()
    expect(after!.y).toBeCloseTo(before!.y, 0)
    await page.evaluate(() => document.documentElement.classList.add("dark"))
    await page.setViewportSize({width:390,height:844})
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({path: ".tmp/chat-ui-mobile-dark.png"})
    await page.setViewportSize({width:1100,height:950})
  }
  await page.getByRole("button", { name: "New chat", exact: true }).click()
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toHaveCount(0)
  await expect(input).toHaveText("")
  await input.fill("Plan another community project")
  await input.press("Enter")
  await expect.poll(() => turns.length).toBe(3)
  expect(turns[2].request.parentRunId).toBeUndefined()
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeEnabled()
  await page.getByRole("complementary", { name: "App sidebar" }).getByRole("button", { name: "Smaller garden pilot", exact: true }).click()
  await expect(page.getByRole("region", { name: "Chat conversation" }).getByText("Smaller garden pilot", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  const state = async () => JSON.parse(await page.getByTestId("revision-state").textContent() ?? "{}")
  await expect.poll(async () => (await state()).particles.length).toBe(2)
  expect((await state()).particles.find((particle: { type: string }) => particle.type === "objective").title).toBe("Smaller garden pilot")
  expect(turns).toHaveLength(3)
})

for (const chat of ["workspace", "chatkit"]) test(`chat sidebar collapses, renames, pins and deletes persisted entries (${chat})`, async ({ page }) => {
  const entries = ["First chat", "Second chat", "Third chat"].map((title, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 201).padStart(12, "0")}`,
    rootId: `00000000-0000-4000-8000-${String(index + 201).padStart(12, "0")}`,
    turn: 1, createdAt: `2026-11-05T12:0${index}:00Z`, status: "succeeded", responseKind: "answer", title, pinned: false, metadataRevision: 0, deleted: false,
  }))
  let transportCalls = 0
  await page.route(/\/api\/workspace-ai\/(research|chatkit)$/, route => { transportCalls++; return route.abort() })
  await page.route("https://cdn.platform.openai.com/**/chatkit.js", route => { transportCalls++; return route.abort() })
  await page.route("**/__fixture/conversation", route => {
    const { rootId } = route.request().postDataJSON()
    const current = entries.filter(entry => !entry.deleted && (!rootId || entry.rootId === rootId))
    return route.fulfill({ json: { entries: current, ...(rootId ? { turns: current.map(entry => ({ ...entry,
      prompt: "Earlier request", summary: "Saved answer " + entry.id, applied: false, unavailable: false })) } : {}) } })
  })
  await page.route("**/__fixture/revision-read", route => {
    const { id, target } = route.request().postDataJSON()
    const entry = entries.find(row => row.id === id && !row.deleted)
    if (!entry) return route.fulfill({ json: { error: "Chat unavailable." } })
    return route.fulfill({ json: { run: { version: 1, id, status: "succeeded", credits: 0, resultRevision: 1,
      applicability: "read_only", result: { runId: id, target, responseKind: "answer", title: entry.title,
        summary: "Saved answer " + entry.id, questions: [], decisions: [], removeReferences: [], sources: [], items: [] } } } })
  })
  await page.route("**/__fixture/conversation-update", route => {
    const {change} = route.request().postDataJSON()
    const entry = entries.find(entry => entry.rootId === change.rootId)!
    expect(change.revision).toBe(entry.metadataRevision)
    entry.metadataRevision++
    if (change.action === "rename") entry.title=change.title
    if (change.action === "pin") entry.pinned=change.pinned
    if (change.action === "delete") entry.deleted=true
    return route.fulfill({json:{ok:true}})
  })
  await page.goto(`/?revisions&new-objective&chat=${chat}`)
  const sidebar = page.getByRole("complementary", {name:"App sidebar"})
  const recent = sidebar.getByRole("button",{name:"Recents",exact:true})
  const newChat = sidebar.getByRole("button",{name:"New chat",exact:true})
  await expect(newChat).toBeEnabled()
  const transcript = page.getByRole("region", { name: "Chat conversation" })
  if (chat === "workspace") await sidebar.getByRole("button", { name: "Third chat", exact: true }).click()
  await expect(transcript.getByText("Saved answer " + entries[2].id)).toBeVisible()
  const a=await recent.boundingBox(),b=await newChat.boundingBox()
  expect(Math.abs(a!.y+a!.height/2-b!.y-b!.height/2)).toBeLessThan(2)
  await page.mouse.move(800,800)
  await expect(recent.locator("svg")).toHaveCSS("opacity","0")
  await recent.hover();await expect(recent.locator("svg")).toHaveCSS("opacity","1")
  await recent.click();await expect(sidebar.getByRole("button",{name:"First chat",exact:true})).not.toBeVisible()
  await recent.click()
  await sidebar.getByRole("button",{name:"First chat",exact:true}).hover()
  await sidebar.getByRole("button",{name:"Options for First chat",exact:true}).click()
  await expect(page.getByRole("menuitem")).toHaveCount(3)
  await page.getByRole("menuitem",{name:"Rename",exact:true}).click()
  const name=sidebar.getByRole("textbox",{name:"Chat name"});await expect(name).toBeFocused()
  await name.fill("Renamed chat");await name.press("Enter")
  await expect(sidebar.getByRole("button",{name:"Renamed chat",exact:true})).toBeEnabled()
  await expect(sidebar.getByRole("button",{name:"Renamed chat",exact:true})).toBeFocused()
  await sidebar.getByRole("button",{name:"Renamed chat",exact:true}).hover()
  await sidebar.getByRole("button",{name:"Pin Renamed chat",exact:true}).click()
  await expect(sidebar.getByRole("button",{name:"Unpin Renamed chat",exact:true})).toBeEnabled()
  await expect(sidebar.locator('[data-sidebar="menu-button"]').first()).toHaveText("Renamed chat")
  await page.reload();await expect(newChat).toBeEnabled()
  await expect(sidebar.locator('[data-sidebar="menu-button"]').first()).toHaveText("Renamed chat")
  await sidebar.getByRole("button",{name:"Renamed chat",exact:true}).click()
  await expect(sidebar.getByRole("button",{name:"Renamed chat",exact:true})).toHaveAttribute("aria-current","page")
  const selectedAnswer = transcript.getByText("Saved answer " + entries[0].id)
  await expect(selectedAnswer).toBeVisible()
  await expect(newChat).toBeEnabled()
  await sidebar.getByRole("button",{name:"Options for Renamed chat",exact:true}).click()
  await page.getByRole("menuitem",{name:"Delete",exact:true}).click()
  await page.getByRole("alertdialog").getByRole("button",{name:"Cancel",exact:true}).click()
  expect(entries[0].deleted).toBe(false)
  await sidebar.getByRole("button",{name:"Renamed chat",exact:true}).hover()
  await sidebar.getByRole("button",{name:"Options for Renamed chat",exact:true}).click()
  await page.getByRole("menuitem",{name:"Delete",exact:true}).click()
  await page.getByRole("alertdialog").getByRole("button",{name:"Delete",exact:true}).click()
  await expect(sidebar.getByRole("button",{name:"Renamed chat",exact:true})).toHaveCount(0)
  await expect(selectedAnswer).toHaveCount(0)
  await page.reload();await expect(newChat).toBeEnabled()
  await expect(sidebar.getByRole("button",{name:"Renamed chat",exact:true})).toHaveCount(0)
  expect(transportCalls).toBe(0)
})

test("chat revalidation keeps verified history until a rejected read removes it", async ({ page }) => {
  const id = "00000000-0000-4000-8000-000000000301"
  const entry = { id, rootId: id, turn: 1, createdAt: "2026-11-05T12:00:00Z", status: "failed", title: "Private chat" }
  let denied = false, providerCalls = 0, reads = 0
  let gate: Promise<void> | undefined
  await page.route("**/api/workspace-ai/research", route => { providerCalls++; return route.abort() })
  await page.route("**/__fixture/conversation", async route => {
    reads++
    await gate
    const { rootId } = route.request().postDataJSON()
    return route.fulfill({ json: { entries: [entry], ...(rootId ? { turns: [{ ...entry,
      prompt: denied ? "" : "Private prior request", summary: null, title: null, applied: false, unavailable: denied,
    }] } : {}) } })
  })
  await page.route("**/__fixture/revision-read", route => route.fulfill({ json: { run: {
    version: 1, id, status: "failed", credits: 0, result: null, resultRevision: null, applicability: "unavailable",
  } } }))
  await page.goto("/?revisions&new-objective")
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  await expect(page.getByRole("button", { name: "Open", exact: true })).toBeAttached()
  await input.hover()
  await page.getByRole("button", { name: "Open", exact: true }).click()
  const message = page.getByRole("region", { name: "Chat conversation" }).getByText("Private prior request", { exact: true })
  await expect(message).toBeVisible()
  let release = () => {}
  gate = new Promise<void>(resolve => { release = resolve })
  denied = true
  const before = reads
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" })
    document.dispatchEvent(new Event("visibilitychange"))
  })
  await expect(message).toBeVisible()
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" })
    document.dispatchEvent(new Event("visibilitychange"))
    window.dispatchEvent(new Event("focus"))
  })
  await expect.poll(() => reads).toBe(before + 1)
  await expect(message).toBeVisible()
  release(); gate = undefined
  await expect(message).toHaveCount(0)
  expect(reads).toBe(before + 2)
  expect(providerCalls).toBe(0)
})

for (const protocol of ["json", "stream", "board"] as const) test(`reopened chat revises its accepted plan without changing notes or dependencies (${protocol})`, async ({ page }) => {
  const turns: { request: ResearchRequest; result: ResearchResult }[] = []
  const graph = () => page.evaluate(() => JSON.parse(localStorage.getItem("revision-graph") ?? '{"particles":[]}'))
  const saved = async (id: string) => {
    const state = await graph()
    return state.particles.find((p: { type: string; data: { planning?: { proposals: { researchRunId?: string }[] } } }) =>
      p.type === "objective" && p.data.planning?.proposals.some(proposal => proposal.researchRunId === id))
  }
  await page.route("**/__fixture/conversation", async route => {
    const { rootId } = route.request().postDataJSON()
    const selected = rootId ? turns : turns.slice(-1)
    const entries = selected.map(turn => ({ id: turn.request.id, rootId: turns[0].request.id, target: turn.request.target,
      turn: turns.indexOf(turn) + 1, createdAt: `2026-11-05T12:00:0${turns.indexOf(turn)}Z`, status: "succeeded", responseKind: "proposal", title: turn.result.title }))
    await route.fulfill({ json: { entries, ...(rootId ? { turns: await Promise.all(selected.map(async (turn, index) => {
      const applied = await saved(turn.request.id)
      return { ...entries[index], prompt: turn.request.prompt, summary: applied ? null : turn.result.summary, title: turn.result.title,
        applied: Boolean(applied), unavailable: false, ...(applied ? { savedPlan: { id: applied.id, title: applied.title, description: null } } : {}) }
    })) } : {}) } })
  })
  await page.route("**/__fixture/conversation-prepare", async route => {
    const parent = turns.find(turn => turn.request.id === route.request().postDataJSON().parentRunId)!
    const objective = await saved(parent.request.id)
    const plan = objective?.data.planning.plans[0]
    await route.fulfill({ json: plan ? { target: { organizationId: scope.organizationId, objectiveId: objective.id, revision: objective.revision, plan: { id: plan.id, revision: plan.revision } } }
      : { error: "Accept the proposed plan on the board before revising it in chat." } })
  })
  await page.route("**/__fixture/revision-read", async route => {
    const id = route.request().postDataJSON().id, turn = turns.find(turn => turn.request.id === id)!
    const applied = await saved(id)
    await route.fulfill({ json: { run: { version: 1, resultRevision: 1, applicability: applied ? "already_applied" : "review_required",
      id, credits: 1, status: "succeeded", result: applied ? null : turn.result, ...(applied ? { appliedObjectiveId: applied.id } : {}) } } })
  })
  await page.route("**/api/workspace-ai/research", async route => {
    const request = route.request().postDataJSON() as ResearchRequest
    const state = await graph(), kept = state.particles.filter((p: {type: string}) => p.type === "activity")
    const result: ResearchResult = { runId: request.id, target: request.target, title: kept.length ? "Revised garden pilot" : "Garden pilot", summary: "Prepare the garden.", questions: [], decisions: [], removeReferences: [],
      sources: kept.map((p: {id: string; title: string; revision: number}) => ({ id: `particle:${p.id}`, title: p.title, href: "/workspace", revision: String(p.revision), checkedAt: new Date().toISOString(), kind: "workspace" })),
      items: kept.length ? [] : ["Welcome volunteers", "Prepare check-in"].map((title, index) => ({ key: `note${index}`, title, kind: kept.length ? "reference" : "note", description: "Keep the work", referenceId: kept.length ? `particle:${kept.find((p: {title: string}) => p.title === title).id}` : null, evidenceIds: [], dependsOn: index ? ["note0"] : [] })) }
    turns.push({ request, result })
    await page.evaluate(result => localStorage.setItem(`revision-result:${result.runId}`, JSON.stringify(result)), result)
    expect(route.request().headers()["x-coach-house-chat"]).toBe("1")
    const run = { version: 1, id: request.id, resultRevision: 1, applicability: "review_required", credits: 1, status: "succeeded", result }
    if (protocol !== "stream") await route.fulfill({ json: { run } })
    else {
      const response = createUIMessageStreamResponse({ stream: createUIMessageStream({ execute: ({ writer }) => {
        writer.write({ type: "start", messageId: request.id })
        writer.write({ type: "data-research", transient: true, data: {
          version: 1, streamId: crypto.randomUUID(), runId: request.id, requestId: request.id, target: request.target,
          scope: { organizationId: scope.organizationId, canvasId: null, userId: scope.userId }, emittedAt: new Date().toISOString(),
          sequence: 1, kind: "run.snapshot", payload: { watermark: 1, run },
        } })
        writer.write({ type: "finish" })
      } }) })
      await route.fulfill({ status: 200, headers: Object.fromEntries(response.headers), body: await response.text() })
    }
  })
  const openSavedReview = async () => {
    const unapplied = turns.length === 1 && !await saved(turns[0].request.id)
    await page.goto("/?revisions&new-objective&chat=chatkit" + (protocol === "board" ? "&visible-placement" : "&review-handoff"))
    if (unapplied) {
      const review = page.getByRole("region", { name: "Planning review" })
      await review.getByRole("button", { name: "Edit preview" }).click()
      await review.getByText("Prerequisites (1)", { exact: true }).click()
      await expect(review.getByRole("group", { name: "Prerequisites for item 2" }).getByRole("checkbox")).toBeChecked()
      const summary = review.getByRole("textbox", { name: "Summary", exact: true })
      await summary.fill("Prepare the garden with our volunteers.")
      await expect(review.getByText("Draft saved · not added to plan", { exact: true })).toBeVisible()
      await page.reload()
      await expect(summary).toHaveValue("Prepare the garden with our volunteers.")
      await review.getByRole("button", { name: "Review changes" }).click()
      if (protocol === "board") {
        await expect(review.getByRole("button", { name: "Add whole plan to canvas" })).toBeEnabled()
        return
      }
      await expect(review.getByRole("button", { name: "Add whole plan to canvas" })).toHaveCount(0)
    }
    await page.goto(`/?revisions&new-objective&chat=workspace&thread=${turns[0].request.id}`)
  }
  await page.goto("/?revisions&new-objective")
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  await input.fill("Plan a garden"); await input.press("Enter")
  await page.getByRole("button", { name: "Generate plan", exact: true }).click()
  if (protocol !== "stream") {
    await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeEnabled()
    const inlinePlan = page.getByRole("form", {name:"Plan a new objective"})
    expect(await inlinePlan.evaluate(el => parseFloat(getComputedStyle(el).maxWidth))).toBeLessThan(390)
    if (process.env.MANAGED_CANVAS_PLAN_FIXTURE === "1") await expect(inlinePlan.locator('[data-chat-plan-particle="notes"]')).toHaveCount(2)
    await openSavedReview()
  }
  if (protocol === "board") {
    await page.evaluate(() => {
      document.addEventListener("animationstart", event => {
        if (event.target instanceof HTMLElement && event.target.closest(".react-flow__node")) {
          event.target.dataset.testEntrance = event.animationName
        }
      })
    })
  }
  await page.getByRole("button", { name: "Add whole plan to canvas", exact: true }).click()
  if (protocol === "board") {
    await expect.poll(async () => (await graph()).particles.length).toBe(3)
    const added = (await graph()).particles
    await expect(page.locator('.react-flow__node [data-test-entrance="enter"]').first()).toBeVisible()
    const chat = page.locator('[data-workspace-canvas-chat="true"]')
    for (const item of added) {
      const node = page.locator(`[data-id="${item.id}"]`)
      await expect(node).toBeVisible()
      await expect.poll(async () => {
        const box = await node.boundingBox(), dock = await chat.boundingBox()
        return box && dock && (box.x + box.width <= dock.x || box.x >= dock.x + dock.width ||
          box.y + box.height <= dock.y || box.y >= dock.y + dock.height)
      }).toBe(true)
    }
    await page.reload()
    expect((await graph()).particles).toEqual(added)
    await expect(page.getByRole("button", { name: "Add whole plan to canvas" })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Open Garden pilot on board" })).toBeVisible()
    return
  }
  await page.getByRole("list", { name: "Objectives list" }).getByRole("button", { name: "Garden pilot Not started", exact: true }).click()
  await page.getByRole("button", { name: "Accept Garden pilot", exact: true }).click()
  const accepted = await graph(), objective = accepted.particles.find((p: {type: string}) => p.type === "objective")
  const originalPlan = objective.data.planning.plans[0]
  const notes = accepted.particles.filter((p: {id: string}) => originalPlan.particleIds.includes(p.id))
  expect(notes.map((p: {title: string}) => p.title).sort()).toEqual(["Prepare check-in", "Welcome volunteers"])
  expect(originalPlan.links).toEqual([{ source: notes.find((p: {title: string}) => p.title === "Welcome volunteers").id,
    target: notes.find((p: {title: string}) => p.title === "Prepare check-in").id }])
  if (protocol === "json") await page.goto(`/?revisions&new-objective&chat=workspace&thread=${turns[0].request.id}`)
  else { await page.reload(); await input.hover(); await page.getByRole("button", { name: "Open", exact: true }).click() }
  await expect(input).toHaveAttribute("contenteditable", "true")
  await input.fill("Rename this plan Revised garden pilot. Keep the same work."); await input.press("Enter")
  await expect.poll(() => turns.length).toBe(2)
  expect(turns[1].request.parentRunId).toBe(turns[0].request.id)
  expect(turns[1].request.target).toEqual({ organizationId: scope.organizationId, objectiveId: objective.id, revision: objective.revision, plan: { id: originalPlan.id, revision: originalPlan.revision } })
  await expect(page.getByRole("button", { name: "Add proposal", exact: true })).toBeEnabled()
  const preserved = page.waitForResponse(response => response.url().endsWith("/__fixture/research-draft") &&
    response.request().postDataJSON().id === turns[1].request.id && response.request().postDataJSON().input?.attempted === true)
  await page.getByRole("button", { name: "Add proposal", exact: true }).click()
  expect((await (await preserved).json()).checkpoint).toMatchObject({ attempted: true, draft: { title: "Revised garden pilot", items: [] } })
  await page.getByRole("list", { name: "Objectives list" }).getByRole("button", { name: "Garden pilot Not started", exact: true }).click()
  await page.getByRole("button", { name: "Accept Revised garden pilot", exact: true }).click()
  await expect(page.getByRole("button", { name: "Accept Revised garden pilot", exact: true })).toHaveCount(0)
  const revised = await graph(), next = revised.particles.find((p: {id: string}) => p.id === objective.id)
  expect(revised.particles.map((p: {id: string}) => p.id)).toEqual(accepted.particles.map((p: {id: string}) => p.id))
  expect(next.data.planning.plans).toHaveLength(1)
  expect(next.data.planning.plans[0]).toMatchObject({ id: originalPlan.id, title: "Revised garden pilot", particleIds: originalPlan.particleIds, links: originalPlan.links })
  expect(revised.particles.filter((p: {id: string}) => originalPlan.particleIds.includes(p.id))).toEqual(notes)
  await page.goto("/?revisions&new-objective"); await input.hover(); await page.getByRole("button", { name: "Open", exact: true }).click()
  await expect(input).toHaveAttribute("contenteditable", "true")
  await expect(page.getByRole("list", { name: "Conversation", exact: true }).getByRole("listitem")).toHaveCount(2)
  expect(await graph()).toEqual(revised)
  expect(turns).toHaveLength(2)
})

test("older chat pages preserve scroll and drafts without generating or resetting the chat", async ({ page }) => {
  const rootId = "00000000-0000-4000-8000-000000000501"
  const turns = Array.from({ length: 16 }, (_, index) => ({ id: `00000000-0000-4000-8000-${String(501 + index).padStart(12, "0")}`, rootId,
    turn: index + 1, createdAt: `2026-11-05T12:${String(index).padStart(2, "0")}:00Z`, status: "failed", title: "Long chat",
    prompt: `Earlier request ${index + 1}: preserve the existing work and all its details.`, summary: null, applied: false, unavailable: false }))
  let providerCalls = 0, olderReads = 0, denied = false
  await page.route("**/api/workspace-ai/research", route => { providerCalls++; return route.abort() })
  await page.route("**/__fixture/conversation", async route => {
    const body = route.request().postDataJSON()
    if (!body.rootId) return route.fulfill({ json: { entries: [turns[15]] } })
    if (body.beforeTurn) olderReads++
    const selected = turns.filter(turn => !body.beforeTurn || turn.turn < body.beforeTurn).slice(-12)
    return route.fulfill({ json: { entries: selected, turns: selected.map(turn => denied && turn.turn <= 4 ? { ...turn, unavailable: true, prompt: "" } : turn),
      beforeTurn: selected.length === 12 && selected[0].turn > 1 ? selected[0].turn : null } })
  })
  await page.route("**/__fixture/revision-read", route => route.fulfill({ json: { run: {
    version: 1, id: turns[15].id, status: "failed", credits: 0, result: null, resultRevision: null, applicability: "unavailable",
  } } }))
  await page.goto("/?revisions&new-objective")
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  await expect(page.getByRole("button", { name: "Open", exact: true })).toBeAttached()
  await input.hover(); await page.getByRole("button", { name: "Open", exact: true }).click()
  const viewport = page.locator('[data-slot="message-scroller-viewport"]')
  await expect(page.getByRole("list", { name: "Conversation", exact: true }).getByRole("listitem")).toHaveCount(12)
  expect(olderReads).toBe(0)
  await input.fill("Keep this unsent instruction")
  await viewport.hover(); await page.mouse.wheel(0, -5000)
  await expect(page.getByRole("list", { name: "Conversation", exact: true }).getByRole("listitem")).toHaveCount(16)
  expect(olderReads).toBe(1)
  await expect(input).toHaveText("Keep this unsent instruction")
  await expect.poll(() => viewport.evaluate(node => node.scrollTop)).toBeGreaterThan(0)
  await viewport.evaluate(node => { node.scrollTop = 0 })
  await expect(page.getByText(turns[0].prompt, { exact: true })).toBeVisible()
  // A focus refresh reauthorizes older loaded pages too.
  denied = true
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect(page.getByText(turns[0].prompt, { exact: true })).toHaveCount(0)
  await expect(page.getByRole("list", { name: "Conversation", exact: true }).getByRole("listitem")).toHaveCount(12)
  await expect(input).toHaveText("Keep this unsent instruction")
  expect(providerCalls).toBe(0)
})

for (const protocol of ["json", "stream"] as const) test(`answers and clarification remain chat messages through reload and a later proposal (${protocol})`, async ({ page }) => {
  const turns: { request: ResearchRequest; result: ResearchResult }[] = []
  let draftReads = 0
  page.on("request", request => { if (request.url().includes("/__fixture/research-draft")) draftReads++ })
  const snapshot = (turn: typeof turns[number]) => ({ version: 1, id: turn.request.id, status: "succeeded", credits: 1, resultRevision: 1,
    applicability: turn.result.responseKind === "proposal" ? "review_required" : "read_only", result: turn.result })
  await page.route("**/__fixture/conversation", async route => {
    const rootId = route.request().postDataJSON().rootId
    const selected = rootId ? turns : turns.slice(-1)
    const entries = selected.map(turn => ({ id: turn.request.id, rootId: turns[0].request.id, turn: turns.indexOf(turn) + 1,
      createdAt: `2026-11-05T12:00:0${turns.indexOf(turn)}Z`, status: "succeeded", title: turn.result.title, responseKind: turn.result.responseKind }))
    await route.fulfill({ json: { entries, ...(rootId ? { turns: selected.map((turn, index) => ({ ...entries[index], prompt: turn.request.prompt, title: turn.result.title, summary: turn.result.summary, applied: false, unavailable: false })) } : {}) } })
  })
  await page.route("**/__fixture/revision-read", async route => {
    const turn = turns.find(turn => turn.request.id === route.request().postDataJSON().id)!
    await route.fulfill({ json: { run: snapshot(turn) } })
  })
  await page.route("**/api/workspace-ai/research", async route => {
    const request = route.request().postDataJSON() as ResearchRequest
    const responseKind = turns.length === 0 ? "answer" : turns.length === 1 ? "clarify" : "proposal"
    const result: ResearchResult = { runId: request.id, target: request.target, responseKind, answerEvidenceIds: [], title: "Volunteer pilot",
      summary: responseKind === "answer" ? "A pilot tests a small version first." : responseKind === "clarify" ? "How many volunteers will attend?" : "Start with five volunteers.",
      questions: [], decisions: [], removeReferences: [], sources: [], items: responseKind === "proposal" ? [{ key: "first", title: "Welcome five volunteers", kind: "note", description: "Check in five volunteers.", referenceId: null, evidenceIds: [], dependsOn: [] }] : [] }
    const turn = { request, result }; turns.push(turn)
    await page.evaluate(result => localStorage.setItem(`revision-result:${result.runId}`, JSON.stringify(result)), result)
    const run = snapshot(turn)
    if (protocol === "json") { await route.fulfill({ json: { run } }); return }
    const identity = { version: 1, streamId: crypto.randomUUID(), runId: request.id, requestId: request.id, target: request.target,
      scope: { organizationId: request.target.organizationId, canvasId: null, userId: scope.userId }, emittedAt: new Date().toISOString() }
    const response = createUIMessageStreamResponse({ stream: createUIMessageStream({ execute: ({ writer }) => {
      writer.write({ type: "start", messageId: request.id })
      const events = [{ kind: "run.started", payload: {} }, { kind: "run.snapshot", payload: { watermark: 2, run } }, { kind: "run.terminal", payload: { status: "succeeded" } }]
      events.forEach((event, index) => writer.write({ type: "data-research", data: { ...identity, sequence: index + 1, ...event }, transient: true }))
      writer.write({ type: "finish" })
    } }) })
    await route.fulfill({ status: 200, headers: Object.fromEntries(response.headers), body: await response.text() })
  })
  await page.goto("/?revisions&new-objective")
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  const chat = page.getByRole("region", { name: "Chat conversation" })
  await input.fill("What is a pilot?"); await input.press("Enter")
  await page.getByRole("button", { name: "Generate plan", exact: true }).click()
  await expect(chat.getByText("A pilot tests a small version first.", { exact: true })).toBeVisible()
  await expect(input).toBeEnabled()
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toHaveCount(0)
  await input.fill("Plan a volunteer pilot"); await input.press("Enter")
  await expect(chat.getByText("How many volunteers will attend?", { exact: true })).toBeVisible()
  expect(turns[1].request.parentRunId).toBe(turns[0].request.id)
  expect(draftReads).toBe(0)
  await page.reload()
  await input.hover(); await page.getByRole("button", { name: "Open", exact: true }).click()
  await expect(chat.getByText("How many volunteers will attend?", { exact: true })).toBeVisible()
  await expect(chat.getByText("A pilot tests a small version first.", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Edit preview", exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toHaveCount(0)
  expect(draftReads).toBe(0)
  await input.fill("Five volunteers"); await input.press("Enter")
  await expect(chat.getByText("Welcome five volunteers", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toBeEnabled()
  expect(turns[2].request.parentRunId).toBe(turns[1].request.id)
  expect(turns).toHaveLength(3)
})

test("structured questions preserve drafts and scope, reconcile one answer and retain independent Stop", async ({ page }) => {
  const other = "00000000-0000-4000-8000-000000000810"
  const turns: { request: ResearchRequest; question: ManagedQuestionProjection; complete: boolean; canceled: boolean }[] = []
  const responses: ManagedQuestionResponseRequest[] = []
  let conflictNext = false, denied = false, stops = 0, heldReads = 0
  let gate: Promise<void> | null = null, release = () => {}
  const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value))
  const question = (second: boolean): ManagedQuestionProjection => ({
    id: second ? "00000000-0000-4000-8000-000000000802" : "00000000-0000-4000-8000-000000000801",
    revision: 1, draftRevision: 0, state: "pending", canSubmit: false, lastDraftOperationId: null, receipt: null, cancellation: null, draft: [],
    questionnaire: { title: second ? "Optional follow-up" : "Choose a pilot", items: second ? [
      { name: "note", prompt: "Anything else?", description: null, required: false, multiple: false, choices: [], input: { label: "Additional detail", placeholder: "Optional detail" } },
    ] : [
      { name: "size", prompt: "How large should the pilot be?", description: null, required: true, multiple: false,
        choices: [{ value: "small", label: "Small pilot", description: null }, { value: "large", label: "Large pilot", description: null }], input: { label: "Another size", placeholder: "Describe a size" } },
      { name: "details", prompt: "Which details should we include?", description: "You can skip this question.", required: false, multiple: true,
        choices: [{ value: "budget", label: "Budget", description: null }, { value: "timeline", label: "Timeline", description: null }], input: { label: "Other detail", placeholder: "Another detail" } },
    ] },
  })
  const snapshot = (turn: typeof turns[number]) => ({ version: 1, id: turn.request.id, credits: null,
    status: turn.canceled ? "canceled" : turn.complete ? "succeeded" : turn.question.state === "unknown" ? "reconciling" : "running",
    resultRevision: turn.complete ? 1 : null, applicability: turn.complete ? "read_only" : "unavailable",
    result: turn.complete ? { runId: turn.request.id, target: turn.request.target, responseKind: "answer", title: "Planning questions",
      summary: "Start with the small pilot.", questions: [], decisions: [], removeReferences: [], sources: [], items: [] } : null,
    ...(!turn.complete ? { pendingQuestion: { ...copy(turn.question), canSubmit: !turn.canceled && turn.question.canSubmit } } : {}),
  })
  await page.route("**/__fixture/conversation", route => {
    const { rootId } = route.request().postDataJSON()
    const root = turns[0]?.request.id
    const entries = turns.map((turn, index) => ({ id: turn.request.id, rootId: root, turn: index + 1, createdAt: `2026-11-05T12:00:0${index + 1}Z`,
      status: turn.canceled ? "canceled" : turn.complete ? "succeeded" : "running", title: "Planning questions" }))
    const otherEntry = { id: other, rootId: other, turn: 1, createdAt: "2026-11-05T11:00:00Z", status: "succeeded", title: "Other private chat" }
    const selected = rootId === other ? [otherEntry] : entries
    return route.fulfill({ json: rootId ? { entries: selected, turns: selected.map(entry => ({ ...entry,
      prompt: entry.id === other ? "Explain a budget" : turns.find(turn => turn.request.id === entry.id)!.request.prompt,
      summary: entry.id === other ? "Keep a simple budget." : turns.find(turn => turn.request.id === entry.id)!.complete ? "Start with the small pilot." : null,
      applied: false, unavailable: false })) } : { entries: [otherEntry, ...entries.slice(-1)] } })
  })
  await page.route("**/__fixture/revision-read", route => {
    const { id, target } = route.request().postDataJSON()
    const turn = turns.find(value => value.request.id === id)
    return route.fulfill({ json: { run: turn ? snapshot(turn) : { version: 1, id, status: "succeeded", credits: 0,
      resultRevision: 1, applicability: "read_only", result: { runId: id, target, responseKind: "answer", title: "Other private chat",
        summary: "Keep a simple budget.", questions: [], decisions: [], removeReferences: [], sources: [], items: [] } } } })
  })
  await page.route("**/__fixture/managed-question-read", async route => {
    const { id } = route.request().postDataJSON(), turn = turns.find(value => value.request.id === id)!
    if (denied && turn === turns[1]) return route.fulfill({ json: { state: "denied", runId: id, reason: "access_denied", dispatch: false } })
    const projected = copy(turn.question)
    if (gate) { heldReads++; await gate }
    return route.fulfill({ json: { state: "ready", runId: id, question: projected } })
  })
  await page.route("**/__fixture/managed-question-draft", route => {
    const input = route.request().postDataJSON(), turn = turns.find(value => value.request.id === input.id)!, q = turn.question
    expect(input.questionId).toBe(q.id); expect(input.revision).toBe(q.revision)
    if (conflictNext) {
      conflictNext = false; q.draftRevision++
      q.draft = q.draft.map(answer => answer.name === "size" ? { ...answer, values: ["large"] } : answer)
      return route.fulfill({ json: { state: "conflict", runId: input.id, question: copy(q), dispatch: false } })
    }
    expect(input.draftRevision).toBe(q.draftRevision)
    q.draft = input.draft; q.draftRevision++; q.lastDraftOperationId = input.operationId
    q.canSubmit = q.questionnaire.items.every(item => q.draft.some(answer => answer.name === item.name && (answer.skipped || answer.values.length || answer.text?.trim())))
    return route.fulfill({ json: { state: "saved", runId: input.id, question: copy(q), dispatch: false } })
  })
  await page.route("**/__fixture/managed-question-cancel", route => {
    const input = route.request().postDataJSON(), turn = turns.find(value => value.request.id === input.id)!
    stops++; turn.canceled = true
    return route.fulfill({ json: { ok: true, requested: true, questionCanceled: false } })
  })
  await page.route("**/api/workspace-ai/research", async route => {
    const input = route.request().postDataJSON() as ResearchRequest | ManagedQuestionResponseRequest
    if ("kind" in input) {
      responses.push(input)
      const turn = turns.find(value => value.request.id === input.id)!
      expect(input.questionId).toBe(turn.question.id); expect(input.draftRevision).toBe(turn.question.draftRevision)
      turn.question.state = "unknown"; turn.question.canSubmit = false
      turn.question.receipt = { operationId: input.operationId, kind: input.mode, state: "unknown" }
      return route.fulfill({ json: { error: "Answer status is uncertain. Check status.", failure: { code: "run_interrupted" }, reserved: true } })
    }
    const turn = { request: input, question: question(turns.length > 0), complete: false, canceled: false }; turns.push(turn)
    const run = snapshot(turn), identity = { version: 1, streamId: crypto.randomUUID(), runId: input.id, requestId: input.id,
      target: input.target, scope: { organizationId: input.target.organizationId, canvasId: null, userId: scope.userId }, emittedAt: new Date().toISOString() }
    const response = createUIMessageStreamResponse({ stream: createUIMessageStream({ execute: ({ writer }) => {
      writer.write({ type: "start", messageId: input.id })
      writer.write({ type: "data-research", data: { ...identity, sequence: 1, kind: "run.started", payload: {} }, transient: true })
      writer.write({ type: "data-research", data: { ...identity, sequence: 2, kind: "run.snapshot", payload: { watermark: 2, run } }, transient: true })
      writer.write({ type: "finish" })
    } }) })
    return route.fulfill({ status: 200, headers: Object.fromEntries(response.headers), body: await response.text() })
  })
  await page.goto("/?revisions&new-objective")
  const sidebar = page.getByRole("complementary", { name: "App sidebar" })
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  const widget = page.getByRole("region", { name: "Question from assistant" })
  await sidebar.getByRole("button", { name: "New chat", exact: true }).click()
  await input.fill("Help me choose a pilot")
  await page.getByRole("button", { name: "Generate plan", exact: true }).click()
  await expect(widget.getByText("Choose a pilot", { exact: true })).toBeVisible()
  expect(await widget.locator("form form").count()).toBe(0)
  await widget.getByRole("radio", { name: "Small pilot", exact: true }).focus()
  await page.keyboard.press("Space")
  await expect(widget.getByRole("radio", { name: "Small pilot", exact: true })).toBeChecked()
  await expect(widget.getByText("Answers saved.", { exact: true })).toBeVisible()
  gate = new Promise<void>(resolve => { release = resolve })
  await widget.getByRole("button", { name: "Check question status", exact: true }).click()
  await expect.poll(() => heldReads).toBe(1)
  await sidebar.getByRole("button", { name: "Other private chat", exact: true }).click()
  await expect(page.getByText("Keep a simple budget.", { exact: true })).toBeVisible()
  gate = null; release()
  await expect(widget).toHaveCount(0)
  await sidebar.getByRole("button", { name: "Planning questions", exact: true }).click()
  await expect(widget.getByRole("radio", { name: "Small pilot", exact: true })).toBeChecked()
  await page.goto("/?revisions&new-objective&chat=chatkit")
  await sidebar.getByRole("button", { name: "Planning questions", exact: true }).click()
  await expect(page.getByRole("region", { name: "Planning review" })).toBeVisible()
  expect(new URL(page.url()).searchParams.get("chat")).toBe("chatkit")
  await expect(widget.getByRole("radio", { name: "Small pilot", exact: true })).toBeChecked()
  expect(turns).toHaveLength(1)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: "dark" })
  expect(await widget.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  expect((await widget.getByRole("button", { name: "Submit answers", exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await widget.getByRole("button", { name: "Next", exact: true }).focus()
  await page.keyboard.press("Enter")
  await widget.getByRole("checkbox", { name: "Budget", exact: true }).check()
  await widget.getByRole("checkbox", { name: "Timeline", exact: true }).check()
  await widget.getByRole("textbox", { name: "Other detail", exact: true }).fill("A short weekly update")
  await expect(widget.getByText("Answers saved.", { exact: true })).toBeVisible()
  expect(turns[0].question.draft.find(answer => answer.name === "details")).toMatchObject({ values: ["budget", "timeline"], text: "A short weekly update" })
  await widget.getByRole("button", { name: "Skip", exact: true }).click()
  await expect(widget.getByText("Answers saved.", { exact: true })).toBeVisible()
  expect(turns[0].question.draft.find(answer => answer.name === "details")).toMatchObject({ values: [], text: null, skipped: true })
  await widget.getByRole("button", { name: "Previous", exact: true }).click()
  conflictNext = true
  await widget.getByRole("radio", { name: "Large pilot", exact: true }).check()
  await expect(widget.getByRole("button", { name: "Reload saved answers", exact: true })).toBeVisible()
  await expect(widget.getByRole("button", { name: "Submit answers", exact: true })).toBeDisabled()
  await widget.getByRole("button", { name: "Reload saved answers", exact: true }).click()
  await expect(widget.getByRole("radio", { name: "Large pilot", exact: true })).toBeChecked()
  await widget.getByRole("radio", { name: "Small pilot", exact: true }).check()
  await expect(widget.getByText("Answers saved.", { exact: true })).toBeVisible()
  await widget.getByRole("button", { name: "Submit answers", exact: true }).dblclick()
  await expect.poll(() => responses.length).toBe(1)
  expect(responses[0]).toMatchObject({ id: turns[0].request.id, kind: "managed_question_response", mode: "answer" })
  expect(responses[0]).not.toHaveProperty("prompt"); expect(responses[0]).not.toHaveProperty("maximumCredits")
  const unknownRead = page.waitForResponse(response => response.url().endsWith("/__fixture/revision-read"))
  await widget.getByRole("button", { name: "Check question status", exact: true }).click()
  expect((await (await unknownRead).json()).run.pendingQuestion.state).toBe("unknown")
  await expect(widget.getByText("Answer status is unconfirmed.", { exact: true })).toBeVisible()
  await expect(widget.getByRole("button", { name: "Submit answers", exact: true })).toBeDisabled()
  turns[0].complete = true; turns[0].question.state = "answered"; turns[0].question.receipt!.state = "accepted"
  await widget.getByRole("button", { name: "Check question status", exact: true }).click()
  await expect(widget).toHaveCount(0)
  await page.goto("/?revisions&new-objective&chat=workspace&thread=" + turns[0].request.id)
  await expect(page.getByText("Start with the small pilot.", { exact: true })).toBeVisible()
  expect(responses).toHaveLength(1); expect(turns).toHaveLength(1)
  await input.fill("Ask another question"); await input.press("Enter")
  await expect(widget.getByText("Anything else?", { exact: true })).toBeVisible()
  expect(turns[1].request.parentRunId).toBe(turns[0].request.id)
  denied = true
  await widget.getByRole("button", { name: "Check question status", exact: true }).click()
  await expect(widget.getByText("This question is no longer available. You can still request Stop.", { exact: true })).toBeVisible()
  await expect(widget.getByText("Anything else?", { exact: true })).toHaveCount(0)
  await widget.getByRole("button", { name: "Cancel question and stop", exact: true }).focus()
  await page.keyboard.press("Enter")
  await expect(page.getByText("Research stopped.", { exact: true })).toBeVisible()
  await expect(widget).toHaveCount(0)
  await expect(input).toBeEditable()
  await input.fill("Continue after Stop")
  await input.press("Enter")
  await expect(widget.getByText("Anything else?", { exact: true })).toBeVisible()
  expect(turns).toHaveLength(3)
  expect(turns[2].request).toMatchObject({
    prompt: "Continue after Stop", parentRunId: turns[1].request.id, target: turns[1].request.target,
  })
  expect(stops).toBe(1); expect(responses).toHaveLength(1)
})

test("native context capability bounds selection and preserves plain chat and explicit profile transitions", async ({ page }) => {
  const old = "00000000-0000-4000-8000-000000000901"
  const requests: ResearchRequest[] = []
  const turns: { request: ResearchRequest; rootId: string; summary: string }[] = []
  const items = [
    { id: "document:mission", revision: null, title: "Mission", group: "Documents", sourceKind: "native_document", available: true },
    { id: "document:budget", revision: "2", title: "Budget", group: "Documents", sourceKind: "native_document", available: true },
    { id: "document:drive-policy", revision: "3", title: "Drive policy", group: "Documents", detail: "Google Drive", available: true },
    { id: "file:upload", revision: "4", title: "Uploaded policy", group: "Documents", detail: "Uploaded file", available: true },
    { id: "document:linked", revision: "5", title: "Linked file", group: "Documents", available: true },
    { id: "document:changed", revision: "6", title: "Changed document", group: "Documents", sourceKind: "native_document", available: true },
  ]
  await page.route("**/__fixture/quote", route => route.fulfill({ json: {
    billingMode: "staging_allowance", maximumCredits: 0, tariffVersion: "native-fixture-v1", provider: "OpenAI", model: "gpt-6.1-sol",
    nativeContext: { sourceKind: "native_document", maximumSources: 1, maximumCharacters: 6000 },
    stagingAllowance: { maximumSubmissions: 20, remainingSubmissions: 20, expiresAt: "2030-01-15T18:00:00Z", memberBilling: "disabled" },
  } }))
  await page.route("**/__fixture/composer-context", route => route.fulfill({ json: { items, unavailable: [] } }))
  const oldEntry = { id: old, rootId: old, turn: 1, status: "succeeded", title: "Earlier plain chat", createdAt: "2026-11-05T11:00:00Z" }
  await page.route("**/__fixture/conversation", route => {
    const { rootId } = route.request().postDataJSON()
    const entries = turns.map((turn, index) => ({ id: turn.request.id, rootId: turn.rootId, turn: turns.filter(value => value.rootId === turn.rootId).indexOf(turn) + 1,
      status: "succeeded", title: "Native-capable chat", createdAt: `2026-11-05T12:00:0${index}Z` }))
    const selected = rootId === old ? [oldEntry] : entries.filter(entry => entry.rootId === rootId)
    return route.fulfill({ json: rootId ? { entries: selected, turns: selected.map(entry => ({ ...entry,
      prompt: entry.id === old ? "Earlier question" : turns.find(turn => turn.request.id === entry.id)!.request.prompt,
      summary: entry.id === old ? "Earlier saved answer." : turns.find(turn => turn.request.id === entry.id)!.summary,
      applied: false, unavailable: false })) } : { entries: [oldEntry, ...entries.filter(entry => !entries.some(later => later.rootId === entry.rootId && later.turn > entry.turn))] } })
  })
  const snapshot = (id: string, target: ResearchRequest["target"], summary: string) => ({ version: 1, id, status: "succeeded", credits: null,
    resultRevision: 1, applicability: "read_only", result: { runId: id, target, responseKind: "answer", title: "Native-capable chat", summary,
      questions: [], decisions: [], removeReferences: [], sources: [], items: [] } })
  await page.route("**/__fixture/revision-read", route => {
    const { id, target } = route.request().postDataJSON()
    return route.fulfill({ json: { run: snapshot(id, target, id === old ? "Earlier saved answer." : turns.find(turn => turn.request.id === id)!.summary) } })
  })
  await page.route("**/api/workspace-ai/research", route => {
    const request = route.request().postDataJSON() as ResearchRequest
    requests.push(request)
    if (request.parentRunId === old) return route.fulfill({ status: 409, json: { reserved: false, failure: { code: "managed_profile_changed" },
      error: "Start a new chat to use the updated AI capabilities. Your previous chat is saved." } })
    if (request.context?.some(reference => reference.id === "document:changed")) return route.fulfill({ status: 409, json: { reserved: false,
      failure: { code: "native_source_unavailable" }, error: "This document has no native text. Choose a Coach House native document." } })
    const parent = turns.find(turn => turn.request.id === request.parentRunId)
    const turn = { request, rootId: parent?.rootId ?? request.id,
      summary: request.context?.length ? "Native document reply." : parent ? "Earlier document context remains access-checked." : "A plain reply without selected sources." }
    turns.push(turn)
    return route.fulfill({ json: { run: snapshot(request.id, request.target, turn.summary) } })
  })
  await page.goto("/?revisions&new-objective&staging-quote")
  const sidebar = page.getByRole("complementary", { name: "App sidebar" })
  const newChat = sidebar.getByRole("button", { name: "New chat", exact: true })
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  const generate = page.getByRole("button", { name: "Generate plan", exact: true })
  const select = async (title: string) => {
    await page.getByRole("button", { name: "Add files and more", exact: true }).click()
    await page.getByRole("option", { name: new RegExp(title) }).click()
  }
  const remove = (title: string) => input.getByRole("button", { name: `Remove ${title} from context`, exact: true }).click()
  await newChat.click()
  await expect(page.getByText(/Native document context: at most 1 Coach House document/)).toBeVisible()
  await expect(page.getByText(/Linked files and Google Drive are not supported/)).toBeVisible()
  await input.fill("Give me a planning tip"); await generate.click()
  await expect(page.getByText("A plain reply without selected sources.", { exact: true })).toBeVisible()
  expect(requests[0]).not.toHaveProperty("context")

  await newChat.click()
  await input.fill("Use a document")
  await select("Mission"); await select("Budget")
  await generate.click()
  const unsupported = page.getByText("Select at most one Coach House native document. Uploaded files, Google Drive and other context are not supported.", { exact: true })
  await expect(unsupported).toBeVisible(); expect(requests).toHaveLength(1)
  await remove("Budget"); await remove("Mission")
  await select("Drive policy"); await generate.click()
  await expect(unsupported).toBeVisible(); expect(requests).toHaveLength(1)
  await remove("Drive policy")
  await select("Uploaded policy"); await generate.click()
  await expect(unsupported).toBeVisible(); expect(requests).toHaveLength(1)
  await remove("Uploaded policy")
  await select("Linked file"); await generate.click()
  await expect(unsupported).toBeVisible(); expect(requests).toHaveLength(1)
  await remove("Linked file")
  await select("Changed document"); await generate.click()
  await expect(page.getByText("This document has no native text. Choose a Coach House native document.", { exact: true })).toBeVisible()
  expect(turns).toHaveLength(1)
  await input.fill("Use the native Mission document"); await select("Mission"); await generate.click()
  await expect(page.getByText("Native document reply.", { exact: true })).toBeVisible()
  expect(requests[2].context).toEqual([{ id: "document:mission", revision: null }])
  await input.fill("Continue without another selection"); await input.press("Enter")
  await expect(page.getByText("Earlier document context remains access-checked.", { exact: true })).toBeVisible()
  expect(requests[3]).toMatchObject({ parentRunId: requests[2].id })
  expect(requests[3]).not.toHaveProperty("context")

  await sidebar.getByRole("button", { name: "Earlier plain chat", exact: true }).click()
  await input.fill("Use native context here"); await select("Mission"); await input.press("Enter")
  await expect(page.getByText("Start a new chat to use the updated AI capabilities. Your previous chat is saved.", { exact: true })).toBeVisible()
  expect(requests[4].parentRunId).toBe(old)
  await expect(sidebar.getByRole("button", { name: "Earlier plain chat", exact: true })).toBeVisible()
  await newChat.click(); await input.fill("Start clean"); await generate.click()
  await expect(page.getByText("A plain reply without selected sources.", { exact: true })).toBeVisible()
  expect(requests).toHaveLength(6)
  expect(requests[5]).not.toHaveProperty("parentRunId")
  expect(requests[5]).not.toHaveProperty("context")
  for (const request of requests) {
    expect(request).not.toHaveProperty("contextDetails")
    expect(request).not.toHaveProperty("nativeContext")
    for (const reference of request.context ?? []) expect(Object.keys(reference).sort()).toEqual(["id", "revision"])
  }
  expect(JSON.stringify(await storedComposerDrafts(page))).not.toMatch(/document:mission|Google Drive|Uploaded file/)
})

test("staging allowance stays truthful through quote, usage and submission while ordinary credits remain unchanged", async ({ page }) => {
  const requests: ResearchRequest[] = []
  let staging = true
  const expiresAt = "2030-01-15T18:00:00Z"
  await page.route("**/__fixture/quote", route => route.fulfill({ json: staging ? {
    billingMode: "staging_allowance", maximumCredits: 0, tariffVersion: "staging-fixture-v1", provider: "OpenAI", model: "gpt-6.1-sol",
    stagingAllowance: { maximumSubmissions: 20, remainingSubmissions: 7, expiresAt, memberBilling: "disabled" },
  } : { maximumCredits: 10, tariffVersion: "ordinary-fixture-v1", availableCredits: 42 } }))
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [] } }))
  await page.route("**/__fixture/composer-context", route => route.fulfill({ json: { items: [
    { id: "document:mission", revision: "1", title: "Private mission", group: "Documents", available: true },
  ], unavailable: [] } }))
  await page.route("**/api/workspace-ai/research", route => {
    const request = route.request().postDataJSON() as ResearchRequest
    requests.push(request)
    const result: ResearchResult = { runId: request.id, target: request.target, responseKind: "answer", title: "Pilot advice",
      summary: "Start with a small pilot.", questions: [], decisions: [], removeReferences: [], sources: [], items: [] }
    return route.fulfill({ json: { run: { version: 1, id: request.id, status: "succeeded", credits: staging ? null : 1,
      resultRevision: 1, applicability: "read_only", result } } })
  })
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  const generate = page.getByRole("button", { name: "Generate plan", exact: true })
  const newChat = page.getByRole("complementary", { name: "App sidebar" }).getByRole("button", { name: "New chat", exact: true })
  await page.goto("/?revisions&new-objective&staging-quote")
  await newChat.click()
  await input.fill("Help me start a pilot")
  await page.getByRole("button", { name: "Add files and more", exact: true }).click()
  await page.getByRole("option", { name: "Private mission", exact: true }).click()
  await expect(page.getByText("Staging trial · 7 of 20 turns available at quote.", { exact: true })).toBeVisible()
  const expiry = await page.evaluate(value => new Date(value).toLocaleString(), expiresAt)
  await expect(page.getByText(`Expires ${expiry}. No member charge.`, { exact: true })).toBeVisible()
  await expect(page.getByText("Up to 0 credits", { exact: true })).toHaveCount(0)
  await generate.click()
  await expect(page.getByText("Staging chat supports messages without attachments. Remove the attached context and try again.", { exact: true })).toBeVisible()
  expect(requests).toHaveLength(0)
  await input.getByRole("button", { name: "Remove Private mission from context" }).click()
  await generate.click()
  await expect(page.getByText("Start with a small pilot.", { exact: true })).toBeVisible()
  expect(requests[0]).toMatchObject({ billingMode: "staging_allowance", maximumCredits: 0, tariffVersion: "staging-fixture-v1" })
  expect(requests[0]).not.toHaveProperty("context")

  await page.goto("/?revisions&new-objective&staging-quote&usage-provider")
  await newChat.click()
  await input.fill("Help me start another pilot")
  const usage = page.getByRole("button", { name: "AI usage: Staging trial · no member charge", exact: true })
  await usage.focus(); await usage.press("Enter")
  const popover = page.getByRole("dialog", { name: "AI usage", exact: true })
  await expect(popover.getByText("Usage source: Staging trial", { exact: true })).toBeVisible()
  await expect(popover.getByText("7 of 20", { exact: true })).toBeVisible()
  await expect(popover.getByText(expiry, { exact: true })).toBeVisible()
  await expect(popover.getByText("No member charge.", { exact: true })).toBeVisible()
  await expect(popover).not.toContainText("Included credits")
  await expect(popover).not.toContainText("Up to 0")
  await page.keyboard.press("Escape"); await expect(usage).toBeFocused()
  await generate.click()
  await expect(page.getByText("Start with a small pilot.", { exact: true })).toBeVisible()
  expect(requests[1]).toMatchObject({ billingMode: "staging_allowance", maximumCredits: 0 })

  staging = false
  await page.goto("/?revisions&new-objective&staging-quote")
  await newChat.click()
  await input.fill("Ordinary credit request")
  await expect(page.getByText("Up to 10 credits", { exact: true })).toBeVisible()
  await generate.click()
  await expect(page.getByText("Start with a small pilot.", { exact: true })).toBeVisible()
  expect(requests).toHaveLength(3)
  expect(requests[2]).toMatchObject({ maximumCredits: 10, tariffVersion: "ordinary-fixture-v1" })
  expect(requests[2]).not.toHaveProperty("billingMode")
})

test("an uncertain plain reply recovers the same run and a late read cannot replace another chat", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"])
  const first = "00000000-0000-4000-8000-000000000701"
  const second = "00000000-0000-4000-8000-000000000702"
  const requests: ResearchRequest[] = []
  let recovered = false, recoveryReads = 0, draftReads = 0
  let release = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  page.on("request", request => { if (request.url().includes("/__fixture/research-draft")) draftReads++ })
  const result = (id: string, target: ResearchRequest["target"], summary: string): ResearchResult => ({
    runId: id, target, responseKind: "answer", answerEvidenceIds: [], title: "Pilot advice", summary,
    questions: [], decisions: [], removeReferences: [], sources: [], items: [],
  })
  const snapshot = (id: string, target: ResearchRequest["target"], summary: string) => ({
    version: 1, id, status: "succeeded", credits: 1, resultRevision: 1, applicability: "read_only", result: result(id, target, summary),
  })
  await page.route("**/__fixture/conversation", async route => {
    const { rootId } = route.request().postDataJSON()
    const roots = [second, first]
    const entry = (id: string, root: string, turn: number) => ({ id, rootId: root, turn, status: "succeeded",
      createdAt: `2026-11-05T12:00:0${turn}Z`, title: root === first ? "First private chat" : "Second private chat", responseKind: "answer" })
    const entries = rootId
      ? [entry(rootId, rootId, 1), ...(rootId === first && recovered ? [entry(requests[0].id, first, 2)] : [])]
      : roots.map(root => entry(root === first && recovered ? requests[0].id : root, root, root === first && recovered ? 2 : 1))
    await route.fulfill({ json: { entries, ...(rootId ? { turns: entries.map(item => ({ ...item,
      prompt: item.turn === 2 ? requests[0].prompt : rootId === first ? "Explain a pilot" : "Explain a budget",
      summary: item.turn === 2 ? "Recovered advice for the first chat." : rootId === first ? "Start with a small pilot." : "Keep a simple budget.",
      applied: false, unavailable: false })) } : {}) } })
  })
  await page.route("**/__fixture/revision-read", async route => {
    const { id, target } = route.request().postDataJSON()
    if (requests.some(request => request.id === id)) {
      recoveryReads++
      await gate
      recovered = true
    }
    await route.fulfill({ json: { run: snapshot(id, target, id === second ? "Keep a simple budget." : id === first ? "Start with a small pilot." : "Recovered advice for the first chat.") } })
  })
  await page.route("**/api/workspace-ai/research", async route => {
    requests.push(route.request().postDataJSON() as ResearchRequest)
    await route.fulfill({ json: { error: "Reply admission is uncertain. Check status.", failure: { code: "reservation_uncertain" }, reserved: true } })
  })
  await page.goto("/?revisions&new-objective")
  const sidebar = page.getByRole("complementary", { name: "App sidebar" })
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  const chat = page.getByRole("region", { name: "Chat conversation" })
  await sidebar.getByRole("button", { name: "First private chat", exact: true }).click()
  await expect(chat.getByText("Start with a small pilot.", { exact: true })).toBeVisible()
  await input.fill("How should I start?"); await input.press("Enter")
  await expect(page.getByRole("button", { name: "Check status", exact: true })).toBeEnabled()
  expect(requests).toHaveLength(1)
  expect(requests[0].parentRunId).toBe(first)
  await page.getByRole("button", { name: "Check status", exact: true }).click()
  await expect.poll(() => recoveryReads).toBe(1)
  await sidebar.getByRole("button", { name: "Second private chat", exact: true }).click()
  await expect(chat.getByText("Keep a simple budget.", { exact: true })).toBeVisible()
  release()
  await expect.poll(() => recovered).toBe(true)
  await expect(chat).not.toContainText("Recovered advice for the first chat.")
  await sidebar.getByRole("button", { name: "First private chat", exact: true }).click()
  await expect(chat.getByText("Recovered advice for the first chat.", { exact: true })).toBeVisible()
  await page.reload()
  await sidebar.getByRole("button", { name: "First private chat", exact: true }).click()
  await expect(chat.getByText("Recovered advice for the first chat.", { exact: true })).toBeVisible()
  await chat.getByRole("listitem").filter({ hasText: "Start with a small pilot." }).getByRole("button", { name: "Copy response" }).press("Enter")
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Start with a small pilot.")
  await chat.getByRole("button", { name: "Copy response" }).last().click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Recovered advice for the first chat.")
  await expect(page.getByRole("button", { name: "Add whole plan to canvas", exact: true })).toHaveCount(0)
  expect(requests).toHaveLength(1)
  expect(draftReads).toBe(0)
})

test("chat navigation stays enabled during background reads and New chat does not reload the list", async ({ page }) => {
  const id = "00000000-0000-4000-8000-000000000309"
  const entry = { id, rootId: id, turn: 1, createdAt: "2026-11-05T12:00:00Z", status: "failed", title: "Existing chat" }
  let reads = 0, release = () => {}
  let gate: Promise<void> | undefined
  await page.route("**/__fixture/conversation", async route => {
    reads++
    await gate
    const { rootId } = route.request().postDataJSON()
    await route.fulfill({ json: { entries: [entry], ...(rootId ? { turns: [{ ...entry, prompt: "Saved request", summary: null, title: null, applied: false, unavailable: false }] } : {}) } })
  })
  await page.route("**/__fixture/revision-read", route => route.fulfill({ json: { run: { version: 1, id, status: "failed", credits: 0, result: null, resultRevision: null, applicability: "unavailable" } } }))
  await page.goto("/?revisions&new-objective")
  const sidebar = page.getByRole("complementary", { name: "App sidebar" })
  const newChat = sidebar.getByRole("button", { name: "New chat", exact: true })
  const existing = sidebar.getByRole("button", { name: "Existing chat", exact: true })
  await expect(existing).toBeEnabled()
  await expect(newChat).toBeEnabled()
  const initial = reads
  gate = new Promise<void>(resolve => { release = resolve })
  await page.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")) })
  await expect.poll(() => reads).toBe(initial + 1)
  await expect(existing).toBeEnabled()
  await expect(newChat).toBeEnabled()
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  // A known list stays available while its current authorization is rechecked.
  await newChat.click()
  expect(reads).toBe(initial + 1)
  await expect(existing).toBeEnabled()
  release(); gate = undefined
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  await input.fill("New unsent draft")
  await existing.click()
  await expect(page.getByRole("region", { name: "Chat conversation" }).getByText("Saved request", { exact: true })).toBeVisible()
  await expect(newChat).toBeEnabled()
  const loaded = reads
  await existing.click()
  await expect(newChat).toBeEnabled()
  await expect.poll(() => reads).toBe(loaded + 1)
  await newChat.click()
  await expect(input).toHaveText("")
  expect(reads).toBe(loaded + 1)
})


for (const { mobile, status } of [{ mobile: false, status: "failed" }, { mobile: true, status: "failed" }, { mobile: false, status: "succeeded" }] as const) test(`switching private chats preserves unsent drafts and drops revoked context (${status}, ${mobile ? "mobile dark" : "desktop light"})`, async ({ page }) => {
  if (mobile) { await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ colorScheme: "dark" }) }
  const entries = ["Garden chat", "Campaign chat"].map((title, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 401).padStart(12, "0")}`,
    rootId: `00000000-0000-4000-8000-${String(index + 401).padStart(12, "0")}`,
    turn: 1, createdAt: `2026-11-05T12:0${index}:00Z`, status, title,
  }))
  let providerCalls = 0
  const privateContext = { id: "document:mission", revision: "1", title: "Private mission", group: "Documents", available: true }
  await page.route("**/__fixture/composer-context", route => route.fulfill({ json: { items: [privateContext], unavailable: [] } }))
  await page.route("**/api/workspace-ai/research", route => { providerCalls++; return route.abort() })
  await page.route("**/__fixture/conversation", route => {
    const { rootId } = route.request().postDataJSON()
    const current = rootId ? entries.filter(entry => entry.rootId === rootId) : entries
    return route.fulfill({ json: { entries: current, ...(rootId ? { turns: current.map(entry => ({ ...entry, prompt: `${entry.title} request`, summary: null, applied: false, unavailable: false })) } : {}) } })
  })
  await page.route("**/__fixture/revision-read", route => {
    const { id, target } = route.request().postDataJSON()
    const result = status === "succeeded" ? { runId: id, target, title: "Saved plan", summary: "A saved planning reply.",
      questions: [], decisions: [], removeReferences: [], sources: [], items: [{ key: "first", title: "Existing note", kind: "note", description: "Saved work", referenceId: null, evidenceIds: [], dependsOn: [] }] } : null
    return route.fulfill({ json: { run: { version: 1, id, status, credits: 0, result, resultRevision: result ? 1 : null, applicability: result ? "review_required" : "unavailable" } } })
  })
  await page.goto("/?revisions&new-objective")
  const sidebar = page.getByRole("complementary", { name: "App sidebar" })
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  const select = async (title: string) => {
    const button = sidebar.getByRole("button", { name: title, exact: true })
    await button.focus(); await button.press("Enter")
    await expect(page.getByRole("region", { name: "Chat conversation" }).getByText(`${title} request`, { exact: true })).toBeVisible()
    await expect(input).toBeEnabled()
  }
  await select("Garden chat")
  await input.fill("Keep the garden draft")
  await select("Campaign chat")
  await expect(input).toHaveText("")
  await input.fill("Keep the campaign draft")
  await select("Garden chat")
  await expect(input).toHaveText("Keep the garden draft")
  await expect(page.getByRole("region", { name: "Chat conversation" })).not.toContainText("Keep the garden draft")
  await select("Campaign chat")
  await expect(input).toHaveText("Keep the campaign draft")
  await sidebar.getByRole("button", { name: "New chat", exact: true }).click()
  await expect(input).toHaveText("")
  await select("Garden chat")
  await expect(input).toHaveText("Keep the garden draft")
  await page.getByRole("button", { name: "Add files and more", exact: true }).click()
  await page.getByRole("option", { name: "Private mission", exact: true }).click()
  await expect(input.getByRole("button", { name: "Remove Private mission from context" })).toBeVisible()
  await select("Campaign chat")
  await select("Garden chat")
  await expect(input.getByRole("button", { name: "Remove Private mission from context" })).toBeVisible()
  await select("Campaign chat")
  await page.evaluate(orgId => window.dispatchEvent(new CustomEvent("coach-house:workspace-access-changed", { detail: { orgId } })), scope.organizationId)
  await select("Garden chat")
  await expect(input).toHaveText("Keep the garden draft")
  await expect(input.getByRole("button")).toHaveCount(0)
  await expect(input).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(providerCalls).toBe(0)
})

async function composerRecoveryFixture(page: Page, status: "failed" | "succeeded" = "failed") {
  const rootId = "00000000-0000-4000-8000-000000000501"
  const state = { gate: null as Promise<void> | null, denied: false, failSend: false, deleted: false, calls: 0, reads: 0 }
  const runs = [{ id: rootId, prompt: "Earlier request", status, target: null as unknown }]
  const result = (id: string, target: unknown) => ({ runId: id, target, title: "Saved plan", summary: "Saved planning reply.", questions: [], decisions: [], removeReferences: [], sources: [],
    items: [{ key: "note", title: "Existing note", kind: "note", description: "Saved work", referenceId: null, evidenceIds: [], dependsOn: [] }] })
  await page.route("**/__fixture/conversation", async route => {
    state.reads++
    const { rootId: selected } = route.request().postDataJSON()
    if (selected) await state.gate
    const entries = (state.deleted ? [] : selected ? runs : runs.slice(-1)).map(run => ({ id: run.id, rootId, turn: runs.indexOf(run) + 1,
      createdAt: `2026-11-05T12:00:0${runs.indexOf(run)}Z`, status: run.status, title: state.denied ? null : "Private chat", metadataRevision: 0 }))
    await route.fulfill({ json: { entries, ...(selected ? { turns: entries.map(entry => ({ ...entry, prompt: state.denied ? "" : runs.find(run => run.id === entry.id)!.prompt,
      summary: null, applied: false, unavailable: state.denied })) } : {}) } })
  })
  await page.route("**/__fixture/revision-read", route => {
    if (state.denied) return route.fulfill({ json: { error: "Unavailable" } })
    const { id, target } = route.request().postDataJSON(), run = runs.find(run => run.id === id)!
    return route.fulfill({ json: { run: { version: 1, id, status: run.status, credits: 0, result: run.status === "succeeded" ? result(id, target) : null,
      resultRevision: run.status === "succeeded" ? 1 : null, applicability: run.status === "succeeded" ? "review_required" : "unavailable" } } })
  })
  await page.route("**/api/workspace-ai/research", route => {
    state.calls++
    if (state.failSend) return route.fulfill({ json: { error: "Fixture transient send failure", reserved: false } })
    const request = route.request().postDataJSON()
    runs.push({ id: request.id, target: request.target, prompt: request.prompt, status: "succeeded" })
    return route.fulfill({ json: { run: { version: 1, id: request.id, status: "succeeded", credits: 0, result: result(request.id, request.target), resultRevision: 1, applicability: "review_required" } } })
  })
  await page.route("**/__fixture/conversation-update", route => {
    if (route.request().postDataJSON().change.action === "delete") state.deleted = true
    return route.fulfill({ json: { ok: true } })
  })
  await page.goto("/?revisions&new-objective")
  const input = page.getByRole("textbox", { name: "Plan an objective or search Particles" })
  const open = async () => {
    await page.getByRole("complementary", { name: "App sidebar" }).getByRole("button", { name: "Private chat", exact: true }).click()
    await expect(page.getByRole("region", { name: "Chat conversation" }).getByText("Earlier request", { exact: true })).toBeVisible()
  }
  await open()
  return { state, input, open }
}
const storedComposerDrafts = (page: Page) => page.evaluate(() => Object.entries(sessionStorage).filter(([key]) => key.startsWith("workspace-ai:composer-draft:")))

test("reload restores only authorized user prose and a late read cannot replace newer input", async ({ page }) => {
  const { state, input } = await composerRecoveryFixture(page)
  await page.route("**/__fixture/composer-context", route => route.fulfill({ json: { items: [{ id: "document:mission", revision: "1", title: "Private mission", group: "Documents", available: true }], unavailable: [] } }))
  await input.fill("Keep my own draft")
  await page.getByRole("button", { name: "Add files and more", exact: true }).click()
  await page.getByRole("option", { name: "Private mission", exact: true }).click()
  await expect.poll(async () => JSON.stringify(await storedComposerDrafts(page))).toContain("Keep my own draft")
  expect(JSON.stringify(await storedComposerDrafts(page))).not.toMatch(/Private mission|document:mission|Private chat/)
  let release = () => {}
  state.gate = new Promise<void>(resolve => { release = resolve })
  const before = state.reads
  await page.reload()
  await expect.poll(() => state.reads).toBeGreaterThan(before + 1)
  await expect(input).toHaveText("")
  state.gate = null; release()
  await expect(input).toHaveText("Keep my own draft")
  await expect(input.getByRole("button")).toHaveCount(0)
  await page.getByRole("button", { name: "Open", exact: true }).click()
  await expect(page.getByRole("region", { name: "Chat conversation" })).not.toContainText("Keep my own draft")
  state.gate = new Promise<void>(resolve => { release = resolve })
  const loaded = state.reads
  await page.reload()
  await expect.poll(() => state.reads).toBeGreaterThan(loaded + 1)
  await input.fill("Newer text while history loads")
  state.gate = null; release()
  await expect(page.getByRole("button", { name: "Private chat", exact: true })).toBeEnabled()
  await expect(input).toHaveText("Newer text while history loads")
  expect(state.calls).toBe(0)
})

test("unavailable history and actor switches remove stored drafts without exposing them", async ({ page }) => {
  const { state, input, open } = await composerRecoveryFixture(page)
  await input.fill("Private actor draft")
  await expect.poll(async () => (await storedComposerDrafts(page)).length).toBe(1)
  state.denied = true
  await page.reload()
  await expect.poll(async () => (await storedComposerDrafts(page)).length).toBe(0)
  await expect(input).not.toContainText("Private actor draft")
  state.denied = false
  await page.reload(); await open()
  await input.fill("Draft before actor switch")
  await page.evaluate(async () => {
    const path = "/fixture-data.ts"
    const fixture = await import(path)
    fixture.scope.userId = "00000000-0000-4000-8000-000000000099"
  })
  await page.getByRole("button", { name: "Use member role", exact: true }).click()
  await expect.poll(async () => (await storedComposerDrafts(page)).length).toBe(0)
  await expect(input).not.toContainText("Draft before actor switch")
  expect(state.calls).toBe(0)
})

test("transient send failure retains recovery; confirmed send and deletion clear it", async ({ page }) => {
  const { state, input, open } = await composerRecoveryFixture(page, "succeeded")
  await input.fill("Keep until accepted")
  state.failSend = true
  await input.press("Enter")
  await expect.poll(() => state.calls).toBe(1)
  await expect.poll(async () => JSON.stringify(await storedComposerDrafts(page))).toContain("Keep until accepted")
  await page.reload(); await open()
  await expect(input).toHaveText("Keep until accepted")
  state.failSend = false
  await input.press("Enter")
  await expect.poll(() => state.calls).toBe(2)
  await expect.poll(async () => (await storedComposerDrafts(page)).length).toBe(0)
  await expect(input).toHaveText("")
  await input.fill("Delete this draft with its chat")
  await expect.poll(async () => (await storedComposerDrafts(page)).length).toBe(1)
  await page.getByRole("button", { name: "Options for Private chat", exact: true }).click()
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click()
  await expect.poll(async () => (await storedComposerDrafts(page)).length).toBe(0)
})

test("ordinary navigation preserves recovery; unmounted and mounted logout clear it; storage failure is safe", async ({ page }) => {
  const { input } = await composerRecoveryFixture(page)
  await input.fill("Keep across navigation")
  await page.evaluate(() => history.replaceState({}, "", "/?revisions"))
  await page.getByRole("button", { name: "Use member role", exact: true }).click()
  await expect(input).toHaveCount(0)
  await expect.poll(async () => (await storedComposerDrafts(page)).length).toBe(1)
  await page.evaluate(() => history.replaceState({}, "", "/?revisions&new-objective"))
  await page.getByRole("button", { name: "Use owner role", exact: true }).click()
  await expect(input).toHaveText("Keep across navigation")
  const cleanupPath = `/@fs/${process.cwd()}/src/features/workspace-ai/lib/conversation-composer-draft.ts`
  await page.evaluate(() => history.replaceState({}, "", "/?revisions"))
  await page.getByRole("button", { name: "Use member role", exact: true }).click()
  await expect(input).toHaveCount(0)
  await page.evaluate(async path => { const drafts = await import(path); drafts.clearConversationComposerSession() }, cleanupPath)
  await expect.poll(async () => (await storedComposerDrafts(page)).length).toBe(0)
  await page.evaluate(() => history.replaceState({}, "", "/?revisions&new-objective"))
  await page.getByRole("button", { name: "Use owner role", exact: true }).click()
  await expect(input).toHaveText("")
  await page.getByRole("button", { name: "Private chat", exact: true }).click()
  await input.fill("Clear the mounted input too")
  await page.evaluate(async path => { const drafts = await import(path); drafts.clearConversationComposerSession() }, cleanupPath)
  await expect.poll(async () => (await storedComposerDrafts(page)).length).toBe(0)
  await expect(input).toHaveCount(0)
  await expect(page.getByText("Clear the mounted input too", { exact: true })).toHaveCount(0)
  await page.reload()
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) { if (key.startsWith("workspace-ai:composer-draft:")) throw new Error("Fixture storage unavailable"); return setItem.call(this, key, value) }
  })
  await page.getByRole("button", { name: "Private chat", exact: true }).click()
  await input.fill("Keep in memory when storage fails")
  await expect(input).toHaveText("Keep in memory when storage fails")
  expect(await storedComposerDrafts(page)).toEqual([])
})

test("Shift-click selects canvas cards without extending page text selection", async ({ page }) => {
  await page.goto("/?canvas-selection")
  const first = page.locator('.react-flow__node[data-id="alpha"]')
  const second = page.locator('.react-flow__node[data-id="beta"]')
  await first.click()
  await page.getByTestId("outside-text").evaluate(el => {
    const range = document.createRange(); range.setStart(el.firstChild!, 0); range.collapse(true)
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range)
  })
  await page.keyboard.down("Shift")
  await second.click()
  await page.keyboard.up("Shift")
  await expect(first).toHaveClass(/selected/)
  await expect(second).toHaveClass(/selected/)
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("")
  const before = (await second.boundingBox())!
  await second.hover(); await page.mouse.down(); await page.mouse.move(before.x + before.width / 2 + 80, before.y + before.height / 2 + 60, { steps: 5 }); await page.mouse.up()
  await expect.poll(async () => (await second.boundingBox())!.x).toBeGreaterThan(before.x + 20)
  const input = page.getByRole("textbox", { name: "Canvas text field" })
  await input.focus()
  await input.evaluate((el: HTMLInputElement) => el.setSelectionRange(0, 0))
  await input.click({ modifiers: ["Shift"], position: { x: 60, y: 10 } })
  expect(await input.evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!)).toBeGreaterThan(0)
})


test("planning columns sit below the input, expand independently and preserve its position", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/?chat-planning")
  const input = page.getByRole("textbox", { name: "Search Particles or enter a command" })
  const planning = page.locator("[data-workspace-chat-planning]")
  await expect(planning).toBeVisible()
  const form = input.locator("xpath=ancestor::form")
  const returnToChat = async () => {
    await page.getByRole("button", {name: "Return to chat", exact: true}).click()
    await expect.poll(async () => {
      const surface = (await page.locator(".workspace-layout-surface").boundingBox())!
      const panel = (await planning.boundingBox())!
      return surface.y + surface.height - panel.y - panel.height
    }).toBeGreaterThan(60)
    await expect.poll(async () => {
      const surface = (await page.locator(".workspace-layout-surface").boundingBox())!
      const panel = (await planning.boundingBox())!
      return surface.y + surface.height - panel.y - panel.height
    }).toBeLessThan(90)
  }
  await page.mouse.move(30, 120)
  await page.mouse.down()
  await page.mouse.move(180, 120, {steps: 8})
  await page.mouse.up()
  await returnToChat()
  const bar = (await form.boundingBox())!, columns = (await planning.boundingBox())!
  expect(bar.y + bar.height).toBeGreaterThan(950 - 180)
  expect(columns.y).toBeGreaterThanOrEqual(bar.y + bar.height)
  expect(columns.x).toBeCloseTo(bar.x, 0); expect(columns.width).toBeCloseTo(bar.width, 0)
  await page.getByRole("button", { name: "Objectives", exact: true }).click()
  await page.getByRole("textbox", { name: "Objective draft" }).fill("Keep objective draft")
  await page.getByRole("button", { name: "Opportunities", exact: true }).click()
  await expect(page.getByRole("button", { name: "Objectives", exact: true })).toHaveAttribute("aria-expanded", "true")
  await expect(page.getByRole("button", { name: "Opportunities", exact: true })).toHaveAttribute("aria-expanded", "true")
  const a = (await page.getByRole("button", { name: "Objectives", exact: true }).boundingBox())!
  const b = (await page.getByRole("button", { name: "Opportunities", exact: true }).boundingBox())!
  expect(a.y).toBeCloseTo(b.y, 0); expect(b.x).toBeGreaterThan(a.x + a.width)
  expect((await form.boundingBox())!.y).toBeCloseTo(bar.y, 0)
  await page.getByRole("button", { name: "Objectives", exact: true }).click()
  await page.getByRole("button", { name: "Objectives", exact: true }).click()
  await expect(page.getByRole("textbox", { name: "Objective draft" })).toHaveValue("Keep objective draft")
  await returnToChat()
  await page.getByRole("button", {name: "Objectives", exact: true}).click()
  await page.getByRole("button", {name: "Opportunities", exact: true}).click()
  await expect.poll(async () => (await planning.boundingBox())!.height).toBeLessThan(60)
  await returnToChat()
  expect((await form.boundingBox())!.y + (await form.boundingBox())!.height).toBeGreaterThan(950 - 180)
  await page.setViewportSize({width:390,height:844})
  await page.reload()
  await expect(planning).toBeVisible()
  await expect.poll(async () => (await planning.boundingBox())!.width).toBeLessThan(390)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const tabs = page.getByRole("tablist", {name: "Planning", exact: true})
  await expect(tabs).toBeVisible()
  await expect(page.getByRole("textbox", {name: "Objective draft"})).toBeVisible()
  await page.getByRole("textbox", {name: "Objective draft"}).fill("Retain mobile draft")
  await page.getByRole("tab", {name: "Opportunities", exact: true}).click()
  await expect(page.getByRole("textbox", {name: "Objective draft"})).not.toBeVisible()
  await expect(page.getByRole("textbox", {name: "Opportunity draft"})).toBeVisible()
  await page.getByRole("tab", {name: "Opportunities", exact: true}).press("ArrowLeft")
  await expect(page.getByRole("tab", {name: "Objectives", exact: true})).toHaveAttribute("aria-selected", "true")
  await expect(page.getByRole("textbox", {name: "Objective draft"})).toHaveValue("Retain mobile draft")

})
