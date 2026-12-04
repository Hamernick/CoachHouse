import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { chromium, expect, type Page } from "@playwright/test"
import { it, vi } from "vitest"
import { resolve } from "node:path"
import { handleFormIntake } from "@/features/organization-forms/server/intake-route"

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: actor } }, error: null }),
    },
  }),
}))
vi.mock("@/lib/feature-flags", async (original) => ({
  ...(await original<object>()),
  publicSharingEnabled: true,
}))
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({
    rpc: async (
      name: string,
      args: { p_actor_id: string | null; p_command: object }
    ) => {
      if (
        ![
          "organization_form_intake",
          "organization_form_recovery",
          "organization_form_source_command",
          "organization_form_review_access",
        ].includes(name)
      )
        throw Error("Unexpected form RPC")
      return { data: rpc(name, args.p_command, args.p_actor_id), error: null }
    },
  }),
}))

const socket = process.env.FORM_PARTICLE_TEST_SOCKET,
  port = process.env.FORM_PARTICLE_TEST_PORT
const org = "10000000-0000-4000-8000-000000000001",
  actor = "10000000-0000-4000-8000-000000000004"
const literal = (value: string | object) =>
  "'" +
  (typeof value === "string" ? value : JSON.stringify(value)).replaceAll(
    "'",
    "''"
  ) +
  "'"

// Explicitly bootstrap independent-form-sources-fixture.sql and its empty-canvas
// publication migration in this disposable database. Never read application credentials.
function sql(query: string, member: string | null = actor): string {
  if (!socket?.startsWith("/tmp/ch-") || !port || !/^\d{4,5}$/.test(port))
    throw Error("A private local form fixture is required")
  return execFileSync(
    "psql",
    [
      "-XqAt",
      "-v",
      "ON_ERROR_STOP=1",
      "-h",
      socket,
      "-p",
      port,
      "-U",
      "postgres",
      "-d",
      "workspace_sharing_fixture_form_particle_dec03",
    ],
    {
      encoding: "utf8",
      input:
        `set request.jwt.claim.role='service_role';set request.headers='{"x-coach-house-actor-id":"${member ?? ""}"}';` +
        query,
      env: {
        ...process.env,
        PGOPTIONS:
          "-c statement_timeout=8000 -c coach_house.workspace_sharing_fixture=isolated-test-only",
      },
    }
  ).trim()
}
const rpc = (name: string, command: object, member: string | null = actor) =>
  JSON.parse(
    sql(
      `select public.${name}(${member ? literal(member) : "null"},${literal(command)}::jsonb)::text`,
      member
    )
  )

async function forwardIntake(
  page: Page,
  watch?: (command: { action: string }) => void
) {
  await page.route("**/api/public/forms/intake", async (route) => {
    const source = route.request()
    watch?.(source.postDataJSON())
    const reply = await handleFormIntake(
      new Request(source.url(), {
        method: "POST",
        headers: source.headers(),
        body: source.postData(),
      })
    )
    await route.fulfill({
      status: reply.status,
      contentType: "application/json",
      body: await reply.text(),
    })
  })
}

