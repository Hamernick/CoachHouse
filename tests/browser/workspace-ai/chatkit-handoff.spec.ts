import { expect, test } from "@playwright/test"
import { embeddingDisclosureFixture } from "../../acceptance/fixtures/document-embedding-fixtures"
import { scope } from "./fixture-data"

for (const existing of [false, true]) test(`ChatKit opens document consent in the ${existing ? "selected" : "new"} conversation`, async ({ page }) => {
  const id = "00000000-0000-4000-8000-000000000975"
  const target = { mode: "new_objective", organizationId: scope.organizationId, canvasId: null, revision: 0 }
  const entry = { id, rootId: id, turn: 1, createdAt: "2026-11-19T12:00:00Z", status: "succeeded", responseKind: "answer", title: "Earlier conversation", target }
  const entries = existing ? [entry] : []
  const parents: string[] = [], sends: string[] = []
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: route.request().postDataJSON().rootId
    ? { entries, turns: [{ ...entry, prompt: "Earlier question", summary: "Earlier answer", applied: false, unavailable: false }] } : { entries } }))
  await page.route("**/__fixture/conversation-prepare", route => {
    parents.push(route.request().postDataJSON().parentRunId)
    return route.fulfill({ json: { target } })
  })
  await page.route("**/__fixture/quote", route => route.fulfill({ json: { maximumCredits: 10, tariffVersion: "fixture-v1", embedding: embeddingDisclosureFixture } }))
  await page.route("**/api/workspace-ai/research", route => { sends.push(route.request().method()); return route.abort() })
  await page.goto("/?revisions&new-objective&staging-quote&chat=chatkit")
  const reviewQuote = page.waitForResponse(response => response.url().endsWith("/__fixture/quote") && new URL(page.url()).searchParams.get("chat") === "workspace")
  await page.getByRole("link", { name: "Review document processing agreement" }).click()
  await reviewQuote
  expect(new URL(page.url()).searchParams.get("thread")).toBe(existing ? id : null)
  const approve = page.getByRole("button", { name: "Approve document processing" })
  await expect(approve).toBeVisible()
  if (existing) await expect(page.getByText("Earlier question", { exact: true })).toBeVisible()
  await approve.click()
  await expect(page.getByRole("button", { name: "Document processing approved" })).toBeDisabled()
  expect(parents).toEqual(existing ? [id] : [])
  expect(sends).toEqual([])
})
