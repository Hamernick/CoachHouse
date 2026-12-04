import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const migration = name => readFileSync(`supabase/migrations/${name}.sql`, "utf8")

function section(source, start, end) {
  const from = source.indexOf(start)
  const to = source.indexOf(end, from + 1)
  assert.ok(from >= 0 && to > from, `Missing prerequisite ${start}`)
  return source.slice(from, to)
}

function installBoundedResponses(sql) {
  // This dedicated fixture extends the canonical isolated commercial ledger.
  // Install the real current admission and canvas functions, with synthetic
  // actors and scoped schema prerequisites for those functions.
  const source = migration("20261107120000_workspace_source_audiences")
  const canvas = migration("20261107180000_workspace_canvas_isolation")
  const origins = migration("20261106130000_workspace_particle_origin_readers")
  sql(`alter table public.organization_memberships add column if not exists created_at timestamptz default now() not null;
    create table public.platform_staff_members(user_id uuid primary key, access_level text not null);`)
  sql(section(source, "create table public.workspace_source_audiences", "create table public.project_folder_workspace_grants"))
  sql(section(origins, "create function public.can_read_workspace_particle_origins", "do $$"))
  sql(section(canvas, "alter table public.workspace_source_audiences", "create function public.project_workspace_canvas_audience"))
  sql(migration("20261102220000_organization_closure_ai_admission"))
  sql(section(migration("20261107200000_workspace_chat_canvas_authority"), "create function public.assert_workspace_chat_canvas", "-- Preserve existing"))
  sql(migration("20261107230000_workspace_ai_dispatch_canvas"))
  sql(migration("20261107230100_workspace_ai_reservation_replay_scope"))
  sql(migration("20261124190000_bounded_responses_chat"))
  sql(migration("20261201180000_bounded_responses_gpt54mini"))
}

const ids = (kind, n) => `b7${kind}0000-0000-4000-8000-${String(n).padStart(12, "0")}`
const actor = n => ids("a1", n)
const session = actorId => `set local request.jwt.claim.role='service_role';set local request.jwt.claims='{"role":"service_role"}';
  set local request.headers='${actorId ? JSON.stringify({ "x-coach-house-actor-id": actorId }) : "{}"}';set local role service_role;`

function seedBoundedResponsesWallets(sql, wallets) {
  sql(`insert into public.ai_credit_allowance_rules(key,mode,price_id,label,credits,amount,currency,enabled)
      values('bounded-responses','test','price_bounded_responses','Synthetic fixture month',1000,2000,'usd',true);`)
  for (const n of wallets) {
    sql(`insert into auth.users(id) values('${actor(n)}');
      insert into public.profiles(id) values('${actor(n)}');
      insert into public.organizations(user_id) values('${actor(n)}');
      insert into public.organization_workspace_boards(org_id,state) values('${actor(n)}','{}');
      insert into public.ai_credit_wallets(org_id,enabled) values('${actor(n)}',true);
      insert into public.subscriptions(user_id,stripe_subscription_id,stripe_customer_id,status,metadata)
        values('${actor(n)}','sub_bounded_${n}','cus_bounded_${n}','active','{"stripe_mode":"test","plan_tier":"organization"}');
      begin;${session(actor(n))}
      select public.bind_ai_credit_subscription('${actor(n)}','${actor(n)}','test','sub_bounded_${n}','cus_bounded_${n}',gen_random_uuid());
      select public.grant_ai_credit_allowance('test','sub_bounded_${n}','cus_bounded_${n}','bounded-responses',
        'in_bounded_${n}',now()-interval '14 days',now()+interval '16 days');
      commit;`)
  }
}

export function prepareBoundedResponsesPilotBaseline(sql) {
  installBoundedResponses(sql)
  seedBoundedResponsesWallets(sql, [1])
  sql(`update public.ai_credit_policy set enabled=false, bounded_responses_profile=null,
    daily_provider_microdollars=72096, org_daily_provider_microdollars=72096 where id;`)
  return actor(1)
}

