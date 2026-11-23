import { test, expect } from "@playwright/test"
import { aiCreditBalance } from "../../../src/features/ai-credits/lib"
import type { AiCreditAccount } from "../../../src/features/ai-credits/types"

test.use({ locale: "en-US" })

test("verified checkout funds the held draft and its saved reply survives browser reload", async ({ page, context }) => {
  test.setTimeout(120_000)
  const { startCommercialBrowserFixture } = await import("../../../supabase/tests/workspace-ai-commercial-browser.mjs")
  const ledger = await startCommercialBrowserFixture()
  const paidOrders: string[] = [], admitted: string[] = []
  const prompt = "Resume the grant proposal from this preserved draft."
  const reply = "Resumed saved request."
  try {
    const checkout = "/__fixture/offline-stripe/"
    await context.route("**/__fixture/ledger-purchases", async route => {
      expect(route.request().postDataJSON().organizationId).toBe(ledger.organizationId)
      const purchases = await ledger.readPurchases()
      const account = await ledger.readAccount()
      await route.fulfill({ json: { purchases, account } })
    })
    await context.route("**/__fixture/ledger-checkout", async route => {
      const { organizationId, id, pack } = route.request().postDataJSON()
      expect(organizationId).toBe(ledger.organizationId)
      const order = await ledger.startPurchase(id, pack)
      await route.fulfill({ json: { orderId: order.orderId, url: new URL(checkout + order.orderId, route.request().url()).href } })
    })
    await context.route("**/__fixture/offline-stripe/*", async route => {
      const id = new URL(route.request().url()).pathname.slice(checkout.length)
      if (route.request().method() === "POST") {
        await ledger.confirmPurchase(id)
        paidOrders.push(id)
        await route.fulfill({ contentType: "text/html", body: "<p>Fixture payment confirmed.</p>" })
      } else await route.fulfill({ contentType: "text/html", body: '<form method="post"><button>Confirm test payment</button></form>' })
    })
    await page.route("**/__fixture/quote", async route => {
      const { available } = aiCreditBalance(await ledger.readAccount())
      await route.fulfill({ json: { maximumCredits: 10, tariffVersion: "browser-fixture-v1", availableCredits: available } })
    })
    await page.route("**/__fixture/conversation", async route => {
      const { target, rootId } = route.request().postDataJSON()
      expect(target.organizationId).toBe(ledger.organizationId)
      const turns = await ledger.readTurns(rootId ?? undefined)
      await route.fulfill({ json: { entries: turns, ...(rootId ? { turns } : {}) } })
    })
    await page.route("**/api/workspace-ai/chatkit", async route => {
      const request = route.request(), id = request.headers()["x-chat-run"]
      expect(request.headers()["x-chat-upload-scope"]).toBe(id)
      const input = request.postDataJSON().params.input
      expect(input.content).toEqual([{ type: "input_text", text: prompt }])
      const admittedRun = await ledger.reserve(input.content[0].text, id)
      expect(admittedRun.state).toBe("reserved")
      admitted.push(id)
      expect(aiCreditBalance(await ledger.readAccount()).reserved).toBe(10)
      await ledger.settle(id, reply)
      await route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({
        type: "thread.item.done", item: { id: id + ":assistant", content: [{ text: reply }] },
      })}\n\n` })
    })
    await page.goto("/?revisions&new-objective&staging-quote&chat=managed&ledger-owner=" + ledger.ownerId)
    const editor = page.getByRole("textbox", { name: "Message" })
    const send = page.getByRole("button", { name: "Send message" })
    await editor.fill(prompt)
    await expect(send).toBeDisabled()
    await expect(page.getByText(/insufficient credits/)).toBeVisible()
    const draftId = await page.evaluate(() => {
      const name = Object.keys(sessionStorage).find(key => key.endsWith(":managed:new"))
      return name && JSON.parse(sessionStorage.getItem(name)!).id as string
    })
    expect(draftId).toBeTruthy()
    expect(await ledger.reserve(prompt, draftId!)).toMatchObject({ state: "denied", reason: "credits_unavailable" })
    expect(await ledger.readTurns(draftId!)).toHaveLength(0)
    await page.reload()
    await expect(editor).toHaveValue(prompt)
    await page.getByRole("button", { name: "Buy credits" }).click()
    await expect(page.getByRole("combobox", { name: "Credit pack" })).toHaveText("1,000 credits · $10.00")
    const checkoutOpened = page.waitForEvent("popup")
    await page.getByRole("button", { name: "Pay", exact: true }).click()
    const popup = await checkoutOpened
    await expect(popup.getByRole("button", { name: "Confirm test payment" })).toBeVisible()
    expect(aiCreditBalance(await ledger.readAccount()).available).toBe(0)
    await expect(send).toBeDisabled()
    await popup.getByRole("button", { name: "Confirm test payment" }).click()
    await expect(popup.getByText("Fixture payment confirmed.")).toBeVisible()
    await ledger.confirmPurchase(paidOrders[0])
    await ledger.confirmPurchase(paidOrders[0], "checkout.session.async_payment_succeeded")
    const fundedAccount: AiCreditAccount = await ledger.readAccount()
    expect(fundedAccount.lots.filter(lot => lot.kind === "purchased")).toEqual([
      expect.objectContaining({ credits: 1000, spent: 0, reserved: 0 }),
    ])
    expect(aiCreditBalance(fundedAccount).available).toBe(1000)
    await popup.close()
    await page.evaluate(() => window.dispatchEvent(new Event("focus")))
    await expect(page.getByText(/1,000 workspace credits available/)).toBeVisible()
    await expect(send).toBeEnabled()
    expect(admitted).toHaveLength(0)
    await send.click()
    await expect(page.getByText(reply, { exact: true })).toBeVisible()
    await expect(editor).toHaveValue("")
    expect(admitted).toEqual([draftId])
    expect((await ledger.readTurns(draftId!))[0]).toMatchObject({ id: draftId, prompt, summary: reply, status: "succeeded" })
    expect(aiCreditBalance(await ledger.readAccount())).toMatchObject({ reserved: 0, available: 997 })
    await page.reload()
    await expect(page.getByText(reply, { exact: true })).toBeVisible()
    await expect(editor).toHaveValue("")
  } finally {
    await ledger.close()
  }
})
