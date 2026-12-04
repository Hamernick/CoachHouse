import { expect, test, type Page } from "@playwright/test"
import { generated, planFormDatabase } from "./plan-form-database"

async function generateForm(page: Page, db: Awaited<ReturnType<typeof planFormDatabase>>) {
  // The managed SDK wire is exercised separately with intercepted provider
  // events. Deliver its bounded reply to the actual custom chat composer.
  const prompt = "Generate an editable form asking volunteers when they can help."
  let turn: { id: string; rootId: string; prompt: string; summary: string; status: string; turn: number; unavailable: boolean } | null = null
  await page.route("**/__fixture/quote", route => route.fulfill({ json: {
    billingMode: "staging_allowance", maximumCredits: 0, tariffVersion: "fixture-form",
  } }))
  await page.route("**/__fixture/conversation", route => {
    const rootId = route.request().postDataJSON().rootId
    return route.fulfill({ json: { entries: turn ? [turn] : [], ...(rootId ? { turns: turn?.id === rootId ? [turn] : [] } : {}) } })
  })
  await page.route("**/api/workspace-ai/chatkit", route => {
    const request = route.request(), id = request.headers()["x-chat-run"]
    expect(turn).toBeNull()
    expect(request.headers()["x-chat-client"]).toBe("managed")
    expect(request.postDataJSON().params.input.content).toEqual([{ type: "input_text", text: prompt }])
    turn = { id, rootId: id, prompt, summary: JSON.stringify(generated), status: "succeeded", turn: 1, unavailable: false }
    db.recordGeneration(id)
    const done = { type: "thread.item.done", item: { id: id + ":assistant", content: [{ text: turn.summary }] } }
    return route.fulfill({ contentType: "text/event-stream", body: "data: " + JSON.stringify(done) + "\n\n" })
  })
  await page.goto("/plan-form.html?staging-quote&chat=managed")
  await expect(page.getByRole("button",{name:"Edit",exact:true})).toHaveCount(0)
  const composer = page.getByRole("textbox", { name: "Message", exact: true })
  await composer.fill(prompt)
  await composer.press("Enter")
}

