import { grantApplicationMemberClient, qualifyGrantApplicationBudget, qualifyGrantApplicationPresentation } from "./fixtures/managed-grant-application"
import { exportManagedDocument, readManagedDocument, saveManagedDocument } from "@/features/workspace-ai/managed-document-actions"
import { updateRoadmapSection } from "@/lib/roadmap/mutations"
import { randomUUID } from "node:crypto"
import OpenAI from "openai"
import { expect, it, onTestFinished, vi } from "vitest"
import { readConversationHistoryTurn } from "@/features/workspace-ai/server/conversation-history"
import { loadResearchContext } from "@/features/workspace-ai/server/research-context"
import { createResearchDraft } from "@/features/workspace-ai/lib/research-draft"
import { accessWorkspaceResearchDraft } from "@/features/workspace-ai/research-draft-actions"
import { applyWorkspaceResearchAction } from "@/app/(dashboard)/my-organization/_lib/workspace-research-actions"
import { emptyParticleGraph } from "@/features/workspace-particles"
import {grantDocumentFixtureClient,grantDocumentAdminFixtureClient} from "./fixtures/managed-grant-document-profile"
import { notice as fixtureNotice } from "./fixtures/opportunity-match-fixtures"
import {
  worksheetFixtureOrg as org,
  worksheetFixtureSql as sql,
  worksheetFixtureSocket,
  worksheetSqlClient as client,
} from "./fixtures/managed-worksheet-http"
import {
  executeWorkspaceResearch,
  readResearchRun,
} from "@/features/workspace-ai/server/research-run"
import { managedNormalChatConfigurationHash } from "@/features/workspace-ai/server/managed-chat-session"
async function verifiedActor() {
  const url = new URL(process.env.GRANT19_TEST_AUTH!)
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.username || url.password)
    throw Error("Local signed test required")
  const result = await fetch(new URL("/user", url), {
    headers: { authorization: "Bearer " + process.env.GRANT19_TEST_MEMBER }, redirect: "error",
  })
  expect(result.status).toBe(200)
  const actor = await result.json()
  expect(actor.id).toBe(org)
  return actor.id
}
const mock = vi.hoisted(() => ({

  deployment: vi.fn(),
  sdk: vi.fn(),
  discover: vi.fn(),
}))
vi.mock("@/lib/auth/request-context", () => ({
  resolveAuthenticatedAppContext: async () => ({
    user: { id: await verifiedActor() },
    activeOrg: { orgId: org, role: "owner" },
    supabase: grantDocumentFixtureClient(),
  }),
}))
vi.mock("@/lib/organization/active-org", async (original) => ({
  ...(await original<object>()),
  resolveActiveOrganization: async () => ({ orgId: org, role: "owner" }),
}))
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: ({ actorId }: { actorId?: string } = {}) =>
    grantDocumentAdminFixtureClient(actorId ?? org),
}))
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => grantApplicationMemberClient(await verifiedActor()),
}))
vi.mock("@/features/workspace-ai/server/research-context", () => ({
  loadResearchContext: async (target: unknown) => ({
    user: { id: await verifiedActor() },
    activeOrg: { orgId: org, role: "owner" },
    canvasId: null,
    target,
    graph: JSON.parse(sql(`select state->'particleGraph' from public.organization_workspace_boards where org_id='${org}'`)),
    supabase: client(org, false),
  }),
}))
vi.mock("@/features/workspace-finance/server", async (original) => ({
  ...(await original<typeof import("@/features/workspace-finance/server")>()),
  discoverOfficialOpportunities: mock.discover,
}))
vi.mock(
  "@/features/workspace-ai/server/managed-chat-session",
  async (original) => ({
    ...(await original<
      typeof import("@/features/workspace-ai/server/managed-chat-session")
    >()),
    managedChatRequestDeployment: mock.deployment,
    loadManagedNormalChatClient: mock.sdk,
  })
)

