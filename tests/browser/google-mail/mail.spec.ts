import { expect, test, type Page } from "@playwright/test"
import type { MailDraft, MailRecord, MailSummary } from "../../../src/features/google-mail/types"

const url = "http://localhost:3193/fixture.html"
const orgId = "11111111-1111-4111-8111-111111111111"
const identity = { actorId: orgId, orgId, subject: "synthetic-subject", email: "sender@example.org", connectionRevision: "22222222-2222-4222-8222-222222222222" }
const attachment = { name: "proof.bin", mimeType: "application/octet-stream", data: Buffer.from([0, 10, 255, 20]).toString("base64") }
const sourceDraft: MailDraft = { to: ["recipient@example.org"], cc: ["copy@example.org"], bcc: [], subject: "Original subject", text: "Original reply body", html: "<p>Retained HTML alternative</p>", attachments: [attachment], threadId: "aa11", inReplyTo: "<original@example.org>", references: ["<original@example.org>"] }

/** This backend is controlled test state, not database or real-provider acceptance. */
async function fixture(page: Page) {
  const state = { records: new Map<string, MailRecord>(), sends: 0, approvals: 0, creates: [] as string[], denied: false, loseSend: false, loseCreate: false, staleEdit: false, mailConnected: true, driveConnected: false, summaryCalls: 0, mailEmail: identity.email, workspaceOrgId: orgId, external: [] as string[], errors: [] as string[] }
  page.on("pageerror", error => state.errors.push(error.message))
  page.on("dialog", dialog => dialog.accept())
  await page.route("**/*", route => {
    const target = new URL(route.request().url())
    if (target.origin !== "http://localhost:3193") { state.external.push(target.origin); return route.abort("blockedbyclient") }
    return route.continue()
  })
  await page.route("**/api/integrations/**", async route => {
    const request = route.request(), target = new URL(request.url())
    if (target.pathname.includes("google-drive/connection")) return route.fulfill({ json: { connection: { connected: state.driveConnected, googleEmail: state.driveConnected ? "drive@example.org" : null, status: state.driveConnected ? "connected" : "not_connected" } } })
    if (target.pathname.includes("google-calendar/connection")) return route.fulfill({ json: { activeOrgId: orgId, configured: true, connected: false, enabled: false, status: "not_connected", email: null, selectedCalendars: [], exportOrgId: null, canExport: false, timeZone: "UTC", lastSyncedAt: null, error: null, syncing: false } })
    if (!target.pathname.includes("google-mail/")) return route.fulfill({ status: 404, json: { code: "unavailable" } })
    const op = target.pathname.split("/").at(-1)!
    const body = request.method() === "POST" ? request.postDataJSON() : {}
    if (state.denied) return route.fulfill({ status: 403, json: { code: "forbidden" } })
    if (op === "summary") {
      state.summaryCalls++
      const summary: MailSummary = { configured: true, connected: state.mailConnected, orgId: state.workspaceOrgId, email: state.mailConnected ? state.mailEmail : null, records: [...state.records.values()].filter(record => record.identity.email === state.mailEmail && record.identity.orgId === state.workspaceOrgId).map(record => ({ id: record.id, revision: record.revision, state: record.state, subject: record.draft.subject, updatedAt: record.updatedAt })), nextCursor: null }
      return route.fulfill({ json: summary })
    }
    expect(body.organizationId ?? target.searchParams.get("organizationId")).toBe(state.workspaceOrgId)
    if (op === "search") return route.fulfill({ json: { messages: [{ id: "bb22", threadId: "aa11" }], nextPageToken: "private-page" } })
    if (op === "read") return route.fulfill({ json: { message: { id: "bb22", threadId: "aa11", labelIds: ["INBOX"], raw: Buffer.from("Subject: Original subject\r\n\r\nFull original body").toString("base64url") }, display: { subject: "Original subject", text: "Full original body", from: ["recipient@example.org"], to: [identity.email], cc: ["copy@example.org"], attachments: [attachment], threadId: "aa11", messageId: "<original@example.org>" }, replyDraft: sourceDraft } })
    if (op === "create") {
      state.creates.push(body.id)
      if (!state.records.has(body.id)) state.records.set(body.id, { id: body.id, revision: 1, identity, draft: structuredClone(body.draft), state: "draft", digest: null, raw: null, messageId: `<${body.id}@coachhouse.invalid>`, providerMessageId: null, providerThreadId: null, updatedAt: "2026-11-13T12:00:00Z" })
      if (state.loseCreate) { state.loseCreate = false; return route.abort("failed") }
      return route.fulfill({ json: { record: state.records.get(body.id) } })
    }
    const record = state.records.get(body.id ?? target.searchParams.get("id"))
    if (!record) return route.fulfill({ status: 404, json: { code: "draft_unavailable" } })
    if (op === "get") return route.fulfill({ json: { record } })
    if (op === "edit") {
      if (state.staleEdit) { state.staleEdit = false; record.revision++; record.draft.text = "Other editor's saved body"; return route.fulfill({ status: 409, json: { code: "draft_conflict" } }) }
      expect(body.revision).toBe(record.revision)
      record.draft = structuredClone(body.draft); record.revision++; record.state = "draft"; record.digest = null
    } else if (op === "approve") {
      state.approvals++; expect(body.revision).toBe(record.revision)
      record.state = "approved"; record.digest = "a".repeat(64)
    } else if (op === "send") {
      expect(body.digest).toBe(record.digest); expect(body.revision).toBe(record.revision)
      if (record.state === "approved") { state.sends++; record.state = state.loseSend ? "unknown" : "accepted"; record.providerMessageId = "cc33"; record.providerThreadId = record.draft.threadId ?? "dd44" }
      if (state.loseSend) { state.loseSend = false; return route.abort("failed") }
    } else if (op === "recover") record.state = "sent"
    else return route.fulfill({ status: 400, json: { code: "invalid_request" } })
    return route.fulfill({ json: { record } })
  })
  return state
}
async function open(page: Page) {
  await page.goto(url)
  await expect(page.getByRole("region", { name: "Gmail", exact: true }).getByText("Connected", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Open Gmail", exact: true }).click()
  await expect(page.getByRole("button", { name: "New email", exact: true })).toBeVisible()
}
async function create(page: Page) {
  await page.getByRole("button", { name: "New email", exact: true }).click()
  await page.getByLabel("To", { exact: true }).fill("recipient@example.org")
  await page.getByLabel("Subject", { exact: true }).fill("Saved subject")
  await page.getByLabel("Message", { exact: true }).fill("Saved body")
  await page.getByRole("button", { name: "Save draft", exact: true }).filter({ visible: true }).click()
  await expect(page.getByRole("button", { name: "Approve reviewed email", exact: true })).toBeVisible()
}

test("actual Tools supports read, attachment preservation, edit reapproval and reopenable receipt on mobile", async ({ page }) => {
  const state = await fixture(page)
  await page.setViewportSize({ width: 375, height: 900 }); await page.emulateMedia({ reducedMotion: "reduce" })
  await open(page)
  await page.getByLabel("Search Gmail", { exact: true }).fill("subject:Original")
  await page.getByRole("button", { name: "Search", exact: true }).click()
  await page.getByRole("button", { name: "Open email bb22", exact: true }).click()
  await expect(page.getByText("Full original body", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Draft reply", exact: true }).click()
  await expect(page.getByLabel("To", { exact: true })).toHaveValue("recipient@example.org")
  await expect(page.getByLabel("Cc", { exact: true })).toHaveValue("copy@example.org")
  await expect(page.getByLabel("HTML alternative", { exact: true })).toHaveValue(sourceDraft.html!)
  await page.getByRole("button", { name: "Save draft", exact: true }).filter({ visible: true }).click()
  await page.getByRole("button", { name: "Approve reviewed email", exact: true }).click()
  await expect(page.getByRole("button", { name: "Send reviewed email", exact: true })).toBeVisible()
  await page.getByLabel("Bcc", { exact: true }).fill("private@example.org")
  await page.getByLabel("Message", { exact: true }).fill("Reviewed revised body")
  await expect(page.getByRole("button", { name: "Send reviewed email", exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "Save draft", exact: true }).filter({ visible: true }).click()
  await page.getByRole("button", { name: "Approve reviewed email", exact: true }).click()
  await page.getByRole("button", { name: "Send reviewed email", exact: true }).click()
  await expect(page.getByText(/Provider accepted\. Recipient delivery is not confirmed/)).toBeVisible()
  expect(state.sends).toBe(1); expect(state.approvals).toBe(2)
  const saved = [...state.records.values()][0]
  expect(saved.draft).toEqual({ ...sourceDraft, bcc: ["private@example.org"], text: "Reviewed revised body" })
  await page.reload()
  await expect(page.getByRole("button", { name: /Original subject.*Provider accepted/ })).toBeVisible()
  await page.getByRole("button", { name: /Original subject.*Provider accepted/ }).click()
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Reviewed revised body")
  await expect(page.getByLabel("Message", { exact: true })).toBeDisabled()
  await page.getByRole("button", { name: "Check provider receipt", exact: true }).click()
  await expect(page.getByText(/Confirmed in Sent\. Recipient delivery is not confirmed/)).toBeVisible()
  expect(state.sends).toBe(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await expect(page.getByRole("region", { name: "Email draft" }).getByRole("button", { name: "Download", exact: true })).toBeEnabled()
  await page.screenshot({ path: test.info().outputPath("gmail-mobile.png"), fullPage: true })
  expect(state.external).toEqual([]); expect(state.errors).toEqual([])
})

test("lost send reply disables retry and reload recovers without a second send", async ({ page }) => {
  const state = await fixture(page); state.loseSend = true
  await open(page); await create(page)
  await page.getByRole("button", { name: "Approve reviewed email", exact: true }).click()
  await page.getByRole("button", { name: "Send reviewed email", exact: true }).click()
  await expect(page.getByText(/The send outcome is uncertain/)).toBeVisible()
  await expect(page.getByRole("button", { name: "Send reviewed email", exact: true })).toHaveCount(0)
  await expect(page.getByLabel("Message", { exact: true })).toBeDisabled()
  await page.reload()
  await page.getByRole("button", { name: /Saved subject.*Send outcome unknown/ }).click()
  await page.getByRole("button", { name: "Check provider receipt", exact: true }).click()
  await expect(page.getByText(/Confirmed in Sent\. Recipient delivery is not confirmed/)).toBeVisible()
  expect(state.sends).toBe(1); expect(state.external).toEqual([]); expect(state.errors).toEqual([])
})

test("send authority denial hides private mail and restores only locked receipt recovery", async ({ page }) => {
  const state = await fixture(page)
  await open(page); await create(page)
  await page.getByRole("button", { name: "Approve reviewed email", exact: true }).click()
  await page.getByLabel("Search Gmail", { exact: true }).fill("private send context")
  await page.getByRole("button", { name: "Search", exact: true }).click()
  await page.getByRole("button", { name: "Open email bb22", exact: true }).click()
  await expect(page.getByText("Full original body", { exact: true })).toBeVisible()
  // Controlled receipt-write denial after the durable dispatch claim.
  await page.route("**/api/integrations/google-mail/send**", route => {
    const body = route.request().postDataJSON(), record = state.records.get(body.id)!
    expect(body.digest).toBe(record.digest); expect(body.revision).toBe(record.revision)
    record.state = "dispatching"; state.sends++; state.denied = true
    return route.fulfill({ status: 403, json: { code: "forbidden" } })
  })
  await page.getByRole("button", { name: "Send reviewed email", exact: true }).click()
  await expect(page.getByRole("alert")).toContainText("Your access changed")
  await expect(page.getByRole("region", { name: "Retrieved email", exact: true })).toHaveCount(0)
  await expect(page.getByRole("region", { name: "Saved drafts and receipts", exact: true })).toHaveCount(0)
  await expect(page.getByLabel("Message", { exact: true })).toHaveCount(0)
  await expect(page.getByText(identity.email, { exact: true })).toHaveCount(0)
  expect([...state.records.values()][0].state).toBe("dispatching")
  state.denied = false
  await page.getByRole("button", { name: "Refresh connection", exact: true }).click()
  await expect(page.getByLabel("Search Gmail", { exact: true })).toHaveValue("")
  await expect(page.getByRole("region", { name: "Retrieved email", exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: /Saved subject.*Send pending/ }).click()
  await expect(page.getByLabel("Message", { exact: true })).toBeDisabled()
  await expect(page.getByRole("button", { name: "Send reviewed email", exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "Check provider receipt", exact: true }).click()
  await expect(page.getByText(/Confirmed in Sent\. Recipient delivery is not confirmed/)).toBeVisible()
  expect(state.sends).toBe(1); expect(state.external).toEqual([]); expect(state.errors).toEqual([])
})

test("lost draft reply reuses identity; stale edit retains text and revocation clears retrieved data", async ({ page }) => {
  const state = await fixture(page); state.loseCreate = true
  await open(page)
  await page.getByRole("button", { name: "New email", exact: true }).click()
  await page.getByLabel("To", { exact: true }).fill("recipient@example.org")
  await page.getByLabel("Subject", { exact: true }).fill("Retry draft")
  await page.getByLabel("Message", { exact: true }).fill("Keep these edits")
  await page.getByLabel("Add attachments", { exact: true }).setInputFiles({ name: "upload.txt", mimeType: "text/plain", buffer: Buffer.from("Uploaded bytes") })
  await expect(page.getByText("upload.txt", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Save draft", exact: true }).filter({ visible: true }).click()
  await expect(page.getByRole("alert")).toContainText("Your draft is preserved")
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Keep these edits")
  await page.getByRole("button", { name: "Save draft", exact: true }).filter({ visible: true }).click()
  await expect(page.getByRole("button", { name: "Approve reviewed email", exact: true })).toBeVisible()
  expect(state.creates).toHaveLength(2); expect(new Set(state.creates).size).toBe(1); expect(state.records.size).toBe(1)
  state.staleEdit = true
  await page.getByLabel("Message", { exact: true }).fill("My unsaved update")
  await page.getByRole("button", { name: "Save draft", exact: true }).filter({ visible: true }).click()
  await expect(page.getByRole("alert")).toContainText("Your edits are still here")
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("My unsaved update")
  await page.getByRole("button", { name: /Retry draft.*Draft/ }).click()
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Other editor's saved body")
  await page.getByLabel("Message", { exact: true }).fill("Preserve during permission recovery")
  state.denied = true
  await page.getByRole("button", { name: "Search", exact: true }).click()
  await expect(page.getByRole("alert")).toContainText("Your access changed")
  await expect(page.getByLabel("Message", { exact: true })).toHaveCount(0)
  state.denied = false; state.mailConnected = false
  await page.getByRole("button", { name: "Refresh connection", exact: true }).click()
  await expect(page.getByRole("button", { name: "Connect Gmail", exact: true })).toBeVisible()
  // Re-open the connector after restoring only its synthetic permission.
  state.mailConnected = true
  await page.getByRole("button", { name: "Refresh Gmail", exact: true }).click()
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Preserve during permission recovery")
  expect(state.sends).toBe(0); expect(state.external).toEqual([]); expect(state.errors).toEqual([])
})

test("Gmail installation state is independent of Drive and remains usable after Tools reparenting", async ({ page }) => {
  const state = await fixture(page); state.driveConnected = true; state.mailConnected = false
  await page.goto(url)
  const installed = page.getByRole("region", { name: "Installed", exact: true })
  await expect(installed.getByText("Google Drive", { exact: true })).toBeVisible()
  await expect(installed.getByRole("heading", { name: "Gmail", exact: true })).toHaveCount(0)
  state.mailConnected = true
  await page.reload()
  await expect(installed.getByRole("heading", { name: "Gmail", exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Open Gmail", exact: true }).click()
  await create(page)
  expect([...state.records.values()][0].draft.text).toBe("Saved body")
  expect(state.summaryCalls).toBeLessThan(10)
  expect(state.external).toEqual([]); expect(state.errors).toEqual([])
})

for (const changed of ["mailbox", "workspace"] as const) {
  test(`refresh clears retrieved mail and search state after ${changed} changes without a draft`, async ({ page }) => {
    const state = await fixture(page)
    await open(page)
    await page.getByLabel("Search Gmail", { exact: true }).fill("private original query")
    await page.getByRole("button", { name: "Search", exact: true }).click()
    await page.getByRole("button", { name: "Open email bb22", exact: true }).click()
    await expect(page.getByText("Full original body", { exact: true })).toBeVisible()
    await expect(page.getByRole("button", { name: "Next email results", exact: true })).toBeVisible()
    if (changed === "mailbox") state.mailEmail = "other@example.org"
    else state.workspaceOrgId = "33333333-3333-4333-8333-333333333333"
    await page.getByRole("button", { name: "Refresh Gmail", exact: true }).click()
    await expect(page.getByLabel("Search Gmail", { exact: true })).toHaveValue("")
    await expect(page.getByRole("region", { name: "Retrieved email", exact: true })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Open email bb22", exact: true })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Next email results", exact: true })).toHaveCount(0)
    expect(state.sends).toBe(0); expect(state.external).toEqual([]); expect(state.errors).toEqual([])
  })
}

test("refresh revocation clears retrieved content and review while preserving same-account edits", async ({ page }) => {
  const state = await fixture(page)
  await open(page); await create(page)
  await page.getByRole("button", { name: "Approve reviewed email", exact: true }).click()
  await page.getByLabel("Search Gmail", { exact: true }).fill("private query")
  await page.getByRole("button", { name: "Search", exact: true }).click()
  await page.getByRole("button", { name: "Open email bb22", exact: true }).click()
  await expect(page.getByText("Full original body", { exact: true })).toBeVisible()
  state.mailConnected = false
  await page.getByRole("button", { name: "Refresh Gmail", exact: true }).click()
  await expect(page.getByRole("button", { name: "Connect Gmail", exact: true })).toBeVisible()
  await expect(page.getByText(identity.email, { exact: true })).toHaveCount(0)
  await expect(page.getByLabel("Message", { exact: true })).toHaveCount(0)
  state.mailConnected = true
  await page.getByRole("button", { name: "Refresh Gmail", exact: true }).click()
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Saved body")
  await expect(page.getByLabel("Search Gmail", { exact: true })).toHaveValue("")
  await expect(page.getByRole("region", { name: "Retrieved email", exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Next email results", exact: true })).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Send reviewed email", exact: true })).toHaveCount(0)
  await page.getByLabel("Message", { exact: true }).fill("Preserved after reconnect")
  await page.getByRole("button", { name: "Save draft", exact: true }).filter({ visible: true }).click()
  await page.getByRole("button", { name: "Approve reviewed email", exact: true }).click()
  await expect(page.getByRole("button", { name: "Send reviewed email", exact: true })).toBeVisible()
  expect(state.sends).toBe(0); expect(state.approvals).toBe(2)
  expect([...state.records.values()][0].draft.text).toBe("Preserved after reconnect")
  expect(state.external).toEqual([]); expect(state.errors).toEqual([])
})