test("generated form independent save, reopen, keyboard Add, drag, replay and answer routing in native PostgreSQL", async ({ page }) => {
  test.skip(process.env.CH_PLAN_FORM_POSTGRES !== "1", "Set CH_PLAN_FORM_POSTGRES=1 with local PostgreSQL binaries installed.")
  test.setTimeout(90000)
  const db = await planFormDatabase()
  const issues: string[] = []
  let deny = false, loseFirstPlacementReceipt = true
  let bind: Record<string,unknown> = {}, saved: Record<string,unknown> = {}
  page.on("pageerror", error => issues.push(error.message))
  try {
    await page.route("**/fixture/plan-form/*", async route => {
      const path = new URL(route.request().url()).pathname
      let response: unknown
      if (path.endsWith("/board")) response = db.board()
      else {
        const input = route.request().postDataJSON()
        if (path.endsWith("/read")) response = await db.actions.readManagedPlanForm(input)
        else if (path.endsWith("/save")) response = await db.actions.saveManagedPlanForm(input)
        else if (path.endsWith("/attach")) {
          bind = input; response = await db.actions.attachManagedPlanForm(input)
          if (loseFirstPlacementReceipt && response && typeof response === "object" && "placementId" in response) {
            loseFirstPlacementReceipt = false
            response = {error:"Placement receipt interrupted"}
          }
        }
        else {
          if (deny && input.action === "answer") db.actor(db.id(9))
          try { response = await db.actions.accessManagedPlanFormStep(input) } finally { db.actor(db.org) }
          if (input.action === "answer" && !deny) saved = input
        }
      }
      await route.fulfill({json:response})
    })
    await generateForm(page, db)
    await page.getByRole("button",{name:"Edit",exact:true}).click()
    await page.getByRole("textbox",{name:"Form title"}).fill("Shift availability")
    await page.getByRole("button",{name:"Done",exact:true}).click()
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeVisible()
    const sourceId = db.sql(`select id from public.organization_forms where org_id='${db.org}'`)
    expect(sourceId).toMatch(/^[0-9a-f-]{36}$/)
    expect(db.sql(`select count(*) from public.organization_workspace_placements where org_id='${db.org}'`)).toBe("0")
    expect(db.sql(`select count(*) from public.workspace_plan_form_steps where org_id='${db.org}'`)).toBe("0")

    // Keep the selected chat but discard its tab-local form draft. The reopened
    // title must come from the saved native source, not the generated transcript.
    await page.evaluate(() => {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith("ch:plan-form:")) sessionStorage.removeItem(key)
      }
    })
    await page.reload()
    await expect(page.getByRole("region", { name: "Shift availability" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeVisible()
    expect(db.sql(`select count(*) from public.organization_workspace_placements where org_id='${db.org}'`)).toBe("0")
    await page.getByRole("combobox",{name:"Plan step",exact:true}).selectOption({index:1})
    await page.getByRole("combobox",{name:"Next step for Weekday",exact:true}).selectOption("weekday")
    await page.getByRole("combobox",{name:"Next step for Weekend",exact:true}).selectOption("weekend")
    await page.getByRole("button",{name:"Add to plan"}).press("Enter")
    await expect(page.getByText("Placement receipt interrupted",{exact:true})).toBeVisible()
    const originalOperation = bind.operationId
    await page.reload()
    await page.getByRole("button",{name:"Add to plan"}).press("Enter")
    await expect(page.getByText("Added to plan.",{exact:true})).toBeVisible()
    expect(bind.operationId).toBe(originalOperation)
    const first = await db.actions.attachManagedPlanForm(bind)
    expect(first).toHaveProperty("placementId")
    expect(db.sql(`select count(*) from public.workspace_plan_form_steps where org_id='${db.org}'`)).toBe("1")
    expect(db.sql(`select form_id from public.organization_workspace_placements where org_id='${db.org}'`)).toBe(sourceId)
    const choices = page.getByRole("combobox",{name:"When can you help?"})
    await choices.selectOption("Weekday")
    await page.getByRole("button",{name:"Save answer"}).click()
    await expect(page.getByLabel("Focused step")).toHaveText("Book weekday shift")
    await page.reload()
    await expect(choices).toHaveValue("Weekday")
    await expect(page.getByRole("status").filter({hasText:"Next step Book weekday shift"})).toBeVisible()
    const replay = await db.actions.accessManagedPlanFormStep(saved)
    expect(replay).toMatchObject({execution:{revision:1,answer:"Weekday",formId:sourceId}})
    deny = true
    await choices.selectOption("Weekend")
    await page.getByRole("button",{name:"Save answer"}).click()
    await expect(page.getByRole("alert")).toBeVisible()
    await page.reload()
    await expect(choices).toHaveValue("Weekday")
    deny = false
    await choices.selectOption("Weekend")
    await page.getByRole("button",{name:"Save answer"}).click()
    await expect(page.getByLabel("Focused step")).toHaveText("Book weekend shift")
    await page.reload()
    await expect(choices).toHaveValue("Weekend")
    await expect(page.getByRole("status").filter({hasText:"Next step Book weekend shift"})).toBeVisible()
    expect(db.sql("select revision from public.workspace_plan_form_answers")).toBe("2")
    expect(db.sql(`select form_id from public.organization_workspace_placements where org_id='${db.org}'`)).toBe(sourceId)
    // Save a plan edit before entering the hold. Projected widget data remains
    // separate from the raw board and the actor's saved execution.
    const claims = `set local request.jwt.claim.role='service_role';
      set local request.headers='{"x-coach-house-actor-id":"${db.org}"}';`
    const boardWrite = `begin; ${claims}
      with scope as (select state,updated_at,public.read_workspace_canvas_projection('${db.org}','${db.org}')->'state' visible
      from public.organization_workspace_boards where org_id='${db.org}') select public.commit_workspace_board('${db.org}','${db.org}',
      updated_at,state,jsonb_set(jsonb_set(visible,'{particleGraph,revision}',to_jsonb((visible#>>'{particleGraph,revision}')::int+1)),
        '{particleGraph,particles,0,data,planning,plans,0,title}',to_jsonb('Volunteer shifts saved'::text)),visible) from scope; commit;`
    expect(db.sql(boardWrite)).toBe("t")
    expect(db.sql(`select state#>>'{particleGraph,particles,0,data,planning,plans,0,title}'
      from public.organization_workspace_boards where org_id='${db.org}'`)).toBe("Volunteer shifts saved")
    expect(db.sql(`select state::text like '%"planStep"%' from public.organization_workspace_boards where org_id='${db.org}'`)).toBe("f")

    const retainedRows = () => db.sql(`select jsonb_build_object(
      'board',(select to_jsonb(b) from public.organization_workspace_boards b where org_id='${db.org}'),
      'form',(select to_jsonb(f) from public.organization_forms f where id='${sourceId}'),
      'placement',(select to_jsonb(p) from public.organization_workspace_placements p where id='${saved.placementId}'),
      'binding',(select to_jsonb(s) from public.workspace_plan_form_steps s where placement_id='${saved.placementId}'),
      'answer',(select to_jsonb(a) from public.workspace_plan_form_answers a where actor_id='${db.org}'),
      'operations',(select jsonb_agg(to_jsonb(o) order by operation_id) from public.organization_form_source_operations o
        where org_id='${db.org}'));`)
    const retained = retainedRows()
    const staleAnswer = JSON.stringify({ ...saved, answer: "Weekday", revision: 2, operationId: db.id(2069) }).replaceAll("'", "''")
    await db.withRollbackWriteHold(() => {
      expect(() => db.sql("set lock_timeout='250ms'; " + boardWrite.replace("Volunteer shifts saved", "Stale plan edit"))).toThrow(/Workspace permission or content is changing; retry/)
      expect(() => db.sql(`begin; set local lock_timeout='250ms'; set local role service_role; ${claims}
        select public.workspace_plan_form_step('${db.org}','${staleAnswer}'::jsonb); commit;`)).toThrow(/lock timeout/)
      // Use the previous form projector with the current schema and the live
      // fixture state. Its output contains the existing form but no plan answer.
      const priorGraph = JSON.parse(db.sql(`begin; ${claims}
        select public.project_forms_before_plan_steps('${db.org}','default',state,'${db.org}')->'particleGraph'
        from public.organization_workspace_boards where org_id='${db.org}'; commit;`))
      expect(priorGraph.particles).toContainEqual(expect.objectContaining({
        id: saved.placementId, title: "Shift availability",
        data: expect.objectContaining({ widget: expect.objectContaining({ kind: "form", source: expect.objectContaining({ id: sourceId }) }) }),
      }))
      expect(priorGraph.particles[0].data.planning.plans[0].title).toBe("Volunteer shifts saved")
      expect(JSON.stringify(priorGraph)).not.toContain("planStep")
      expect(retainedRows()).toBe(retained)
    })
    expect(retainedRows()).toBe(retained)
    await page.reload()
    await expect(choices).toHaveValue("Weekend")
    await expect(page.getByRole("status").filter({hasText:"Next step Book weekend shift"})).toBeVisible()

    // Drag the same saved source onto another plan, even though the decision particle is reused.
    await page.getByRole("combobox",{name:"Plan step",exact:true}).selectOption({index:2})
    await page.getByRole("combobox",{name:"Next step for Weekday",exact:true}).selectOption("weekday")
    await page.getByRole("combobox",{name:"Next step for Weekend",exact:true}).selectOption("weekend")
    const transfer = await page.evaluateHandle(() => new DataTransfer())
    await page.getByRole("region",{name:"Shift availability"}).first().dispatchEvent("dragstart",{dataTransfer:transfer})
    const pane = page.locator(".react-flow__pane")
    const rect = await pane.boundingBox()
    expect(rect).toBeTruthy()
    const point = {clientX:Math.round(rect!.x+92),clientY:Math.round(rect!.y+75)}
    await pane.dispatchEvent("dragover",{dataTransfer:transfer,...point})
    await pane.dispatchEvent("drop",{dataTransfer:transfer,...point})
    await expect(page.getByText("Added to plan.",{exact:true})).toBeVisible()
    expect(db.sql(`select count(distinct form_id) from public.organization_workspace_placements where org_id='${db.org}'`)).toBe("1")
    expect(db.sql(`select count(*) from public.workspace_plan_form_steps where org_id='${db.org}'`)).toBe("2")
    expect(bind.layout).toMatchObject({positionMode:"manual",position:{x:92,y:75}})
    const second = await db.actions.attachManagedPlanForm(bind)
    if (!("placementId" in second)) throw new Error(second.error)
    expect(second.formId).toBe(sourceId)
    expect(db.sql(`select count(*) from public.organization_workspace_placements where org_id='${db.org}'`)).toBe("2")
    expect(db.sql(`select count(*) from public.organization_forms where org_id='${db.org}'`)).toBe("1")
    const other = await db.actions.accessManagedPlanFormStep({action:"read",organizationId:db.org,canvasId:null,formId:sourceId,placementId:second.placementId,
      objectiveId:bind.objectiveId,planId:bind.planId,stepId:bind.stepId})
    expect(other).toMatchObject({execution:{answer:null,nextStepId:null,revision:0}})
    const detached = db.rpc("organization_form_source_command",{p_command:{action:"unplace_form_source",schemaVersion:1,organizationId:db.org,
      canvasId:null,placementId:saved.placementId,formId:sourceId,operationId:db.id(2050),expectedPlacementRevision:0}})
    expect(detached.error).toBeNull()
    expect(db.sql("select revision from public.workspace_plan_form_answers")).toBe("2")
    const replacement = await db.actions.attachManagedPlanForm({...bind,planId:db.id(2010),operationId:db.id(2051)})
    if (!("placementId" in replacement)) throw new Error(replacement.error)
    const restored = await db.actions.accessManagedPlanFormStep({action:"read",organizationId:db.org,canvasId:null,formId:sourceId,placementId:replacement.placementId,
      objectiveId:bind.objectiveId,planId:db.id(2010),stepId:bind.stepId})
    expect(restored).toMatchObject({execution:{answer:"Weekend",nextStepId:db.id(2003),revision:2}})

    // Removing one plan must preserve its saved source, the participant's answers
    // and the other plan's independently usable binding to the same form.
    const removePlan = `begin; ${claims}
      with scope as (select state,updated_at,public.read_workspace_canvas_projection('${db.org}','${db.org}')->'state' visible
        from public.organization_workspace_boards where org_id='${db.org}')
      select public.commit_workspace_board('${db.org}','${db.org}',updated_at,state,
        jsonb_set(visible #- '{particleGraph,particles,0,data,planning,plans,0}', '{particleGraph,revision}',
          to_jsonb((visible#>>'{particleGraph,revision}')::int+1)),visible) from scope; commit;`
    expect(db.sql(removePlan)).toBe("t")
    expect(db.sql(`select count(*) from public.organization_forms where org_id='${db.org}' and id='${sourceId}'`)).toBe("1")
    expect(db.sql(`select count(*) from public.organization_workspace_placements where org_id='${db.org}' and form_id='${sourceId}'`)).toBe("2")
    expect(db.sql("select revision from public.workspace_plan_form_answers")).toBe("2")
    const readStep = (placementId: string, planId: string) => db.actions.accessManagedPlanFormStep({
      action: "read", organizationId: db.org, canvasId: null, formId: sourceId,
      objectiveId: bind.objectiveId, planId, stepId: bind.stepId, placementId,
    })
    expect(await readStep(replacement.placementId, db.id(2010))).toHaveProperty("error")
    expect(await readStep(second.placementId, db.id(2011))).toMatchObject({execution:{answer:null,revision:0}})
    await page.reload()
    await expect(page.getByRole("combobox",{name:"When can you help?"})).toHaveValue("")
    expect(issues).toEqual([])
  } finally { db.close() }
})

for (const inputMethod of ["keyboard", "drag"] as const) {
  test(`standalone form placement by ${inputMethod} survives a lost receipt and reuses the saved native form`, async ({ page }) => {
    test.skip(process.env.CH_PLAN_FORM_POSTGRES !== "1", "Requires local PostgreSQL.")
    test.setTimeout(90000)
    const db = await planFormDatabase()
    const requests: Record<string, unknown>[] = []
    const issues: string[] = []
    page.on("pageerror", error => issues.push(error.message))

    try {
      db.sql(`update public.organization_workspace_boards set state=jsonb_set(state,'{particleGraph,particles}','[]'::jsonb) where org_id='${db.org}'`)
      await page.route("**/fixture/plan-form/*", async route => {
        const path = new URL(route.request().url()).pathname.split("/").pop()
        if (path === "board") return route.fulfill({ json: db.board() })
        const input = route.request().postDataJSON()
        if (path === "read") return route.fulfill({ json: await db.actions.readManagedPlanForm(input) })
        if (path === "save") return route.fulfill({ json: await db.actions.saveManagedPlanForm(input) })
        if (path !== "place") throw new Error(`Unexpected standalone form request: ${path}`)
        requests.push(input)
        const result = await db.actions.placeManagedForm(input)
        if (requests.length === 1 && "placementId" in result) {
          return route.fulfill({ json: { error: "Placement receipt interrupted" } })
        }
        return route.fulfill({ json: result })
      })
      await generateForm(page, db)
      const chat = page.getByRole("list", { name: "Conversation" })
      await chat.getByRole("button", { name: "Edit", exact: true }).click()
      await chat.getByRole("textbox", { name: "Form title" }).fill("Volunteer signup")
      await chat.getByRole("button", { name: "Done", exact: true }).click()
      const preview = chat.getByRole("region", { name: "Volunteer signup", exact: true })
      const actions = chat.getByRole("group", { name: "Response actions" })
      await expect(actions.getByRole("button", { name: "Copy response" })).toBeVisible()
      await expect(preview.getByRole("button", { name: "Save", exact: true })).toHaveCount(0)
      await expect(preview.getByRole("button", { name: "Add to canvas", exact: true })).toHaveCount(0)
      await actions.getByRole("button", { name: "Save", exact: true }).click()
      await expect(actions.getByRole("button", { name: "Saved", exact: true })).toBeVisible()
      const originalForm = db.sql(`select id from public.organization_forms where org_id='${db.org}'`)
      expect(db.sql(`select count(*) from public.organization_workspace_placements where org_id='${db.org}'`)).toBe("0")

      const canvas = page.getByRole("region", { name: "Workspace canvas" })
      const add = actions.getByRole("button", { name: "Add to canvas", exact: true })
      const point = { x: 130, y: 90 }
      if (inputMethod === "keyboard") await add.press("Enter")
      else await preview.dragTo(canvas.locator(".react-flow__pane"), { sourcePosition: { x: 5, y: 5 }, targetPosition: point })
      await expect(preview.getByText("Placement receipt interrupted", { exact: true })).toBeVisible()
      await page.reload()
      const particle = canvas.getByRole("article", { name: "Volunteer signup", exact: true })
      await expect(particle).toContainText("When can you help?")
      await add.press("Enter")
      await expect.poll(() => requests.length).toBe(2)
      expect(requests[1]).toEqual(requests[0])
      await expect(preview.getByRole("status")).toContainText("Added to canvas")
      await expect(particle).toHaveCount(1)
      expect(db.sql(`select form_id from public.organization_workspace_placements where org_id='${db.org}'`)).toBe(originalForm)
      const layout = JSON.parse(db.sql(`select layout from public.organization_workspace_placements where org_id='${db.org}'`))
      expect(layout.positionMode).toBe(inputMethod === "drag" ? "manual" : "managed")
      if (inputMethod === "drag") {
        expect(layout.position.x).toBeCloseTo(point.x, 0)
        expect(layout.position.y).toBeCloseTo(point.y, 0)
      }
      if (inputMethod === "keyboard") {
        const placementId = db.sql(`select id from public.organization_workspace_placements where org_id='${db.org}'`)
        await preview.getByRole("button", { name: "Edit", exact: true }).click()
        await preview.getByRole("textbox", { name: "Question", exact: true }).fill("Which shift works for you?")
        await preview.getByRole("button", { name: "Done", exact: true }).click()
        await actions.getByRole("button", { name: "Save", exact: true }).click()
        await expect(particle).toContainText("Which shift works for you?")
        await page.reload()
        await expect(particle).toContainText("Which shift works for you?")
        await expect(preview).toContainText("Which shift works for you?")
        expect(db.sql(`select id from public.organization_workspace_placements where org_id='${db.org}'`)).toBe(placementId)
        expect(db.sql(`select form_id from public.organization_workspace_placements where org_id='${db.org}'`)).toBe(originalForm)
      }
      expect(db.sql(`select count(*) from public.workspace_plan_form_steps where org_id='${db.org}'`)).toBe("0")
      expect(db.sql(`select count(*) from public.organization_forms where org_id='${db.org}'`)).toBe("1")
      expect(issues).toEqual([])
    } finally {
      db.close()
    }
  })
}

test("a revision has its own Copy and Apply controls outside the generated card", async ({ page }) => {
  const owner = "a0000000-0000-4000-8000-000000000001"
  const root = "a0000000-0000-4000-8000-000000000002"
  const child = "a0000000-0000-4000-8000-000000000003"
  const question = "Which sample shift can you attend?"
  const original = { id: root, rootId: root, prompt: "Create an editable form.", summary: JSON.stringify(generated),
    status: "succeeded", turn: 1, unavailable: false }
  const revision = { ...original, id: child, turn: 2, prompt: "Revise only the question.", summary: JSON.stringify({ ...generated, question }) }
  let applied = false
  await page.route("**/__fixture/conversation", route => route.fulfill({ json: { entries: [revision],
    ...(route.request().postDataJSON().rootId ? { turns: [original, revision] } : {}) } }))
  await page.route("**/fixture/plan-form/*", route => {
    const path = new URL(route.request().url()).pathname.split("/").pop()
    if (path === "board") return route.fulfill({ json: { workspaceId: owner, revision: 1, particles: [] } })
    if (path === "read") return route.fulfill({ json: { saved: null } })
    if (path === "inspect-revision") return route.fulfill({ json: {
      title: generated.title, question, current: applied ? question : generated.question, revision: "a".repeat(64),
    } })
    expect(path).toBe("apply-revision")
    expect(route.request().postDataJSON()).toEqual({ organizationId: owner, canvasId: null, runId: child, expectedRevision: "a".repeat(64) })
    applied = true
    return route.fulfill({ json: { applied: true } })
  })
  await page.goto("/plan-form.html?staging-quote&chat=managed")
  const card = page.getByRole("region", { name: "Form revision" })
  await expect(card.getByText(question)).toBeVisible()
  await expect(card.getByRole("button")).toHaveCount(0)
  const turn = page.getByRole("listitem").filter({ has: card })
  const actions = turn.getByRole("group", { name: "Response actions" })
  await expect(actions.getByRole("button", { name: "Copy response" })).toBeVisible()
  await actions.getByRole("button", { name: "Apply revision" }).press("Enter")
  await expect(actions.getByRole("button", { name: "Applied" })).toBeDisabled()
  expect(applied).toBe(true)
})