it.skipIf(!socket || !port)(
  "the empty Form Particle saves native questions, rehearses privately and stores one published response",
  async () => {
    const { createServer, mergeConfig } = await import("vite")
    const { workspaceAiFixtureConfig } =
      await import("../browser/workspace-ai/vite.config")
    const server = await createServer(
      mergeConfig(workspaceAiFixtureConfig(), {
        configFile: false,
        cacheDir: resolve(
          ".tmp/unified-delivery/form-particle-dec03/vite-cache"
        ),
        server: { host: "127.0.0.1", port: 3251, strictPort: true },
        optimizeDeps: { entries: ["index.html"] },
      })
    )
    await server.listen()
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({
        baseURL: "http://127.0.0.1:3251",
        viewport: { width: 1100, height: 950 },
      })
      const canvas = randomUUID(),
        form = randomUUID(),
        placement = randomUUID(),
        pageId = randomUUID(),
        version = randomUUID()
      sql(`update public.organization_workspace_boards set state=jsonb_set(state,'{workspaceCatalog}',jsonb_build_object('version',1,'defaultName','Home',
    'entries',jsonb_build_array(jsonb_build_object('id','${canvas}','name','Finance','state','{}'::jsonb)))) where org_id='${org}'`)
      const source = rpc("organization_form_source_command", {
        schemaVersion: 1,
        action: "create_form_source",
        organizationId: org,
        formId: form,
        operationId: randomUUID(),
        content: {
          title: "Finance signup",
          description: "",
          definition: { questions: [] },
        },
      })
      rpc("organization_form_source_command", {
        schemaVersion: 1,
        action: "place_form_source",
        organizationId: org,
        formId: form,
        placementId: placement,
        canvasId: canvas,
        operationId: randomUUID(),
        expectedSourceRevision: source.revision,
        layout: {
          position: { x: 0, y: 0 },
          positionMode: "manual",
          locked: false,
        },
      })
      const graph = () =>
        JSON.parse(
          sql(
            `select entry#>'{state,particleGraph}' from jsonb_array_elements(public.read_workspace_canvas_projection('${org}','${actor}')#>'{state,workspaceCatalog,entries}') entry where entry->>'id'='${canvas}'`
          )
        )
      const responseCount = () =>
        Number(
          sql(
            `select count(*) from public.organization_form_responses where version_id='${version}'`
          )
        )
      let writes = 0
      await page.route("**/fixture-canonical-form", (route) =>
        route.fulfill({ json: { ok: true, value: graph() } })
      )
      await forwardIntake(page, (command) => {
        if (command.action === "save_form_source") writes++
      })
      await page.goto("/?form-source&recorded-form&card")
      const build = page.getByRole("button", {
        name: "Build form",
        exact: true,
      })
      await build.focus()
      await page.keyboard.press("Enter")
      await expect(
        page.getByRole("heading", { name: "Edit form", exact: true })
      ).toBeFocused()
      const add = page.getByRole("button", {
        name: "Add question",
        exact: true,
      })
      for (const name of ["Preferred shift", "Volunteer name"]) {
        await add.focus()
        await page.keyboard.press("Enter")
        const label = page.getByRole("textbox", {
          name: "Question 1 label",
          exact: true,
        })
        await expect(label).toBeFocused()
        await label.fill(name)
      }
      const save = page.getByRole("button", { name: "Save form", exact: true })
      await save.focus()
      await page.keyboard.press("Enter")
      await expect(
        page.getByRole("button", { name: "Done", exact: true })
      ).toBeFocused()
      expect(writes).toBe(1)
      await page.reload()
      const preview = page.getByRole("group", {
        name: "Form preview",
        exact: true,
      })
      await preview
        .getByRole("textbox", { name: "Volunteer name", exact: true })
        .fill("Local tryout")
      await preview
        .getByRole("button", { name: "Next question", exact: true })
        .focus()
      await page.keyboard.press("Enter")
      await expect(
        preview.getByRole("textbox", { name: "Preferred shift", exact: true })
      ).toBeFocused()
      await preview
        .getByRole("textbox", { name: "Preferred shift", exact: true })
        .fill("Morning")
      await preview
        .getByRole("button", { name: "Check answers", exact: true })
        .click()
      expect(responseCount()).toBe(0)

      const saved = rpc("organization_form_source_command", {
        action: "read_form_source",
        organizationId: org,
        formId: form,
      })
      const snapshot = {
        version: 1,
        brand: { name: "Community table", organizationSlug: "community-table" },
        title: "Orientation",
        description: "",
        items: [
          {
            id: placement,
            title: saved.title,
            content: {
              kind: "form",
              intakeVersionId: version,
              definition: saved.definition,
            },
          },
        ],
      }
      const draft = {
        title: "Orientation",
        description: "",
        particleIds: [placement],
      }
      const versions = [
        {
          schemaVersion: 1,
          id: version,
          formId: form,
          revision: 1,
          title: saved.title,
          description: "",
          definition: saved.definition,
          sourceBinding: {
            placementId: placement,
            formId: form,
            sourceRevision: saved.revision,
          },
        },
      ]
      sql(`select public.commit_workspace_page('${actor}','${org}','${pageId}','${randomUUID()}',repeat('d',64),0,'publish',
    ${literal(draft)},${literal(snapshot)},${literal(graph())},'2026-10-16T18:30:00Z','[]',null,'${canvas}','[]','[]',${literal(versions)})`)
      const visitor = await browser.newPage()
      await visitor.route("**/fixture-published-form", (route) =>
        route.fulfill({
          json: JSON.parse(
            sql(
              `select published_snapshot from public.organization_workspace_pages where id='${pageId}' and visibility='public'`
            )
          ),
        })
      )
      await forwardIntake(visitor, (command) => {
        expect(command).toMatchObject({
          action: "submit",
          audience: "public",
          submission: { versionId: version },
        })
      })
      await visitor.goto(
        new URL("/?form-intake&recorded-form", page.url()).href
      )
      await visitor
        .getByRole("textbox", { name: "Volunteer name", exact: true })
        .fill("Alex Example")
      await visitor
        .getByRole("textbox", { name: "Preferred shift", exact: true })
        .fill("Afternoon")
      await visitor.getByRole("button", { name: "Submit", exact: true }).focus()
      await visitor.keyboard.press("Enter")
      await expect(
        visitor.getByText("Response received. Thank you.", { exact: true })
      ).toBeVisible()
      await expect.poll(responseCount).toBe(1)
      await visitor.reload()
      expect(responseCount()).toBe(1)
      const result = JSON.parse(
        sql(
          `select answers from public.organization_form_responses where version_id='${version}'`
        )
      )
      expect(result.map((answer: { value: string }) => answer.value)).toEqual([
        "Alex Example",
        "Afternoon",
      ])
    } finally {
      await browser.close()
      await server.close()
    }
  },
  180000
)
