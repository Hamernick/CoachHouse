import { MANAGED_CANCELLATION_REQUALIFICATION_LIMITS, type ManagedCancellationRequalificationAuthorization, MANAGED_DOCUMENTED_QUALIFICATION_LIMITS, type ManagedDocumentedQualificationAuthorization, type ManagedAccountingCommand } from "../../src/features/ai-credits/accounting"
import { spawn } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import OpenAI from "openai"
import { createManagedQualificationTransport, createManagedEvaluationHarness, createManagedEvaluationLedger, managedUsageObservation } from "../../src/features/workspace-ai/server/managed-boundary"
import { managedCancellationRequalification, managedDocumentedQualification, managedEvaluationRequest, managedEvaluation, managedEvaluationPolicy } from "../../src/features/workspace-ai/server/managed-evaluation"
import type { ManagedSessionScope } from "../../src/features/workspace-ai/managed-types"

vi.mock("server-only", () => ({}))
const bridge = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: (options: { actorId: string }) => ({
  rpc: (name: string, args: unknown) => bridge.rpc(name, args, options.actorId),
}) }))

const scope: ManagedSessionScope = {
  organizationId: "11111111-1111-4111-8111-111111111111", actorId: "22222222-2222-4222-8222-222222222222",
  conversationId: "33333333-3333-4333-8333-333333333333", runId: "44444444-4444-4444-8444-444444444444",
  configurationVersion: managedEvaluation.version, accessRevision: "access-1",
}
const tariff = { model: "gpt-6.1-sol", version: "synthetic-v1", inputMicrodollarsPerMillion: 1_000_000,
  cachedMicrodollarsPerMillion: 0, outputMicrodollarsPerMillion: 2_000_000, microdollarsPerCredit: 10 }
const quote = (value: unknown) => `'${String(value).replaceAll("'", "''")}'`
const pending = { type: "function_call", turn_id: "turn_1", call_id: "call_1", name: "coach_house_synthetic_probe", arguments: { fixture: "m1a-fixed-probe-v1" } }
const syntheticOutput = JSON.stringify({ fixture: "m1a-fixed-probe-v1", value: "synthetic-ok" })
const receiptPath = process.env.P02_MANAGED_DATABASE_RECEIPT

/** Opt-in native proof only. No URL, ambient PG settings, default database,
 * migration replay, reset, cleanup, or network provider is permitted. The owner
 * must first hand off this exact fresh disposable DB with the pinned migration. */
function nativeDatabase() {
  if (!receiptPath) throw new Error("Explicit disposable database custody receipt required")
  const receipt = JSON.parse(readFileSync(receiptPath, "utf8"))
  const { connection: c } = receipt
  if (receipt.pin !== "1b2536fb57abc3b9e4317a35fdb9ef86ce96ac54" ||
    c.database !== "workspace_sharing_fixture_p02_managed_20261114" || c.user !== "postgres" ||
    !c.socket.startsWith("/private/tmp/") || !/^\d+$/.test(c.port)) throw new Error("Unexpected database custody")
  const guard = `do $$ begin
    if current_database() <> 'workspace_sharing_fixture_p02_managed_20261114'
      or current_setting('coach_house.fixture',true) is distinct from 'p02-managed-20261114'
      or current_setting('data_directory') <> ${quote(receipt.after.data)} or inet_server_addr() is not null
      or (select md5(prosrc) from pg_proc where oid='public.managed_workspace_ai_accounting(text,uuid,uuid,uuid,jsonb)'::regprocedure)
        <> '03c42a873aed455c5e4516c019d0ccf2' then raise exception 'Wrong disposable database or RPC'; end if;
    end $$;`
  async function sql(body: string, commit = true): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(join(c.bin, "psql"), ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-h", c.socket,
        "-p", c.port, "-U", c.user, "-d", c.database], { env: { PATH: process.env.PATH, NODE_ENV: "test", LANG: "C", PGCONNECT_TIMEOUT: "3" } })
      let out = "", error = ""
      child.stdout.on("data", chunk => { out += chunk }); child.stderr.on("data", chunk => { error += chunk })
      child.on("error", reject)
      child.on("close", code => code === 0 ? resolve(out.trim()) : reject(new Error(error.trim())))
      child.stdin.end(`begin;\n${guard}\n${body}\n${commit ? "commit" : "rollback"};\n`)
    })
  }
  return { sql, async read() {
    return JSON.parse(await sql(`select jsonb_build_object('run',to_jsonb(r),'policyEnabled',p.enabled,
      'lots',(select count(*) from public.ai_credit_lots),'reservations',(select count(*) from public.ai_credit_reservations),
      'entries',(select count(*) from public.ai_credit_entries)) from public.workspace_ai_runs r cross join public.ai_credit_policy p
      where r.id=${quote(scope.runId)}::uuid;`))
  } }
}