it.skipIf(!worksheetFixtureSocket || !process.env.GRANT19_TEST_AUTH || !process.env.GRANT19_TEST_MEMBER)(
  "rechecks the signed member, source and canvas before committing a reviewed grants plan",
  async () => {
    mock.discover.mockClear()
    vi.stubEnv("WORKSPACE_AI_COMMUNICATION_DRAFTS", "1")
    vi.stubEnv("WORKSPACE_AI_DOCUMENT_OUTPUTS", "1")
    vi.stubEnv("NEXT_PUBLIC_WORKSPACE_AI_PRESENTATION", "1")
    vi.stubEnv("WORKSPACE_AI_MANAGED_FUNDING_ENABLED", "1")
    vi.stubEnv("WORKSPACE_AI_MANAGED_PUBLIC_GRANTS_ENABLED", "1")
    const sessionId = "sess_" + randomUUID(),
      first = "turn_" + randomUUID(),
      second = "turn_" + randomUUID(),
      callId = "call_" + randomUUID()
    const stage = {
      policyId: "3b64c5ca-8962-4bd4-8344-3f9bd453520e",
      providerProjectId: "proj_worksheet_offline",
      environment: "staging" as const,
    }
    const hash = managedNormalChatConfigurationHash(stage.providerProjectId, stage)
    const fee = {
      version: "managed-plain-chat-staging-v1",
      model: "gpt-6.1-sol",
      inputMicrodollarsPerMillion: 2_000_000,
      cachedMicrodollarsPerMillion: 100_000,
      outputMicrodollarsPerMillion: 10_000_000,
      microdollarsPerCredit: 2000,
    }
    mock.deployment.mockResolvedValue({
      selected: true,
      providerProjectId: stage.providerProjectId,
      questionsEnabled: false,
      nativeContextEnabled: false,
      fundingEnabled: true,
      configuration: {
        configurationHash: hash,
        generationEnabled: true,
        memberBillingEnabled: false,
        staging: stage,
        maximumProviderExposureMicrodollars: null,
        boundEvidence: null,
        maxCredits: 0,
        tariff: fee,
      },
    })
    const searchAction = { type: "function_call", name: "search_public_grants", arguments: {}, turn_id: first, call_id: callId }
    const pending = { id: sessionId, status: "requires_action", required_actions: [searchAction] }
    function events(turnId: string, initial: boolean) {
      const turn = { id: turnId, session_id: sessionId, subagent_id: null }
      const frames: Record<string, unknown>[] = []
      if (initial) frames.push({ type: "agent.session.created", event_id: "s", session: { id: sessionId } })
      frames.push({ type: "agent.session.turn.created", event_id: "t" + turnId, session_id: sessionId, turn_id: turnId, turn })
      if (initial) frames.push({ type: "agent.session.requires_action", event_id: "a", session: pending })
      frames.push({ type: "agent.session.turn.completed", event_id: "d" + turnId, session_id: sessionId, turn_id: turnId,
        turn: { ...turn, status: "completed", usage: null } })
      return new Response(frames.map(event => "data: " + JSON.stringify(event) + "\n\n").join("") + "data: [DONE]\n\n", {
        headers: { "content-type": "text/event-stream", "x-request-id": "req_" + turnId },
      })
    }
    let followupTurn = second
    mock.sdk.mockResolvedValue(
      new OpenAI({
        apiKey: "offline-fixture",
        project: stage.providerProjectId,
        baseURL: "https://api.openai.com/v1",
        maxRetries: 0,
        fetch: async (url, init) => {
          const path = new URL(String(url)).pathname,
            method = init?.method ?? "GET"
          if (method === "POST" && path.endsWith("/sessions"))
            return events(first, true)
          if (method === "GET" && path.endsWith("/events"))
            return events(followupTurn, false)
          if (method === "GET" && path.endsWith(sessionId))
            return Response.json(pending)
          if (method === "POST" && path.endsWith("/events"))
            return new Response(null, {
              status: 202,
              headers: { "x-request-id": "req_input" },
            })
          throw Error("Unrecognized local SDK request")
        },
      })
    )
    const beforeBoard = sql(`select state from public.organization_workspace_boards where org_id='${org}'`)
    sql(`update public.organization_workspace_boards set state=jsonb_set(state,'{particleGraph}','${JSON.stringify(emptyParticleGraph(org))}'::jsonb) where org_id='${org}'`)
    onTestFinished(() => {
      sql(`update public.organization_workspace_boards set state='${beforeBoard.replaceAll("'", "''")}'::jsonb where org_id='${org}'`)
      vi.unstubAllEnvs()
    })
    const now = new Date().toISOString()
    const notice = { ...fixtureNotice(), deadlineDate: null, deadlineDescription: "Rolling deadline", verifiedAt: now }
    const url = notice.originalUrl
    notice.evidence = ["title", "status", "deadlineDescription"].map(field => ({ field, path: field, url, verifiedAt: now }))
    mock.discover.mockResolvedValue({ observedAt: now, unavailable: 0, notices: [notice] })
    const target = {
      organizationId: org,
      mode: "new_objective" as const,
      canvasId: null,
      revision: 0,
    }
    const searchId = randomUUID(),
      planId = randomUUID()
    async function request(id: string, prompt: string, parentRunId?: string) {
      const response = await executeWorkspaceResearch(
        new Request("http://localhost/api/workspace-ai/research", {
          method: "POST",
          headers: {
            origin: "http://localhost",authorization:"Bearer "+process.env.GRANT19_TEST_MEMBER,
            "content-type": "application/json",
            "x-managed-only": "1",
          },
          body: JSON.stringify({
            id,
            prompt,
            target,
            skill: "research",
            ...(parentRunId ? { parentRunId } : {}),
            billingMode: "staging_allowance",
            maximumCredits: 0,
            tariffVersion: fee.version,
          }),
        }),
        undefined,
        undefined,
        async () => {
          throw Error("No Work change authorized")
        }
      )
      const body = await response.json()
      expect(response.status, JSON.stringify(body)).toBe(200)
      return body.run
    }
    expect(
      (await request(searchId, 'Search Grants.gov for "education"')).result
        .sources[0].href
    ).toBe(url)
    const context = await loadResearchContext(target, false)
    const source = { id: "web:grants-gov:" + notice.externalId, href: url, revision: notice.sourceRevision, checkedAt: now }
    const documentId = randomUUID()
    const docScope = { organizationId: org, canvasId: null, runId: documentId }
    const generated = await request(documentId, "Draft a grant plan using those Grants.gov notices.", searchId)
    expect(generated.result.sources).toEqual([expect.objectContaining(source)])
    expect(await saveManagedDocument(docScope)).toMatchObject({ document: { id: "chat-document-" + documentId } })
    const html = await exportManagedDocument(docScope)
    if ("error" in html) throw Error(html.error)
    expect(html.content).toContain(url)


    followupTurn = "turn_" + randomUUID()
    const emailId = randomUUID()
    const emailResult = await request(emailId, "Draft a fundraising email using those Grants.gov notices.", documentId)
    const email = JSON.parse(emailResult.result.summary)
    expect(email.kind).toBe("email_draft")
    expect(email.body).toContain("Rolling deadline")
    expect(email.body).toContain(url)
    const emailScope = { ...docScope, runId: emailId }
    expect(await saveManagedDocument(emailScope)).toMatchObject({ document: { title: email.subject } })
    expect(await exportManagedDocument(emailScope)).toHaveProperty("content", expect.stringContaining(url))
    followupTurn = "turn_" + randomUUID()
    const follow = await request(planId, "Create a canvas plan using those Grants.gov notices.", emailId)
    const history = await readConversationHistoryTurn(context, { id: planId, rootId: searchId, turn: 4, status: "succeeded", responseKind: "answer", createdAt: now })
    expect(history).toMatchObject({ responseKind: "proposal", sources: [expect.objectContaining(source)] })
    const reopened = await readResearchRun(planId, target)
    expect(reopened.result).toEqual(follow.result)
    const draft = createResearchDraft(reopened.result!)
    expect(await accessWorkspaceResearchDraft(planId, target, { revision: 0, editId: randomUUID(), draft, attempted: true })).toHaveProperty("checkpoint.attempted", true)
    const application = { runId: planId, organizationId: org, target, draft }
    const args = { p_run_id: planId, p_canvas_id: null, p_org_id: org, p_actor_id: org, p_expected_revision: null, p_expected_state: null, p_state: {}, p_expected_projection: null }
    expect(await client(org, false).rpc("commit_grant_canvas_plan", args)).toMatchObject({ error: { code: "42501" } })
    for (const wrong of [{ p_actor_id: randomUUID() }, { p_canvas_id: randomUUID() }])
      expect(await client(org, true).rpc("commit_grant_canvas_plan", { ...args, ...wrong })).toMatchObject({ error: { code: "42501" } })
    // Model a more recent explicit search with zero recorded notices using only
    // this run's metadata. A refresh must not silently reuse the earlier hit.
    const noHits = sql(`begin;
      update public.workspace_ai_runs set prompt='Search Grants.gov for "unmatched test terms"' where id='${planId}';
      set local role service_role; set local request.jwt.claim.role='service_role';
      set local request.headers='{"x-coach-house-actor-id":"${org}"}';
      do $case$ begin
        perform public.manage_workspace_ai_grant_plan('prepare','${planId}','${org}','${org}','{"canvasId":null}');
        raise exception 'An older selection leaked into the empty search';
      exception when serialization_failure then
        if sqlerrm <> 'No verified notices in selected search' then raise; end if;
      end $case$;
      rollback;
      select 'original restored';`)
    expect(noHits).toBe("original restored")
    // Expire the already opened source before Add. The public input and signed runs
    // were created by this test; restore that single receipt for the successful Add.
    const original = sql(`select receipt from public.workspace_ai_public_grants_evidence where run_id='${searchId}'`)
    sql(`update public.workspace_ai_public_grants_evidence set receipt=jsonb_set(receipt,'{evidence,observedAt}',to_jsonb((now()-interval '8 days')::text)) where run_id='${searchId}'`)
    try {
      expect(await applyWorkspaceResearchAction(application)).toMatchObject({ ok: false })
      expect(await client(org, true).rpc("commit_grant_canvas_plan", args)).toMatchObject({ error: { code: "40001" } })
      expect(sql(`select jsonb_array_length(state#>'{particleGraph,particles}') from public.organization_workspace_boards where org_id='${org}'`)).toBe("0")
    } finally {
      sql(`update public.workspace_ai_public_grants_evidence set receipt='${original.replaceAll("'", "''")}'::jsonb where run_id='${searchId}'`)
    }
    expect(await applyWorkspaceResearchAction(application)).toMatchObject({ ok: true })
    const saved = sql(`select n#>'{data,planning,proposals,0}' from public.organization_workspace_boards b,
      lateral jsonb_array_elements(b.state#>'{particleGraph,particles}') n where b.org_id='${org}' and n->>'type'='objective'`)
    expect(JSON.parse(saved)).toMatchObject({ researchRunId: planId, sources: [expect.objectContaining(source)] })
    // Save a member's independent note, then revise a different sentence.
    const sectionId = "chat-document-" + documentId
    async function edit(transform: (content: string) => string) {
      const { data: current } = await grantDocumentFixtureClient().from("organizations")
        .select("profile,updated_at").eq("user_id", org).maybeSingle()
      const section = current.profile.roadmap.sections.find((item: { id: string }) => item.id === sectionId)
      const revised = updateRoadmapSection(current.profile, sectionId, { content: transform(section.content) })
      expect(await grantDocumentAdminFixtureClient(org).rpc("commit_roadmap_profile", {
        p_org: org, p_expected_updated_at: current.updated_at, p_profile: revised.nextProfile,
        p_support: false, p_require_storage: true,
      })).toMatchObject({ data: true, error: null })
    }
    await edit(content => content + "<p>Board review on Thursday.</p>")
    await edit(content => {
      expect(content).toContain("Assign a lead to each notice.")
      return content.replace("Assign a lead to each notice.", "Ask Finance to assign a reviewer.")
    })
    expect(await readManagedDocument(docScope)).toMatchObject({ document: { id: sectionId } })
    const edited = await exportManagedDocument(docScope)
    if ("error" in edited) throw Error(edited.error)
    for (const retained of [url, "Board review on Thursday.", "Ask Finance to assign a reviewer."]) expect(edited.content).toContain(retained)
    const deck = await exportManagedDocument(docScope, "pptx")
    if ("error" in deck) throw Error(deck.error)
    expect(deck.slides.flatMap(slide => slide.lines).join("").replace(/\s+/g, "")).toContain(url.replace(/\s+/g, ""))
    expect(deck.bytes.byteLength).toBeGreaterThan(0)
    if (process.env.GRANT_PDF_STORAGE_ORIGIN) {
      const budget = await qualifyGrantApplicationBudget(planId, notice)
      await qualifyGrantApplicationPresentation(budget, docScope, deck.provenance.sourceRevision)
    }

  }, 60000
)