export async function verifyBoundedResponses({ sql, postgresDirectory, socketDirectory, port }) {
  installBoundedResponses(sql)
  sql(migration("20261111100000_personal_workspace_memory"))
  sql(migration("20261111110000_organization_workspace_memory"))
  // This fixture only installs the bounded backend. Install the conversational
  // writer and its bounded-parent change without the unrelated Managed Agents router.
  const memoryMigration = migration("20261202032000_conversational_memory")
  sql(section(memoryMigration, "-- Pending operations", "-- Retain every existing provider"))
  sql("do $$ declare signature regprocedure; definition text; prior text; begin " +
    section(memoryMigration, "signature:='public.manage_workspace_bounded_chat", "commit;"))
  sql(migration("20261203012000_bounded_chat_memory"))

  const project = "proj_bounded_responses_fixture"
  const run = n => ids("b1", n)
  const nonce = n => ids("c1", n)
  const requestHash = "a".repeat(64)
  const terms = {
    id: "responses-plain-gpt5mini-v1", mode: "test", providerProjectId: project, maxInputTokens: 272000,
    maxOutputTokens: 2048, maximumProviderExposureMicrodollars: 72096, maxCredits: 15,
    tariff: { version: "responses-plain-gpt5mini-v1", model: "gpt-5-mini-2025-08-07", inputMicrodollarsPerMillion: 250000,
      cachedMicrodollarsPerMillion: 25000, outputMicrodollarsPerMillion: 2000000, microdollarsPerCredit: 5000 },
  }
  const quote = (n, parent = null) => ({ requestHash, correlationNonce: nonce(n), profile: terms, prompt: "Synthetic bounded chat",
    target: { runtime: "bounded_responses_chat", kind: "particle_research", mode: "new_objective", organizationId: actor(n),
      userId: actor(n), canvasId: null, revision: 0, conversation: { id: parent ?? run(n), parentId: parent, turn: parent ? 2 : 1, draftRevision: 0 } },
  })
  const provider = n => ({ requestHash, correlationNonce: nonce(n), providerProjectId: project, providerResponseId: `resp_fixture_${n}` })
  const call = (action, n, payload = {}, actorId = actor(n)) => `select public.manage_workspace_bounded_chat('${action}','${run(n)}',
    ${actorId ? `'${actorId}','${actorId}'` : "null,null"},'${JSON.stringify(payload)}'::jsonb);`
  const rpc = (action, n, payload = {}, actorId = actor(n)) => JSON.parse(sql(`begin;${session(actorId)}${call(action, n, payload, actorId)}commit;`))
  const orgFacts = n => JSON.parse(sql(`select jsonb_build_object(
    'available', 1000-(select coalesce(sum(e.credits),0) from public.ai_credit_entries e join public.ai_credit_lots l on l.id=e.lot_id
      where l.org_id='${actor(n)}')-(select coalesce(sum(h.credits),0) from public.ai_credit_reservations h
      join public.workspace_ai_runs r on r.id=h.run_id where r.org_id='${actor(n)}' and r.settled_at is null),
    'hold',(select coalesce(sum(h.credits),0) from public.ai_credit_reservations h join public.workspace_ai_runs r on r.id=h.run_id
      where r.org_id='${actor(n)}' and r.settled_at is null),
    'allocation',(select coalesce(sum(credits),0) from public.ai_credit_reservations where run_id='${run(n)}'),
    'debitRows',(select count(*) from public.ai_credit_entries where run_id='${run(n)}'),
    'debit',(select coalesce(sum(credits),0) from public.ai_credit_entries where run_id='${run(n)}'),
    'receiptRows',(select count(*) from public.workspace_ai_result_receipts where run_id='${run(n)}'),
    'runRows',(select count(*) from public.workspace_ai_runs where id='${run(n)}')); `))
  const expose = () => Number(sql("select public.workspace_ai_provider_exposure(null);"))

  sql("update public.ai_credit_policy set enabled=true, daily_provider_microdollars=72096, org_daily_provider_microdollars=1000000 where id;")
  seedBoundedResponsesWallets(sql, [1, 2, 8])
  assert.deepEqual(rpc("reserve", 1, quote(1)), { state: "denied", runId: run(1), dispatch: false, reason: "ai_disabled" })
  assert.deepEqual(orgFacts(1), { available: 1000, hold: 0, allocation: 0, debitRows: 0, debit: 0, receiptRows: 0, runRows: 0 })
  assert.equal(expose(), 0)
  assert.equal(sql(`select has_function_privilege('authenticated','public.manage_workspace_bounded_chat(text,uuid,uuid,uuid,jsonb)','EXECUTE');`), "f")
  sql(`update public.ai_credit_policy set bounded_responses_profile='${JSON.stringify(terms)}'::jsonb where id;`)

  const reserve = n => new Promise((resolve, reject) => {
    const args = ["-h", socketDirectory, "-p", port, "-U", "postgres", "-d", "commercial_ai", "-XAtq", "-v", "ON_ERROR_STOP=1"]
    const child = spawn(join(postgresDirectory, "psql"), args, { stdio: ["pipe", "pipe", "pipe"] })
    let output = "", error = ""
    child.stdout.on("data", value => { output += value })
    child.stderr.on("data", value => { error += value })
    child.on("error", reject)
    child.on("close", code => {
      if (code !== 0) reject(new Error(error))
      else {
        try { resolve({ n, ...JSON.parse(output.trim()) }) } catch (parseError) { reject(parseError) }
      }
    })
    child.stdin.end(`begin;${session(actor(n))}${call("reserve", n, quote(n))}select pg_sleep(0.15);commit;`)
  })
  const race = await Promise.all([reserve(1), reserve(2)])
  const winner = race.find(result => result.state === "reserved")?.n
  const loser = race.find(result => result.state === "denied" && result.reason === "usage_limit")?.n
  assert.ok(winner && loser, JSON.stringify(race))
  assert.equal(expose(), 72096)
  const pendingFacts = { available: 985, hold: 15, allocation: 15, debitRows: 0, debit: 0, receiptRows: 0, runRows: 1 }
  assert.deepEqual(orgFacts(winner), pendingFacts)
  assert.equal(orgFacts(loser).available, 1000)
  assert.equal(orgFacts(loser).runRows, 0)
  assert.equal(rpc("reserve", winner, { ...quote(winner), correlationNonce: nonce(3) }).state, "existing")
  assert.throws(() => sql(`begin;${session(actor(winner))}select public.claim_workspace_ai_run('${run(winner)}','${actor(winner)}');commit;`),
    /Bounded Responses command required/)
  assert.equal(rpc("claim", winner, { requestHash }).dispatch, true)
  assert.equal(rpc("claim", winner, { requestHash }).dispatch, false)
  assert.equal(rpc("unknown", winner, { requestHash }).state, "pending")
  assert.equal(sql(`select provider_response_id is null from public.workspace_ai_runs where id='${run(winner)}';`), "t")
  sql(`begin;
    select set_config('coach_house.bounded_responses_run','${run(winner)}',true);
    update public.workspace_ai_runs set created_at=now()-interval '25 hours' where id='${run(winner)}';
    commit;`)
  assert.equal(sql("select public.recover_workspace_ai_runs(null);"), "0")
  assert.deepEqual(orgFacts(winner), pendingFacts)
  assert.equal(expose(), 72096)
  assert.throws(() => sql(`begin;${session(null)}select public.record_workspace_ai_result('${run(winner)}','failed',0,0,null,'{}',null);commit;`),
    /Bounded Responses command required/)
  assert.throws(() => sql(`begin;${session(null)}select public.settle_workspace_ai_run('${run(winner)}','failed',0,0,null,'{}',null);commit;`),
    /Bounded Responses command required/)
  assert.equal(rpc("read_recovery", winner, { ...provider(winner), correlationNonce: nonce(3) }, null).state, "denied")
  assert.equal(rpc("read_recovery", winner, { ...provider(winner), providerProjectId: "proj_wrong" }, null).state, "denied")
  assert.equal(rpc("read_recovery", winner, provider(winner), null).state, "pending")
  assert.equal(rpc("settle", winner, { ...provider(winner), providerStatus: "completed", outputText: null,
    inputTokens: null, cachedInputTokens: null, outputTokens: null }, null).state, "pending")
  assert.deepEqual(orgFacts(winner), pendingFacts)
  assert.equal(expose(), 72096)

  sql(`update public.ai_credit_policy set bounded_responses_profile=jsonb_set(bounded_responses_profile,'{tariff,microdollarsPerCredit}','1'),enabled=false where id;`)
  const terminal = { ...provider(winner), providerStatus: "completed", outputText: "Recovered synthetic answer",
    inputTokens: 20000, cachedInputTokens: 2000, outputTokens: 500 }
  assert.equal(rpc("settle", winner, { ...terminal, providerModel: "gpt-5.4-mini-2026-03-17" }, null).reason,
    "receipt_mismatch")
  const settled = { state: "settled", status: "succeeded", runId: run(winner), credits: 2, providerResponseId: provider(winner).providerResponseId }
  assert.deepEqual(rpc("settle", winner, terminal, null), settled)
  assert.deepEqual(rpc("settle", winner, terminal, null), settled)
  const finalFacts = { available: 998, hold: 0, allocation: 15, debitRows: 1, debit: 2, receiptRows: 1, runRows: 1 }
  assert.deepEqual(orgFacts(winner), finalFacts)
  assert.equal(expose(), 5550)
  const saved = JSON.parse(sql(`select jsonb_build_object('bound',max_provider_microdollars,'providerCost',provider_microdollars,
    'providerCostState',provider_cost_state,'charge',charged_credits,'rate',tariff->'microdollarsPerCredit',
    'providerResponseId',provider_response_id,'assistant',conversation_messages#>>'{1,parts,0,text}')
    from public.workspace_ai_runs where id='${run(winner)}';`))
  assert.deepEqual(saved, { bound: 72096, providerCost: 5550, providerCostState: "measured", charge: 2, rate: 5000,
    providerResponseId: provider(winner).providerResponseId, assistant: "Recovered synthetic answer" })
  console.log("[bounded-responses] Cross-workspace admission race, no generic bypass, ambiguous dispatch and original-tariff replay.",
    JSON.stringify({ race, pendingFacts, finalFacts, saved, unusedCreditsReleased: 13, exposure: expose() }))

  sql(`update public.ai_credit_policy set bounded_responses_profile='${JSON.stringify(terms)}'::jsonb,
    enabled=true,daily_provider_microdollars=1000000 where id;`)
  assert.equal(rpc("reserve", loser, quote(loser)).state, "reserved")
  assert.deepEqual(rpc("stop", loser), { state: "stopped", runId: run(loser), status: "canceled",
    providerResponseId: null, providerProjectId: project })
  assert.deepEqual(orgFacts(loser), { available: 1000, hold: 0, allocation: 15, debitRows: 0, debit: 0, receiptRows: 0, runRows: 1 })
  assert.equal(rpc("claim", loser, { requestHash }).dispatch, false)
  assert.equal(expose(), 5550)

  const next = 3
  const owner = actor(loser)
  const followup = quote(next, run(loser))
  Object.assign(followup.target, { organizationId: owner, userId: owner })
  assert.equal(rpc("reserve", next, followup, owner).state, "reserved")
  assert.equal(rpc("claim", next, { requestHash }, owner).dispatch, true)
  assert.deepEqual(rpc("stop", next, {}, owner), { state: "stopped", runId: run(next), status: "running",
    providerResponseId: null, providerProjectId: project })
  assert.equal(expose(), 72096 + 5550)
  const stopped = { ...provider(next), providerStatus: "completed", outputText: "Canceled output must stay private",
    inputTokens: 20000, cachedInputTokens: 2000, outputTokens: 500 }
  assert.equal(rpc("settle", next, { ...stopped, inputTokens: null }, null).state, "pending")
  assert.equal(expose(), 72096 + 5550)
  assert.deepEqual(rpc("settle", next, stopped, null), { state: "settled", runId: run(next), status: "canceled",
    credits: 0, providerResponseId: provider(next).providerResponseId })
  const canceled = JSON.parse(sql(`select jsonb_build_object('cost',provider_microdollars,'costState',provider_cost_state,
    'receiptCount',(select count(*) from public.workspace_ai_result_receipts where run_id=r.id),
    'debitCount',(select count(*) from public.ai_credit_entries where run_id=r.id),
    'released',r.settled_at is not null,'proposal',proposal,'messageCount',jsonb_array_length(conversation_messages))
    from public.workspace_ai_runs r where id='${run(next)}';`))
  assert.deepEqual(canceled, { cost: 5550, costState: "measured", receiptCount: 1, debitCount: 0, released: true,
    proposal: null, messageCount: 1 })
  assert.equal(expose(), 2 * 5550)
  console.log("[bounded-responses] Pre-dispatch Stop releases with zero expense. Dispatched Stop holds through missing usage and late completion costs Coach House with zero member debit.", JSON.stringify(canceled))

  if (process.env.WORKSPACE_AI_BOUNDED_SDK_IN_SQL === "1") {
    sql("alter database commercial_ai set coach_house.bounded_responses_test='isolated-only';")
    const joined = spawnSync(process.execPath, [
      "node_modules/vitest/vitest.mjs", "run", "tests/acceptance/workspace-bounded-responses-recovery.test.ts", "-t", "recovers an accepted|includes current Memory",
    ], {
      stdio: "inherit",
      env: {
        ...process.env,
        BOUNDED_RESPONSES_FIXTURE_PSQL: join(postgresDirectory, "psql"),
        BOUNDED_RESPONSES_FIXTURE_SOCKET: socketDirectory,
        BOUNDED_RESPONSES_FIXTURE_PORT: port,
        BOUNDED_RESPONSES_FIXTURE_PROJECT: project,
        BOUNDED_RESPONSES_FIXTURE_ACTOR: owner,
        BOUNDED_RESPONSES_FIXTURE_RUN: run(4),
        BOUNDED_MEMORY_FIXTURE_ACTOR: actor(8),
      },
    })
    sql(`update public.ai_credit_policy set bounded_responses_profile='${JSON.stringify(terms)}'::jsonb where id;`)
    assert.ifError(joined.error)
    assert.equal(joined.status, 0, "Bounded Responses joined SDK and PostgreSQL fixture failed")
    const recovered = JSON.parse(sql(`select jsonb_build_object('runId',id,'status',status,'cost',provider_microdollars,
      'charge',charged_credits,'held',(select coalesce(sum(h.credits),0) from public.ai_credit_reservations h
        where h.run_id=r.id and r.settled_at is null),
      'receiptCount',(select count(*) from public.workspace_ai_result_receipts where run_id=r.id),
      'debitCount',(select count(*) from public.ai_credit_entries where run_id=r.id),
      'providerResponseId',provider_response_id,'answer',conversation_messages#>>'{1,parts,0,text}')
      from public.workspace_ai_runs r where id='${run(4)}';`))
    assert.deepEqual(recovered, { runId: run(4), status: "succeeded", cost: 422, charge: 1, held: 0,
      receiptCount: 1, debitCount: 1, providerResponseId: "resp_bounded_fixture", answer: "Hello." })
    console.log("[bounded-responses] Signed restart recovery SQL readback.", JSON.stringify(recovered))
  }

  // A trusted out-of-bound count must close admission while retaining both
  // the 15-credit hold and the observed expense even above int32 capacity.
  const breach = 5
  const breachOwner = actor(winner)
  const candidate = n => {
    const attempt = quote(n)
    Object.assign(attempt.target, { organizationId: breachOwner, userId: breachOwner })
    return attempt
  }
  const previousCost = expose()
  assert.equal(rpc("reserve", breach, candidate(breach), breachOwner).state, "reserved")
  assert.equal(rpc("claim", breach, { requestHash }, breachOwner).dispatch, true)
  assert.equal(rpc("settle", breach, { ...provider(breach), providerStatus: "completed", outputText: "Suppress this output",
    inputTokens: 999999999, cachedInputTokens: 0, outputTokens: 999999999 }, null).reason, "provider_bound_exceeded")
  const overrun = JSON.parse(sql(`select jsonb_build_object('status',status,'providerCost',provider_microdollars,
    'providerCostState',provider_cost_state,'charge',charged_credits,'settled',settled_at is not null,
    'hold',(select coalesce(sum(credits),0) from public.ai_credit_reservations where run_id=r.id and r.settled_at is null),
    'receiptCount',(select count(*) from public.workspace_ai_result_receipts where run_id=r.id),
    'debitCount',(select count(*) from public.ai_credit_entries where run_id=r.id),
    'profileEnabled',(select bounded_responses_profile is not null from public.ai_credit_policy where id))
    from public.workspace_ai_runs r where id='${run(breach)}';`))
  assert.deepEqual(overrun, { status: "reconciling", providerCost: 2249999998, providerCostState: "unconfirmed",
    charge: null, settled: false, hold: 15, receiptCount: 0, debitCount: 0, profileEnabled: false })
  assert.equal(expose(), previousCost + overrun.providerCost)
  assert.equal(rpc("reserve", 6, candidate(6), breachOwner).reason, "ai_disabled")
  console.log("[bounded-responses] Observed overrun closes the funded profile and retains the hold.", JSON.stringify(overrun))
}
