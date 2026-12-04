import { expect, test, type Locator } from "@playwright/test"
import { scope } from "./fixture-data"
import { financePlanPrompt } from "../../acceptance/fixtures/managed-canvas-plan"
import { worksheetFixtureOrg, worksheetFixtureSocket, worksheetFixtureSql } from "../../acceptance/fixtures/managed-worksheet-http"
import type { ResearchResult } from "../../../src/features/workspace-ai/research-types"
import { originalChatPlanItems } from "../../../src/features/workspace-ai/lib/original-chat-plan-items"
import type { ResearchConversationTurn } from "../../../src/features/workspace-ai/lib/research-conversation"

async function checkPlanPreviews(review: Locator) {
  const cards = review.locator("[data-chat-plan-particle]")
  await expect(cards).toHaveCount(3)
  const kinds = await cards.locator("[data-particle-frame]").evaluateAll(frames => frames.map(frame => frame.getAttribute("data-particle-kind")))
  expect(kinds).toEqual(["notes", "data_view", "form"])
  await expect(cards.locator("[data-workspace-node-part=root]")).toHaveCount(3)
  await expect(cards.locator("[data-workspace-particle-caption]")).toHaveCount(3)
  for (const frame of await cards.locator("[data-particle-frame]").all()) {
    await frame.scrollIntoViewIfNeeded()
    const geometry = await frame.evaluate(element => {
      const body = element.querySelector('[data-workspace-node-part="body"]')!
      const widget = element.closest('form, [data-slot="message-content"]')!
      const radius = (node: Element) => parseFloat(getComputedStyle(node).borderTopLeftRadius)
      const outer = element.getBoundingClientRect(), inner = body.getBoundingClientRect()
      return {
        inset: radius(element) - radius(body),
        gaps: [inner.left - outer.left, inner.top - outer.top, outer.right - inner.right, outer.bottom - inner.bottom],
        widgetGap: outer.left - widget.getBoundingClientRect().left,
        widgetRadiusDifference: radius(widget) - radius(element),
        sameCurve: getComputedStyle(body).getPropertyValue("corner-shape") === getComputedStyle(element).getPropertyValue("corner-shape"),
      }
    })
    expect(geometry.inset).toBeGreaterThan(0)
    for (const gap of geometry.gaps) expect(gap).toBeCloseTo(geometry.inset, 1)
    expect(geometry.widgetGap).toBeCloseTo(geometry.widgetRadiusDifference, 1)
    expect(geometry.sameCurve).toBe(true)
  }
  const budget = review.getByRole("table", {name:"Orientation budget"})
  await expect(budget.getByText("Materials", {exact:true})).toBeVisible()
  await expect(budget.getByText("$60.00", {exact:true})).toBeVisible()
  await expect(review.getByText("Total · $300.00", {exact:true})).toBeVisible()
  const form = review.getByRole("group", {name:"Form preview"})
  await expect(form.getByRole("textbox")).toBeDisabled()
  const button = form.getByRole("button", {name:"Next question"})
  expect(await button.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(36)
  await button.focus()
  await form.getByRole("button", {name:"Next question"}).press("Enter")
  await expect(form.getByText("Question 2 of 2")).toBeFocused()
  await expect(form.getByText("Morning", {exact:true})).toBeVisible()
  await expect(form.getByText("Afternoon", {exact:true})).toBeVisible()
  await expect(form.getByRole("button", {name:"Check answers"})).toHaveCount(0)
  await expect(form.getByRole("button", {name:"Back"})).toBeEnabled()
  expect(await cards.evaluateAll(nodes => nodes.every(card => ![card, ...card.querySelectorAll("*")].some(el =>
    (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1) ||
    (/(auto|scroll)/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1)
  )))).toBe(true)
}

test("ordinary Finance chat reopens its whole-plan review and adds all three native items once", async ({ page }) => {
  test.skip(!worksheetFixtureSocket || process.env.MANAGED_CANVAS_PLAN_FIXTURE !== "1", "Requires the isolated Finance proposal receipt")
  const canonical = JSON.parse(worksheetFixtureSql(`select r.proposal from public.workspace_ai_runs r
    join public.workspace_ai_canvas_plan_trials trial on trial.run_id=r.id where r.org_id='${worksheetFixtureOrg}'
    and r.status='succeeded' order by r.created_at desc limit 1`)) as ResearchResult
  let proposal: ResearchResult, turn: ResearchConversationTurn | undefined, sends = 0, effects = 0, rejectSave = true
  await page.route("**/__fixture/quote", route => route.fulfill({json:{maximumCredits:0,tariffVersion:"fixture-staging",billingMode:"staging_allowance"}}))
  await page.route("**/__fixture/conversation", route => route.fulfill({json:{
    entries:turn ? [turn] : [], ...(route.request().postDataJSON().rootId ? {turns:turn ? [turn] : []} : {}),
  }}))
  await page.route("**/api/workspace-ai/chatkit", async route => {
    const request = route.request(), id = request.headers()["x-chat-run"]
    expect(request.postDataJSON()).toMatchObject({type:"threads.create",params:{input:{content:[{type:"input_text",text:financePlanPrompt}],attachments:[]}}})
    sends++
    const target = JSON.parse(request.headers()["x-chat-scope"])
    proposal = {...canonical,runId:id,target}
    turn = {id,rootId:id,turn:1,createdAt:new Date().toISOString(),status:"succeeded",responseKind:"proposal",
      title:proposal.title,prompt:financePlanPrompt,summary:proposal.summary,originalPlanItems:originalChatPlanItems(proposal),applied:false,unavailable:false,target}
    await page.evaluate(result => localStorage.setItem("revision-result:" + result.runId,JSON.stringify(result)),proposal)
    const terminal = {type:"thread.item.done",item:{id:id+":assistant",content:[{text:proposal.summary}]}}
    await route.fulfill({contentType:"text/event-stream",body:"data: "+JSON.stringify(terminal)+"\n\n"})
  })
  let separateDraftReads = 0
  await page.route("**/__fixture/research-draft", route => {
    if (route.request().postDataJSON().input === undefined) separateDraftReads++
    return route.continue()
  })
  await page.route("**/__fixture/revision-read", route => route.fulfill({json:{
    ...(route.request().postDataJSON().includeDraft && {checkpoint:{revision:0,draft:null,attempted:false}}),
    run:{version:1,id:proposal.runId,status:"succeeded",credits:0,result:proposal,resultRevision:1,applicability:"review_required"},
  }}))
  await page.route("**/__fixture/canvas-plan-effects",route => {
    const {input,action} = route.request().postDataJSON()
    expect(input.runId).toBe(proposal.runId)
    if (action === "apply") {
      if (rejectSave) {
        rejectSave = false
        return route.fulfill({json:{error:"Saved source effects could not be verified."}})
      }
      effects++
    }
    const binding = proposal.outputBindings![0]
    return route.fulfill({json:{planApplied:false,effects:[{key:binding.itemKey,kind:"data_view",viewId:binding.viewId,name:null,
      status:effects ? "created" : "not_created",message:"Orientation budget"}]}})
  })
  await page.goto("/?revisions&new-objective&staging-quote&chat=managed&canvas-plan&visible-placement&staff&ledger-owner=" + scope.organizationId)
  const editor = page.getByRole("textbox",{name:"Message",exact:true})
  await editor.fill(financePlanPrompt)
  await editor.press("Enter")
  const add = page.getByRole("button",{name:"Add whole plan to canvas",exact:true})
  await expect(add).toBeEnabled()
  await page.reload()
  await expect(add).toBeEnabled()
  const conversation = page.getByRole("list", {name:"Conversation"})
  const liveReview = conversation.getByRole("region", {name:"Planning review"})
  await expect(liveReview.getByText("Event brief", {exact:true})).toBeVisible()
  await expect(conversation.getByText("Event brief", {exact:true})).toHaveCount(1)
  await expect(conversation.getByText(canonical.summary, {exact:true})).toHaveCount(1)
  expect(await liveReview.evaluate(node => getComputedStyle(node).overflowY)).toBe("visible")
  await checkPlanPreviews(liveReview)
  const frameGeometry = await liveReview.locator("[data-chat-plan-particle] [data-particle-frame]").evaluateAll(nodes => nodes.map(el => ({
    width: getComputedStyle(el).width, background: getComputedStyle(el).backgroundColor, radius:getComputedStyle(el).borderTopLeftRadius,
    bodyRadius:getComputedStyle(el.querySelector('[data-workspace-node-part="body"]')!).borderTopLeftRadius,
  })))
  const widget = liveReview.locator("form").first()
  const widgetWidth = await widget.evaluate(el => el.getBoundingClientRect().width)
  const particleWidth = parseFloat(frameGeometry[0].width)
  expect(widgetWidth - particleWidth).toBeGreaterThanOrEqual(24)
  expect(widgetWidth - particleWidth).toBeLessThanOrEqual(27)
  expect(separateDraftReads).toBe(0)
  expect(effects).toBe(0)
  await add.click()
  await expect(liveReview.getByRole("alert")).toContainText("a data view could not be confirmed")
  expect(effects).toBe(0)
  await add.click()
  await expect.poll(() => page.evaluate(() => {
    const graph = JSON.parse(localStorage.getItem("revision-graph") ?? '{"particles":[]}')
    return graph.particles.flatMap((particle: {data: {widget?: {kind:string}}}) => particle.data.widget?.kind ?? [])
  })).toEqual(expect.arrayContaining(["notes","data_view","form"]))
  if (!turn) throw new Error("Missing saved conversation turn")
  const objective = await page.evaluate(() => {
    const graph = JSON.parse(localStorage.getItem("revision-graph")!)
    return graph.particles.find((particle: {type: string}) => particle.type === "objective") as {id:string;title:string}
  })
  turn = {...turn, applied:true, originalPlanItems:originalChatPlanItems(canonical), savedPlan:{...objective,description:null,onCanvas:false}}
  await page.reload()
  await expect(page.getByText("View original plan", {exact:true})).toHaveCount(0)
  const review = page.getByRole("list",{name:"Original plan items"})
  await expect(review.getByText("Event brief",{exact:true})).toBeVisible()
  await checkPlanPreviews(review)
  const savedGeometry = await review.locator("[data-particle-frame]").evaluateAll(nodes => nodes.map(el => ({
    width: getComputedStyle(el).width, background:getComputedStyle(el).backgroundColor, radius:getComputedStyle(el).borderTopLeftRadius,
    bodyRadius:getComputedStyle(el.querySelector('[data-workspace-node-part="body"]')!).borderTopLeftRadius,
  })))
  expect(savedGeometry).toEqual(frameGeometry)
  for (const [index, kind] of ["notes","data_view","form"].entries()) {
    const frame = page.locator(`.react-flow__node [data-particle-frame][data-particle-kind="${kind}"]`).first()
    await expect(frame).toBeAttached()
    const canvas = await frame.evaluate(el => ({
      width:getComputedStyle(el).width, background:getComputedStyle(el).backgroundColor, radius:getComputedStyle(el).borderTopLeftRadius,
    bodyRadius:getComputedStyle(el.querySelector('[data-workspace-node-part="body"]')!).borderTopLeftRadius,
    }))
    expect(savedGeometry[index]).toEqual(canvas)
  }
  await expect(conversation.getByRole("status").filter({hasText:/^Plan saved\.$/})).toBeVisible()
  await expect(add).toHaveCount(0)
  await expect(page.getByRole("button",{name:/Open .* on board/})).toHaveCount(0)
  expect(effects).toBe(1)
  expect(sends).toBe(1)
})