function qualificationTransportFixture(cancellation = false) {
  const next = { ...scope, configurationVersion: cancellation ? managedCancellationRequalification.version : managedDocumentedQualification.version }
  const reference = { runId: "prior", authorizationId: "prior-auth", configurationHash: "prior-hash" }
  let authorization: ManagedDocumentedQualificationAuthorization | ManagedCancellationRequalificationAuthorization = { mode: "synthetic_documented_qualification_once", id: "approval",
    approvalReference: "paid", providerProjectId: "proj_fixture", deadlineAt: Date.now() + 360000, evaluationId: next.runId,
    organizationId: next.organizationId, actorId: next.actorId, configurationHash: managedDocumentedQualification.configurationHash,
    model: "gpt-6.1-sol", tariff, scope: { conversationId: next.conversationId, configurationVersion: next.configurationVersion, accessRevision: next.accessRevision },
    unknownExpenseAccepted: true, absentSessionThresholdAccepted: true, sessionSpendThresholdCents: null, maximumExposureMicrodollars: null,
    boundEvidence: null, accountQualified: true, processingQualified: true, limits: MANAGED_DOCUMENTED_QUALIFICATION_LIMITS,
    retainedRuns: { original: reference, diagnostic: { ...reference, runId: "diagnostic", authorizationId: "diagnostic-auth" },
      documentedCreate: { ...reference, runId: "documented", authorizationId: "documented-auth", providerSessionId: "sess_previous" },
      acceptedAggregateUnknownExposure: true, acceptedPotentialConcurrentExpense: true } }
  if (cancellation) authorization = { ...authorization, mode: "synthetic_cancellation_requalification_once",
    configurationHash: managedCancellationRequalification.configurationHash, limits: MANAGED_CANCELLATION_REQUALIFICATION_LIMITS,
    retainedRuns: { original: { ...reference, wholeRowSha256: "a".repeat(64) },
      diagnostic: { ...reference, runId: "diagnostic", authorizationId: "diagnostic-auth", wholeRowSha256: "b".repeat(64) },
      documentedCreate: { ...reference, runId: "documented", authorizationId: "documented-auth", providerSessionId: "sess_previous", wholeRowSha256: "c".repeat(64) },
      fullQualification: { ...reference, runId: "full", authorizationId: "full-auth", providerSessionId: "sess_prior_full", wholeRowSha256: "d".repeat(64) },
      acceptedAggregateUnknownExposure: true, acceptedPotentialConcurrentExpense: true } }
  let sessionId: string | null = null, admissionOpen = true, ticketAllowed = true
  const accounting = vi.fn(async (command: ManagedAccountingCommand) => command.action === "read_claim"
    ? { retrieve: ticketAllowed, sequence: 1 } : { binding: { ...next, configurationHash: authorization.configurationHash, sessionId },
      authorization: { ...authorization, deadlineAt: new Date(authorization.deadlineAt).toISOString() }, admissionOpen, attempts: [] })
  const guard = createManagedQualificationTransport({ scope: next, configurationHash: authorization.configurationHash, tariff, authorization, accounting })
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response("{}", { headers: { "content-type": "application/json" } }))
  const guarded = guard.wrapFetch(fetch)
  const send = (suffix: string, method = "GET", body?: unknown) => guarded(`https://api.openai.com/v1/agents/sessions${suffix}`, {
    method, headers: { "openai-project": authorization.providerProjectId, "openai-beta": "agents=v1" }, ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const binding = { actorId: next.actorId, organizationId: next.organizationId, conversationId: next.conversationId,
    configurationVersion: next.configurationVersion, accessRevision: next.accessRevision, providerSessionId: null }
  return { guard, fetch, send, accounting, authorization, request: managedEvaluationRequest(binding, { binding, accessAllowed: true }),
    bind: () => { sessionId = "sess_1" }, closeAdmission: () => { admissionOpen = false }, denyTicket: () => { ticketAllowed = false } }
}

describe("managed durable application boundary", () => {
  it("limits cancellation qualification to ten HTTP slots with no content or tool requests", async () => {
    const f = qualificationTransportFixture(true)
    await f.send("", "POST", f.request); f.bind()
    for (const route of ["/sess_1", "/sess_1/items?limit=100&order=asc"])
      await expect(f.send(route)).rejects.toThrow("ceiling")
    for (const type of ["agent.session.input.message", "agent.session.input.tool_result"])
      await expect(f.send("/sess_1/events", "POST", { events: [{ type }] })).rejects.toThrow("ceiling")
    await f.send("/sess_1/events"); await f.send("/sess_1/turns?limit=2&order=asc")
    for (let n = 0; n < 6; n++) await f.send("/sess_1/turns/turn_1")
    expect(f.guard.counts().total).toBe(9)
    await expect(f.send("/sess_1/turns/turn_1")).rejects.toThrow("ceiling")
    f.closeAdmission(); f.authorization.deadlineAt = Date.now() - 1
    await f.send("/sess_1/events", "POST", { events: [{ type: "agent.session.input.cancel" }] })
    expect(f.guard.counts().total).toBe(10)
    expect(f.accounting.mock.calls.filter(([c]) => c.action === "read_claim")).toHaveLength(2)
    await expect(f.send("/sess_1/events", "POST", { events: [{ type: "agent.session.input.cancel" }] })).rejects.toThrow("ceiling")
  })
  it("enforces all41 qualification HTTP slots with durable reads and a reserved stop", async () => {
    const f = qualificationTransportFixture()
    await f.send("", "POST", f.request); f.bind()
    for (const type of ["agent.session.input.message", "agent.session.input.message", "agent.session.input.tool_result"])
      await f.send("/sess_1/events", "POST", { events: [{ type }] })
    for (const [route, count] of [["/events", 4], ["/turns?limit=4&order=asc", 3], ["", 6], ["/items?limit=100&order=asc", 5]] as const)
      for (let i = 0; i < count; i++) await f.send(`/sess_1${route}`)
    for (let turn = 0; turn < 3; turn++) for (let i = 0; i < 6; i++) await f.send(`/sess_1/turns/turn_${turn}`)
    expect(f.guard.counts().total).toBe(40)
    await expect(f.send("/sess_1")).rejects.toThrow("ceiling")
    expect(f.accounting.mock.calls.filter(([c]) => c.action === "read_claim")).toHaveLength(18)
    f.closeAdmission(); f.authorization.deadlineAt = Date.now() - 1
    await f.send("/sess_1/events", "POST", { events: [{ type: "agent.session.input.cancel" }] })
    expect(f.fetch).toHaveBeenCalledTimes(41)
    expect(f.fetch.mock.calls.every(([, options]) => options?.redirect === "error")).toBe(true)
    await expect(f.send("/sess_1/events", "POST", { events: [{ type: "agent.session.input.cancel" }] })).rejects.toThrow("ceiling")
  })
  it.each(["/other_session", "/sess_1/items?limit=100&order=asc&after=cursor", "/sess_1/turns?limit=100", "/sess_1/unknown"])(
    "rejects qualification foreign routes and pagination before HTTP: %s", async route => {
      const f = qualificationTransportFixture(); f.bind()
      await expect(f.send(route)).rejects.toThrow()
      expect(f.fetch).not.toHaveBeenCalled(); expect(f.accounting.mock.calls.some(([c]) => c.action === "read_claim")).toBe(false)
    })
  it("denies qualification deletes and retains a consumed read slot when SQL denies its ticket", async () => {
    const f = qualificationTransportFixture(); f.bind()
    await expect(f.send("/sess_1", "DELETE")).rejects.toThrow()
    f.denyTicket()
    await expect(f.send("/sess_1")).rejects.toThrow("ticket denied")
    expect(f.guard.counts().session).toBe(1); expect(f.fetch).not.toHaveBeenCalled()
  })
  it.each(["provenBound", "wrongException", "newModeSpoof", "unknownMode", "hybridControls"])(
    "preserves ordinary finite-bound readback and rejects mode confusion: %s", async variant => {
      const deadlineAt = Date.now() + 60_000
      const authorization: Record<string, unknown> = { mode: "proven_bound", id: "finite-approval",
        approvalReference: null, providerProjectId: null, deadlineAt: new Date(deadlineAt).toISOString() }
      if (variant === "wrongException") Object.assign(authorization, { approvalReference: "paid", providerProjectId: "proj_fixture" })
      if (variant === "newModeSpoof") authorization.mode = "synthetic_documented_create_once"
      if (variant === "unknownMode") authorization.mode = "unrecognized_mode"
      if (variant === "hybridControls") Object.assign(authorization, { sessionSpendThresholdCents: null, absentSessionThresholdAccepted: true })
      const accounting = vi.fn(async () => ({ binding: { ...scope, configurationHash: "hash", sessionId: "sess_1" },
        admissionOpen: true, authorization, attempts: [] }))
      const fetch = vi.fn(async (url: RequestInfo | URL) => new Response(JSON.stringify(String(url).includes("/items")
        ? { data: [], has_more: false } : { id: "sess_1", required_actions: [], status: "idle" }), { headers: { "content-type": "application/json" } }))
      const harness = createManagedEvaluationHarness({ scope, configurationHash: "hash", tariff, accounting,
        client: new OpenAI({ apiKey: "offline", project: "proj_fixture", maxRetries: 0, fetch }),
        ...(variant === "wrongException" ? { exception: { id: "finite-approval", approvalReference: "paid", providerProjectId: "proj_fixture", deadlineAt } } : {}) })
      if (variant === "provenBound") {
        expect((await harness.readMetadata()).authorization).toMatchObject({ mode: "proven_bound", approvalReference: null, providerProjectId: null })
        expect(await harness.retrieve(scope)).toMatchObject({ session: { id: "sess_1" }, items: [], hasMore: false })
        expect(fetch).toHaveBeenCalledTimes(2)
      } else {
        await expect(harness.retrieve(scope)).rejects.toThrow()
        expect(fetch).not.toHaveBeenCalled()
      }
    })
  it.each(["valid", "missingThreshold", "missingAbsence", "missingPair", "aggregateDenied", "extraPredecessor"])(
    "validates documented readback controls without dropping them: %s", async variant => {
      const pair = { original: { runId: "old", authorizationId: "old-approval", configurationHash: "old-hash" },
        diagnostic: { runId: "diagnostic", authorizationId: "diagnostic-approval", configurationHash: "old-hash" },
        acceptedAggregateUnknownExposure: true }
      const authorization: Record<string, unknown> = { mode: "synthetic_documented_create_once", id: "new", approvalReference: "paid",
        providerProjectId: "proj_fixture", deadlineAt: "2026-11-15T00:00:00Z", sessionSpendThresholdCents: null,
        absentSessionThresholdAccepted: true, retainedPair: pair }
      if (variant === "missingThreshold") delete authorization.sessionSpendThresholdCents
      if (variant === "missingAbsence") delete authorization.absentSessionThresholdAccepted
      if (variant === "missingPair") delete authorization.retainedPair
      if (variant === "aggregateDenied") pair.acceptedAggregateUnknownExposure = false
      if (variant === "extraPredecessor") Object.assign(pair, { third: pair.original })
      const accounting = vi.fn(async () => ({ binding: { ...scope, configurationHash: "hash", sessionId: null }, authorization }))
      const ledger = createManagedEvaluationLedger({ scope, configurationHash: "hash", tariff }, accounting)
      if (variant === "valid") expect(await ledger.read(true)).toMatchObject({ authorization })
      else await expect(ledger.read(true)).rejects.toThrow()
    })
  it("reads injected local metadata without losing original timestamps or falling back to ambient RPC", async () => {
    const original = "2026-11-14T00:00:00.123456+00:00"
    const accounting = vi.fn(async () => ({ binding: { ...scope, configurationHash: "hash", sessionId: "sess_1" }, admissionOpen: false,
      authorization: { mode: "synthetic_one_test_exception", id: "approval", approvalReference: "paid", providerProjectId: "proj_fixture", deadlineAt: original },
      attempts: [{ attemptId: "attempt", kind: "start", payloadHash: "hash", startedAt: original, turnId: "turn_1", outcome: "running", privateContent: "excluded" }] }))
    const ledger = createManagedEvaluationLedger({ scope, configurationHash: "hash", tariff }, accounting)
    expect(await ledger.read(true)).toMatchObject({ authorization: { providerProjectId: "proj_fixture" }, attempts: [{ startedAt: original }] })
    expect(JSON.stringify(await ledger.read(true))).not.toContain("excluded")
    expect(accounting).toHaveBeenCalledWith(expect.objectContaining({ action: "read_stop" }))
  })
  it("checks actual SDK project against durable approval before any provider operation", async () => {
    const fetch = vi.fn(), deadlineAt = Date.now() + 60_000
    const accounting = vi.fn(async () => ({ binding: { ...scope, configurationHash: "hash", sessionId: "sess_1" }, admissionOpen: true,
      authorization: { mode: "synthetic_one_test_exception", id: "approval", approvalReference: "paid", providerProjectId: "proj_expected", deadlineAt: new Date(deadlineAt).toISOString() }, attempts: [] }))
    const harness = createManagedEvaluationHarness({ scope, configurationHash: "hash", tariff, accounting,
      client: new OpenAI({ apiKey: "offline", project: "proj_wrong", fetch }),
      exception: { id: "approval", approvalReference: "paid", providerProjectId: "proj_expected", deadlineAt } })
    await expect(harness.retrieve(scope)).rejects.toThrow("project or exception")
    expect(fetch).not.toHaveBeenCalled()
  })
  it("normalizes only root-turn accounting metadata and preserves unknown usage", () => {
    const result = managedUsageObservation({ operationId: scope.runId, sequence: 2, model: tariff.model, tariffVersion: tariff.version },
      { sessionId: "sess_1", turnId: "turn_1", retrievedAt: "2026-11-14T00:00:00Z", status: "cancelled", usage: null, certainty: "unknown" })
    expect(result).toMatchObject({ outcome: "canceled", scope: "root_turn", usage: null, sequence: 2 })
    expect(Object.keys(result).sort()).toEqual(["model", "operationId", "outcome", "provider", "retrievedAt", "scope", "sequence", "sessionId", "tariffVersion", "turnId", "usage"])
  })

  it.skipIf(!receiptPath)("uses the actual service-role RPC for single dispatch, recovery, revocation and retained liability", async () => {
    const db = nativeDatabase()
    expect(JSON.parse(await db.sql(`select jsonb_build_object('runs',(select count(*) from public.workspace_ai_runs),
      'authorizationNull',managed_evaluation_authorization is null) from public.ai_credit_policy;`)))
      .toEqual({ runs: 0, authorizationNull: true })

    if (process.env.P02_MANAGED_REUSE_SEED !== "1") {
    // Exercise the affected legacy contracts before adding separate valid UUID
    // fixtures. Each group rolls back; the originals are never edited.
    const legacy = readFileSync("supabase/tests/workspace-ai.assertions.sql", "utf8")
    const recovery = readFileSync("supabase/tests/workspace-ai-recovery.assertions.sql", "utf8")
      .replace(/^begin;\s*/, "").replace(/rollback;\s*$/, "")
    // Same synthetic prerequisite as workspace-ai.test.mjs; defaults otherwise
    // remain disabled/unfunded. This setting also rolls back with the assertions.
    const legacyLog = await db.sql(`update public.ai_credit_policy set org_daily_provider_microdollars=10000000;\n${legacy}\nreset role;\n${recovery}`, false)
    writeFileSync(".tmp/p02-managed/native-legacy-rollback.log", legacyLog)
    const managed = readFileSync("supabase/tests/workspace-ai-managed-accounting.test.sql", "utf8")
      .replaceAll("workspace_sharing_fixture_p09_managed_20261114", "workspace_sharing_fixture_p02_managed_20261114")
      .replaceAll("p09-managed-20261114", "p02-managed-20261114")
      .replace(/^begin;$/m, "").replace(/rollback;\s*$/, "")
    writeFileSync(".tmp/p02-managed/native-managed-rollback.log", await db.sql(managed, false))
    expect(await db.sql("select count(*) from public.workspace_ai_runs;")).toBe("0")

    await db.sql(`insert into auth.users(id) values (${quote(scope.organizationId)}),(${quote(scope.actorId)});
      insert into public.profiles(id) values (${quote(scope.organizationId)}),(${quote(scope.actorId)});
      insert into public.organizations(user_id) values (${quote(scope.organizationId)});
      insert into public.organization_memberships(org_id,member_id,role) values (${quote(scope.organizationId)},${quote(scope.actorId)},'staff');
      insert into public.ai_credit_wallets(org_id,enabled) values (${quote(scope.organizationId)},true);`)
    } else {
      // Explicit recovery of a setup-only interruption. No ledger/policy reset,
      // fixture overwrite or automatic rerun of already proven SQL assertions.
      expect(JSON.parse(await db.sql(`select jsonb_build_object(
        'users',(select count(*) from auth.users where id in (${quote(scope.organizationId)},${quote(scope.actorId)})),
        'profiles',(select count(*) from public.profiles where id in (${quote(scope.organizationId)},${quote(scope.actorId)})),
        'membership',(select role from public.organization_memberships where org_id=${quote(scope.organizationId)} and member_id=${quote(scope.actorId)}),
        'wallet',(select enabled from public.ai_credit_wallets where org_id=${quote(scope.organizationId)}));`)))
        .toEqual({ users: 2, profiles: 2, membership: "staff", wallet: true })
    }

    const rpcReceipts: { action: string; payload: Record<string, unknown>; result: Record<string, unknown> }[] = []
    bridge.rpc.mockImplementation(async (name, args, actorId) => {
      expect(name).toBe("managed_workspace_ai_accounting")
      expect(actorId).toBe(scope.actorId)
      try {
        const data = JSON.parse(await db.sql(`do $$ begin
          perform set_config('request.jwt.claim.role','service_role',true);
          perform set_config('request.headers',${quote(JSON.stringify({ "x-coach-house-actor-id": actorId }))},true); end $$;
          set local role service_role;
          select public.managed_workspace_ai_accounting(${quote(args.p_action)},${quote(args.p_id)}::uuid,
            ${quote(args.p_org_id)}::uuid,${quote(args.p_actor_id)}::uuid,${quote(JSON.stringify(args.p_payload))}::jsonb);`))
        rpcReceipts.push({ action: args.p_action, payload: args.p_payload, result: data })
        return { data, error: null }
      } catch (error) { return { data: null, error: { message: String(error) } } }
    })
    const requests: { url: string; method: string; body: Record<string, unknown> | null }[] = []
    let loseContinuation = false
    let turnId = "turn_1", turnStatus = "in_progress", tokenUsage: unknown = null
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json", "x-request-id": "req_fixture" } })
    const client = new OpenAI({ apiKey: "offline-fixture-key", maxRetries: 0, fetch: async (url, init) => {
      const request = { url: String(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null }
      requests.push(request)
      if (request.url.includes("/turns/")) return json({ id: turnId, session_id: "sess_1", status: turnStatus, subagent_id: null, usage: tokenUsage,
        error: { message: "private provider error must not escape accounting" } })
      if (request.url.includes("/items")) return json({ data: [{ id: "item_1", type: "message", text: "synthetic-ok" }], has_more: false })
      if (request.url.endsWith("/events") && request.method === "GET") return new Response('data: {"type":"agent.session.idle","session":{"id":"sess_1"}}\n\n', { headers: { "content-type": "text/event-stream" } })
      if (request.url.endsWith("/events") && request.method === "POST") {
        if (loseContinuation) { loseContinuation = false; throw new Error("Lost after acceptance") }
        return new Response(null, { status: 202, headers: { "x-request-id": "req_fixture" } })
      }
      return json({ id: "sess_1", required_actions: [pending], status: "requires_action" })
    } })
    const binding = { actorId: scope.actorId, organizationId: scope.organizationId, conversationId: scope.conversationId,
      configurationVersion: scope.configurationVersion, accessRevision: scope.accessRevision, providerSessionId: null }
    const configurationHash = managedEvaluationPolicy(binding, { binding, accessAllowed: true }, Date.now()).configurationHash
    const harness = createManagedEvaluationHarness({ scope, configurationHash, tariff, client })
    await expect(harness.start(scope, "start-1")).rejects.toThrow("not authorized or bounded")
    expect(requests).toHaveLength(0)
    const authorization = { id: "offline-native-only", configurationHash,
      scope: { conversationId: scope.conversationId, configurationVersion: scope.configurationVersion, accessRevision: scope.accessRevision },
      model: tariff.model, authorizedMicrodollars: 100, maximumExposureMicrodollars: 100,
      boundEvidence: "mock-provider-fixture-only-not-provider-permission", accountQualified: true, processingQualified: true,
      deadlineAt: new Date(Date.now() + 300_000).toISOString() }
    await db.sql(`update public.ai_credit_policy set enabled=true,org_daily_provider_microdollars=1000000,
      managed_evaluation_authorization=${quote(JSON.stringify(authorization))}::jsonb;`)

    const starts = await Promise.allSettled([harness.start(scope, "start-1"), harness.start(scope, "start-1")])
    expect(starts.filter(result => result.status === "fulfilled")).toHaveLength(1)
    expect(requests).toHaveLength(1)
    await harness.bindTurn("start-1", "turn_1")
    await harness.answerFunction(scope, "function-1", pending)
    await expect(harness.answerFunction(scope, "function-1", pending)).rejects.toThrow("already claimed or denied")
    expect(requests.filter(r => r.method === "POST")).toHaveLength(2)
    expect((await db.read()).run.usage.managed.functions["function-1"].output).toBe(syntheticOutput)
    expect(await harness.observeUsage("start-1", "turn_1", "obs-null")).toMatchObject({ retrieved: true, snapshot: { usage: null } })
    turnStatus = "completed"
    tokenUsage = { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 5 }
    await harness.observeUsage("start-1", "turn_1", "obs-complete")
    expect((await db.read()).run.usage.managed.estimatedMicrodollars).toBe(20)

    const firstStream = await harness.subscribe(scope)
    loseContinuation = true
    await expect(harness.continue(scope, "message-2", "same-session-follow-up")).rejects.toThrow()
    firstStream.controller.abort()
    const postCount = requests.filter(r => r.method === "POST").length
    await expect(harness.continue(scope, "message-2", "same-session-follow-up")).rejects.toThrow("already claimed or denied")
    expect(requests.filter(r => r.method === "POST")).toHaveLength(postCount)
    const recoveredStream = await harness.subscribe(scope)
    expect((await harness.retrieve(scope)).items[0].id).toBe("item_1")
    recoveredStream.controller.abort()
    expect((await db.read()).run.usage.managed.attempts["message-2"].transport.state).toBe("unknown")
    turnId = "turn_2"
    await harness.bindTurn("message-2", turnId)
    await harness.observeUsage("message-2", turnId, "obs-recovered")

    await harness.continue(scope, "message-3", "cancellation")
    turnId = "turn_3"; turnStatus = "in_progress"; tokenUsage = null
    await harness.bindTurn("message-3", turnId)
    await harness.cancel(scope, "cancel-1")
    const canceledPosts = requests.filter(r => r.method === "POST").length
    await expect(harness.cancel(scope, "cancel-1")).rejects.toThrow("already claimed or denied")
    expect(requests.filter(r => r.method === "POST")).toHaveLength(canceledPosts)
    expect((await db.read()).run.usage.managed.attempts["message-3"].outcome).toBe("running")

    await db.sql(`delete from public.organization_memberships where org_id=${quote(scope.organizationId)} and member_id=${quote(scope.actorId)};`)
    const beforeDenied = requests.length
    await expect(harness.retrieve(scope)).rejects.toThrow("access denied")
    await expect(harness.continue(scope, "message-4", "same-session-follow-up")).rejects.toThrow("access denied")
    await expect(harness.observeUsage("message-3", "foreign-turn", "foreign-obs")).rejects.toThrow("provider identity conflict")
    expect(requests).toHaveLength(beforeDenied)
    const late = await harness.observeUsage("message-3", turnId, "obs-revoked-running")
    expect(late).toMatchObject({ retrieved: true, snapshot: { status: "in_progress", usage: null } })
    expect(JSON.stringify(late)).not.toContain("private provider error")
    const ticket = rpcReceipts.find(r => r.action === "retrieve" && r.payload.observationId === "obs-revoked-running")!
    expect(ticket.result).toMatchObject({ retrieve: true, retainExposure: true })
    expect(Number(ticket.result.sequence)).toBeGreaterThan(0)
    const countBeforeReplay = requests.length
    expect(await harness.observeUsage("message-3", turnId, "obs-revoked-running")).toEqual({ retrieved: false })
    expect(requests).toHaveLength(countBeforeReplay)

    turnStatus = "cancelled"
    tokenUsage = { input_tokens: 10, input_tokens_details: { cached_tokens: 0, private_content: "private usage sentinel" },
      output_tokens: 100, private_content: "private usage sentinel" }
    const terminal = await harness.observeUsage("message-3", turnId, "obs-revoked-terminal")
    expect(JSON.stringify(terminal)).not.toContain("private usage sentinel")
    tokenUsage = { input_tokens: 1, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1 }
    await harness.observeUsage("message-3", turnId, "obs-revoked-revised")
    writeFileSync(".tmp/p02-managed/native-boundary-transport.json", JSON.stringify({ fixtureOnly: true, providerCalls: 0,
      issuedLateUsageTicket: ticket.result, httpRequests: requests.map(({ url, method }) => ({ url, method })),
      rpcActions: rpcReceipts.map(r => ({ action: r.action, attemptId: r.payload.attemptId, observationId: r.payload.observationId,
        dispatch: r.result.dispatch, retrieve: r.result.retrieve, sequence: r.result.sequence })) }, null, 2))
    expect(requests.filter(r => r.url.endsWith("/agents/sessions") && r.method === "POST")).toHaveLength(1)
  }, 60_000)

  it.skipIf(!receiptPath)("independently reads completed liability and revocation evidence without dispatch or resetting it", async () => {
    const db = nativeDatabase()
    const independent = await db.read()
    // Unsettled customer charge is NULL, never invented zero settlement. The
    // explicit managed member charge and the actual ledger entries remain zero.
    expect(independent).toMatchObject({ policyEnabled: false, lots: 0, reservations: 0, entries: 0,
      run: { provider_response_id: "sess_1", charged_credits: null, provider_microdollars: 250, provider_cost_state: "unconfirmed",
        status: "reconciling", settled_at: null, usage: { managed: { estimatedMicrodollars: 43, memberChargeCredits: 0 } } } })
    const saved = independent.run.usage.managed
    expect(Object.keys(saved.attempts)).toHaveLength(3)
    expect(Object.keys(saved.functions)).toHaveLength(1)
    expect(Object.keys(saved.cancellations)).toHaveLength(1)
    expect(saved.functions["function-1"].output).toBe(syntheticOutput)
    expect(saved.attempts["message-2"].transport.state).toBe("unknown")
    expect(saved.attempts["message-3"].outcome).toBe("canceled")
    const ticket = saved.tickets["obs-revoked-running"]
    expect(ticket.sequence).toBeGreaterThan(0)
    expect(ticket.observation).toMatchObject({ scope: "root_turn", outcome: "running", usage: null })
    expect(Date.parse(ticket.observation.retrievedAt) - Date.parse(saved.attempts["message-3"].retrievalStartedAt)).toBeLessThan(60_000)
    expect(saved.tickets["foreign-obs"]).toBeUndefined()
    expect(JSON.stringify(independent)).not.toContain("private usage sentinel")
    expect(await db.sql(`select count(*) from public.organization_memberships where org_id=${quote(scope.organizationId)}
      and member_id=${quote(scope.actorId)};`)).toBe("0")
    writeFileSync(".tmp/p02-managed/native-boundary-proof.json", JSON.stringify({ fixtureOnly: true, providerCalls: 0, independent }, null, 2))
  })
})
