#!/usr/bin/env node

import { execFile, execFileSync, spawnSync, spawn } from "node:child_process"
import { accessSync, closeSync, constants, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"
import { pathToFileURL } from "node:url"
import { testResearchDraftRace } from "./workspace-research-draft-races.mjs"
import { testProviderExposureRaces } from "./workspace-ai-provider-exposure-races.mjs"

const root = process.cwd()
const postgresDirectory = process.env.POSTGRES_BINDIR?.trim() || resolvePgBin()
let dataDirectory
const port = String(57_000 + (process.pid % 1_000))
let socketDirectory

function resolvePgBin() {
  const candidates = []
  try {
    candidates.push(execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim())
  } catch {}
  for (const formula of ["postgresql", "postgresql@18", "postgresql@17", "postgresql@16", "postgresql@15", "postgresql@14"]) {
    try {
      candidates.push(join(execFileSync("brew", ["--prefix", formula], {
        encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
      }).trim(), "bin"))
    } catch {}
  }
  for (const candidate of candidates) {
    if (["initdb", "pg_ctl", "postgres", "psql"].every((name) => {
      try {
        accessSync(join(candidate, name), constants.X_OK)
        return true
      } catch {
        return false
      }
    })) return candidate
  }
  throw new Error("PostgreSQL server tools are required. Set POSTGRES_BINDIR.")
}

function run(name, args, options = {}) {
  const result = spawnSync(join(postgresDirectory, name), args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, LC_ALL: "C" },
    ...options,
  })
  if (result.status !== 0) {
    const output = [result.stdout, result.stderr].filter(Boolean).join("\n")
    throw new Error(`${name} failed${output ? `:\n${output}` : ""}`)
  }
  return result
}

function runSql(path) {
  return run("psql", [
    "-h", socketDirectory, "-p", port, "-U", "postgres", "-d", "postgres",
    "-v", "ON_ERROR_STOP=1", "-q",
  ], { input: readFileSync(join(root, path), "utf8") })
}

function runSqlSection(path, start, end) {
  const source = readFileSync(join(root, path), "utf8")
  const from = source.indexOf(start), to = source.indexOf(end, from)
  if (from < 0 || to < 0 || to <= from) throw new Error(`Missing SQL fixture section: ${path} (${start})`)
  return run("psql", ["-h", socketDirectory, "-p", port, "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q"],
    { input: source.slice(from, to) })
}

let started = false
export function startCommercialDatabase() {
  if (started) throw new Error("This fixture already owns a database")
  dataDirectory = mkdtempSync(join(tmpdir(), "ch-workspace-ai-"))
  socketDirectory = mkdtempSync("/tmp/ch-ai-socket-")
  run("initdb", ["-D", dataDirectory, "-A", "trust", "-U", "postgres"])
  run("pg_ctl", [
    "-D", dataDirectory,
    "-o", `-F -c listen_addresses= -k ${socketDirectory} -p ${port}`,
    "-l", join(dataDirectory, "postgres.log"),
    "-w", "start",
  ])
  started = true
  runSql("supabase/tests/google-drive-rls.bootstrap.sql")
  runSql("supabase/tests/workspace-ai.bootstrap.sql")
  runSql("supabase/tests/workspace-objective-plans.bootstrap.sql")
  runSql("supabase/migrations/20260227190000_add_workspace_objective_tables.sql")
  runSql("supabase/migrations/20261022150000_workspace_objective_plans.sql")
  runSql("supabase/migrations/20261022160000_workspace_plan_decisions.sql")
  runSql("supabase/migrations/20261022120000_workspace_ai_metering.sql")
  runSql("supabase/migrations/20261022121000_workspace_ai_read_and_recovery.sql")
  runSql("supabase/migrations/20261022123000_workspace_ai_durable_recovery.sql")
  runSql("supabase/migrations/20261022130000_workspace_ai_document_application.sql")
  runSql("supabase/migrations/20261022140000_workspace_ai_document_review.sql")
  runSql("supabase/migrations/20261022170000_workspace_ai_plans.sql")
  runSql("supabase/migrations/20261022230000_workspace_ai_plan_revisions.sql")
  runSql("supabase/migrations/20261022233000_workspace_ai_credit_purchases.sql")
  runSql("supabase/migrations/20261022234500_workspace_ai_spending_limits.sql")
  runSql("supabase/migrations/20261023001500_workspace_ai_payment_restrictions.sql")
  runSql("supabase/migrations/20261023010000_workspace_ai_usage_history.sql")
  runSql("supabase/migrations/20261023020000_workspace_ai_subscription_allowances.sql")
  runSql("supabase/migrations/20261024010000_workspace_particle_research.sql")
  runSql("supabase/migrations/20261024020000_workspace_ai_refill_setup.sql")
  runSql("supabase/migrations/20261024021000_workspace_ai_refill_execution.sql")
  runSql("supabase/migrations/20261030180000_workspace_research_history.sql")
  runSql("supabase/migrations/20261030190000_workspace_new_objective_research.sql")
  runSql("supabase/migrations/20261031190000_workspace_ai_provider_exposure.sql")
  runSql("supabase/migrations/20261031200000_workspace_research_drafts.sql")
  // Install exact production closure boundaries, with their real state constraints.
  // Other closure surfaces remain outside this focused accounting harness.
  runSqlSection("supabase/migrations/20261102030000_organization_closure_state.sql",
    "create table public.organization_closures", "create function public.organization_closure_command")
  runSqlSection("supabase/migrations/20261103230000_organization_closure_read_only.sql",
    "create function public.lock_organization_read_only", "create or replace function public.can_read_calendar_during_closure")
  runSqlSection("supabase/migrations/20261103230000_organization_closure_read_only.sql",
    "create or replace function public.guard_uploaded_document_organization", "-- CREATE OR REPLACE retains existing ACLs.")
  run("psql", ["-h",socketDirectory,"-p",port,"-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1","-q"],
    { input: "revoke all on function public.guard_organization_closure(uuid,boolean),public.organization_closure_read_window(uuid),public.guard_uploaded_document_organization(uuid) from public,anon,authenticated,service_role;" })
  runSql("supabase/migrations/20261102232000_organization_closure_ai_billing.sql")
  runSqlSection("supabase/migrations/20261102235000_organization_closure_private_reads.sql",
    "create function public.can_read_workspace_ai", "-- The draft RPC serves reads and writes;")
  runSql("supabase/migrations/20261105150000_workspace_research_conversations.sql")
  runSql("supabase/migrations/20261105180000_workspace_chat_controls.sql")
  runSql("supabase/migrations/20261105200000_workspace_chat_plan_revisions.sql")
  runSql("supabase/migrations/20261105210000_workspace_chat_messages.sql")
  runSql("supabase/migrations/20261105220000_workspace_chat_replies.sql")
  runSql("supabase/migrations/20261112170000_workspace_ai_member_defaults.sql")
  runSql("supabase/migrations/20261112171000_workspace_ai_purchase_reconciliation.sql")
  runSql("supabase/migrations/20261112180000_workspace_pending_proposal_continuation.sql")
  // Synthetic test-only ceiling. Production requires explicit operator configuration.
  run("psql", ["-h",socketDirectory,"-p",port,"-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1","-q"],
    { input: "update public.ai_credit_policy set org_daily_provider_microdollars=10000000;" })
  // Install the managed-finance dependencies in a separate disposable copy.
  // Earlier accounting fixtures retain their historical schema and catalog.
  run("psql", ["-h", socketDirectory, "-p", port, "-U", "postgres", "-d", "postgres", "-c", "create database commercial_ai template postgres"])
  const commercialSql = (input, variables = {}) => run("psql", ["-h", socketDirectory, "-p", port, "-U", "postgres", "-d", "commercial_ai", "-XAtq", "-v", "ON_ERROR_STOP=1", ...Object.entries(variables).flatMap(([key, value]) => ["-v", key + "=" + value])], { input }).stdout.trim()
  const source = path => readFileSync(join(root, path), "utf8")
  commercialSql(source("supabase/tests/free-workspace-access.bootstrap.sql").split("create table public.subscriptions")[0])
  commercialSql(source("supabase/migrations/20260921002000_preserve_document_activity_actor.sql").split("revoke all on function public.organization_activity_actor_id()")[0])
  for (const path of [
    "supabase/migrations/20261114190000_workspace_ai_managed_accounting.sql",
    "supabase/migrations/20261115170000_workspace_ai_managed_chat_accounting.sql",
    "supabase/migrations/20261123010000_managed_chat_commercial_credits.sql",
    "supabase/migrations/20261123020000_ai_credit_anniversaries.sql",
    "supabase/migrations/20261123021000_ai_credit_cancellation.sql",
  ]) commercialSql(source(path))
  return commercialSql
}

async function verifyConcurrentAnnualInvoice(sql) {
  const org = "00000000-0000-0000-0000-000000000001"
  sql(`
    insert into public.subscriptions(user_id,stripe_subscription_id,stripe_customer_id,status,metadata)
      values(:'org','sub_annual_race','cus_annual_race','active','{"stripe_mode":"test"}');
    insert into public.ai_credit_allowance_rules(key,mode,price_id,label,credits,amount,currency,enabled)
      values('annual-race','test','price_annual_race','Annual race',1000,24000,'usd',true);
    select public.bind_ai_credit_subscription(:'org',:'org','test','sub_annual_race','cus_annual_race',gen_random_uuid());`, { org })
  const statement = `select public.grant_ai_credit_allowance('test','sub_annual_race','cus_annual_race','annual-race',
      'in_annual_race',current_date-interval '2 months',(current_date-interval '2 months')+interval '1 year');`
  const deliver = () => promisify(execFile)(join(postgresDirectory, "psql"),
    ["-h",socketDirectory,"-p",port,"-U","postgres","-d","commercial_ai","-XAtq","-v","ON_ERROR_STOP=1",
      "-c","begin; set local role service_role;","-c",statement,"-c","select pg_sleep(0.1)","-c","commit"])
  const [first, retry] = await Promise.all([deliver(), deliver()])
  if (!first.stdout.trim() || first.stdout.trim() !== retry.stdout.trim()) throw new Error("Concurrent invoice deliveries returned different lots")
  sql(`select public.assert_ai((select count(*)=1 from public.verified_ai_credit_periods where invoice_id='in_annual_race')
    and (select count(*)=1 and sum(l.credits)=1000 from public.ai_credit_allowance_grants g
      join public.ai_credit_lots l on l.id=g.lot_id where g.invoice_id='in_annual_race'), 'one annual receipt and installment under concurrent delivery');`)
}

async function verifyConcurrentManagedCreditCap(sql) {
  // Reuse the paid annual workspace. The staff member has exactly one 10-credit run left.
  const org = "00000000-0000-0000-0000-000000000001"
  const actor = "00000000-0000-0000-0000-000000000002"
  const member = { org, actor }
  sql(`
    insert into public.organization_memberships(org_id,member_id,role) values(:'org',:'actor','staff')
      on conflict (org_id,member_id) do update set role='staff';
    insert into public.ai_credit_wallets(org_id,enabled) values(:'org',true)
      on conflict (org_id) do update set enabled=true;
    insert into public.ai_credit_member_limits(org_id,member_id,monthly_credit_limit) values(:'org',:'actor',10)
      on conflict (org_id,member_id) do update set monthly_credit_limit=10;
    update public.ai_credit_policy set enabled=true,daily_provider_microdollars=1000000,org_daily_provider_microdollars=1000000,
      managed_commercial_profile='{"mode":"test","configurationHash":"${"b".repeat(64)}","boundEvidence":"disposable race fixture",
        "maximumProviderExposureMicrodollars":10000,"sessionSpendLimitCents":1,
        "tariff":{"version":"race-fixture","model":"gpt-6.1-sol","inputMicrodollarsPerMillion":1000000,
        "cachedMicrodollarsPerMillion":100000,"outputMicrodollarsPerMillion":2000000,"microdollarsPerCredit":1000}}' where id;
  `, member)
  const args = ["-h", socketDirectory, "-p", port, "-U", "postgres", "-d", "commercial_ai", "-XAtq", "-v", "ON_ERROR_STOP=1"]
  const admit = runId => promisify(execFile)(join(postgresDirectory, "psql"), [
    ...args, "-c", `begin; set local request.jwt.claim.role='service_role'; set local request.headers='{"x-coach-house-actor-id":"${actor}"}';`,
    "-c", `select public.workspace_ai_managed_chat_admit_locked('${runId}','${org}','${actor}',
      (managed_commercial_profile-'mode')||jsonb_build_object('generationEnabled',true,'memberBillingEnabled',true,
        'maxCredits',10,'inputHash',repeat('a',64),'prompt','Concurrent member request',
        'target',jsonb_build_object('runtime','managed_chat','kind','particle_research','mode','new_objective',
          'userId','${actor}','organizationId','${org}','canvasId',null,'revision',0,
          'conversation',jsonb_build_object('id','${runId}','parentId',null,'turn',1,'draftRevision',0))))
      from public.ai_credit_policy where id;`,
    "-c", "select pg_sleep(0.1);", "-c", "commit;",
  ]).then(result => JSON.parse(result.stdout.trim()))
  const attempts = ["71000002-0000-4000-8000-000000000001", "71000002-0000-4000-8000-000000000002"]
  const results = await Promise.all(attempts.map(admit))
  const reserved = results.filter(result => result.state === "reserved")
  const denied = results.filter(result => result.state === "denied" && result.reason === "usage_limit")
  if (reserved.length !== 1 || denied.length !== 1) throw new Error(`Managed cap race failed: ${JSON.stringify(results)}`)

  const run = reserved[0].runId
  if ((await admit(run)).state !== "existing") throw new Error("Managed admission replay created a second reservation")
  sql(`
    begin;
    set local request.jwt.claim.role='service_role';
    select set_config('request.headers',jsonb_build_object('x-coach-house-actor-id',:'actor')::text,true);
    select public.assert_ai(public.workspace_ai_monthly_usage(:'org',:'actor')=10,'one full cap reservation');
    select public.assert_ai((select sum(credits)=10 and count(*)=1 from public.ai_credit_reservations where run_id=:'run'),
      'replay preserves the single reservation');
    select public.assert_ai(public.workspace_ai_managed_chat_claim_locked(:'run',:'org',:'actor',
      '{"kind":"start","providerSessionId":null,"inputHash":"${"a".repeat(64)}"}')->>'state'='claimed','one admitted dispatch');
    update public.workspace_ai_runs set provider_response_id='session_failed_race',
      usage=jsonb_set(usage,'{managed,binding}','{"rootTurnId":"turn_failed_race"}') where id=:'run';
    select public.assert_ai(public.workspace_ai_managed_chat_record_locked(:'run',:'org',:'actor',
      '{"outcome":"failed","replyKind":null,"replyText":null,"providerSessionId":"session_failed_race",
        "rootTurnId":"turn_failed_race","observationSequence":1,"usage":{"inputTokens":1000,"cachedInputTokens":0,"outputTokens":500}}')
        ->>'memberBilling'='zero','failed provider turn charges zero member credits');
    select public.assert_ai((select settled_at is not null and charged_credits=0 and provider_microdollars=2000
      and provider_cost_state='unconfirmed' from public.workspace_ai_runs where id=:'run'),
      'failed run releases hold while retaining provider exposure');
    select public.assert_ai(public.workspace_ai_monthly_usage(:'org',:'actor')=0
      and not exists(select 1 from public.ai_credit_entries where run_id=:'run'),'no debit and the member cap is available again');
    commit;
  `, { ...member, run })
  if ((await admit(denied[0].runId)).state !== "reserved") throw new Error("Failure did not reopen the member's cap")
}

async function saveBoundedResponsesPilotBaseline(sql, output) {
  if (!output) throw new Error("Supply a new path for the disposable pilot baseline.")
  const { prepareBoundedResponsesPilotBaseline } = await import("./workspace-ai-bounded-responses.mjs")
  const actor = prepareBoundedResponsesPilotBaseline(sql)
  const connect = ["-h", socketDirectory, "-p", port, "-U", "postgres"]
  const backup = openSync(output, "wx", 0o600)
  try {
    run("pg_dump", [...connect, "-d", "commercial_ai", "--format=custom"], { stdio: ["ignore", backup, "pipe"] })
  } finally {
    closeSync(backup)
  }
  run("psql", [...connect, "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c",
    "create database bounded_pilot_restore template template0"])
  run("pg_restore", [...connect, "-d", "bounded_pilot_restore", "--exit-on-error", output])
  const restored = run("psql", [...connect, "-d", "bounded_pilot_restore", "-XAtq", "-v", "ON_ERROR_STOP=1",
    "-v", "actor=" + actor], { input: `select jsonb_build_object(
      'walletCredits',(select sum(credits) from public.ai_credit_lots where org_id=:'actor'),
      'runs',(select count(*) from public.workspace_ai_runs),
      'debits',(select count(*) from public.ai_credit_entries),
      'activeHolds',(select count(*) from public.ai_credit_reservations),
      'providerExposure',public.workspace_ai_provider_exposure(null),
      'platformCeiling',daily_provider_microdollars,'workspaceCeiling',org_daily_provider_microdollars,
      'enabled',enabled,'profileConfigured',bounded_responses_profile is not null)
      from public.ai_credit_policy where id` }).stdout.trim()
  const evidence = JSON.parse(restored)
  if (evidence.walletCredits !== 1000 || evidence.runs !== 0 || evidence.debits !== 0 || evidence.activeHolds !== 0
    || evidence.providerExposure !== 0 || evidence.platformCeiling !== 72096 || evidence.workspaceCeiling !== 72096
    || evidence.enabled !== false || evidence.profileConfigured !== false)
    throw new Error("Restored bounded pilot baseline failed independent readback.")
  console.log("[bounded-pilot] Restored disabled synthetic ledger", JSON.stringify({ actor, ...evidence }))
}

async function verify() {
  const commercialSql = startCommercialDatabase()
  const pilotBaseline = process.argv.indexOf("--bounded-pilot-baseline")
  if (pilotBaseline !== -1) return saveBoundedResponsesPilotBaseline(commercialSql, process.argv[pilotBaseline + 1])
  if (process.argv.includes("--bounded-responses-only")) {
    const { verifyBoundedResponses } = await import("./workspace-ai-bounded-responses.mjs")
    await verifyBoundedResponses({ sql: commercialSql, postgresDirectory, socketDirectory, port })
    return
  }
  commercialSql(readFileSync(join(root, "supabase/tests/workspace-ai-commercial.assertions.sql"), "utf8"))
  console.log("[workspace-ai] Commercial eligibility, exhausted draft, verified refill replay, cap, reservation, settlement and cancellation passed.")
  commercialSql(readFileSync(join(root, "supabase/tests/workspace-ai-anniversaries.assertions.sql"), "utf8"))
  await verifyConcurrentAnnualInvoice(commercialSql)
  await verifyConcurrentManagedCreditCap(commercialSql)
  console.log("[workspace-ai] Concurrent managed member cap, replay and zero-charge failure passed.")
  console.log("[workspace-ai] Monthly and annual anniversaries, concurrent delivery, replay, paid-through cancellation and cap reset passed.")
  if (process.argv.includes("--commercial-only")) return
  runSql("supabase/tests/workspace-ai.assertions.sql")
  runSql("supabase/tests/workspace-research.assertions.sql")
  runSql("supabase/tests/workspace-research-history.assertions.sql")
  runSql("supabase/tests/workspace-research-drafts.assertions.sql")
  runSql("supabase/tests/workspace-new-objective-research.assertions.sql")
  runSql("supabase/tests/workspace-research-conversations.assertions.sql")
  runSql("supabase/tests/workspace-chat-messages.assertions.sql")
  runSql("supabase/tests/workspace-pending-proposal-continuation.assertions.sql")
  runSql("supabase/tests/workspace-chat-replies.assertions.sql")
  const args=["-h",socketDirectory,"-p",port,"-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1","-q"]
  run("psql",args,{input:`
    update public.ai_credit_policy set daily_provider_microdollars=10000000;
    insert into public.ai_credit_wallets(org_id,enabled) values('00000000-0000-0000-0000-000000000004',true);
    insert into public.organization_memberships values('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000002','staff');
    insert into public.ai_credit_lots(org_id,operation_key,kind,credits) values('00000000-0000-0000-0000-000000000004','race-fixture','purchased',50);
  `})
  const reserveConcurrently=(actor,suffix)=>new Promise(resolve=>{
    const child=spawn(join(postgresDirectory,"psql"),args,{stdio:["pipe","pipe","pipe"]})
    let error="";child.stderr.on("data",chunk=>{error+=chunk});child.stdout.resume()
    child.on("close",code=>resolve({code,error}))
    child.stdin.end(`begin; set local role service_role;
      select public.reserve_workspace_ai_run('30000000-0000-4000-8000-00000000000${suffix}',
      '00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-00000000000${actor}',repeat('f',64),'{}','race','{}',40,80000);
      select pg_sleep(0.15); commit;`)
  })
  const races=await Promise.all([reserveConcurrently(4,1),reserveConcurrently(2,2)])
  if(races.filter(result=>result.code===0).length!==1 || !races.some(result=>result.error.includes("Not enough AI credits")))
    throw new Error(`Wallet admission race failed: ${JSON.stringify(races)}`)
  run("psql",args,{input:`
    select public.assert_ai((select sum(r.credits)=40 from public.ai_credit_reservations r
      join public.workspace_ai_runs a on a.id=r.run_id where a.org_id='00000000-0000-0000-0000-000000000004'),'concurrent reservations cannot overspend');
    select public.cancel_workspace_ai_run(id,org_id,actor_id) from public.workspace_ai_runs where org_id='00000000-0000-0000-0000-000000000004';
    select public.settle_workspace_ai_run(id,'succeeded',12000,6,'<p>Finished after Stop</p>','{}','stopped') from public.workspace_ai_runs where org_id='00000000-0000-0000-0000-000000000004';
    select public.settle_workspace_ai_run(id,'succeeded',12000,6,'<p>Finished after Stop</p>','{}','stopped') from public.workspace_ai_runs where org_id='00000000-0000-0000-0000-000000000004';
    select public.assert_ai(status='canceled' and charged_credits=0 and proposal is null,'Stop wins before settlement') from public.workspace_ai_runs where org_id='00000000-0000-0000-0000-000000000004';
    select public.assert_ai((public.read_workspace_ai_account('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000004')->'lots'->0->>'reserved')::int=0,'settlement releases reservation');
    select public.assert_ai(public.read_workspace_ai_run('20000000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000004') is null,'cross-org private proposal hidden');
  `})
  runSql("supabase/tests/workspace-ai-recovery.assertions.sql")
  runSql("supabase/tests/workspace-ai-application.assertions.sql")
  runSql("supabase/tests/workspace-ai-plans.assertions.sql")
  runSql("supabase/tests/workspace-ai-plan-revisions.assertions.sql")
  runSql("supabase/tests/workspace-ai-purchases.assertions.sql")
  const applyConcurrently = () => new Promise(resolve => {
    const child = spawn(join(postgresDirectory,"psql"),args,{stdio:["pipe","pipe","pipe"]})
    let error = ""; child.stderr.on("data",chunk => { error += chunk }); child.stdout.resume()
    child.on("close",code => resolve({code,error}))
    child.stdin.end(`begin; set local role authenticated;
      select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
      select public.apply_workspace_ai_plan('00000000-0000-0000-0000-000000000001','62000000-0000-4000-8000-000000000006');
      select pg_sleep(0.15); commit;`)
  })
  const applies = await Promise.all([applyConcurrently(), applyConcurrently()])
  if (applies.some(result => result.code !== 0)) throw new Error(`Concurrent plan apply failed: ${JSON.stringify(applies)}`)
  run("psql",args,{input:`select public.assert_ai((select count(*)=1 from public.workspace_ai_plan_applications where run_id='62000000-0000-4000-8000-000000000006'),'concurrent apply commits one receipt');
    select public.assert_ai((select count(*)=1 from public.workspace_objective_plans where id='62000000-0000-4000-8000-000000000006'),'concurrent apply commits one plan');`})
  const reviseConcurrently = n => new Promise(resolve => {
    const child = spawn(join(postgresDirectory,"psql"),args,{stdio:["pipe","pipe","pipe"]})
    let error = ""; child.stderr.on("data",chunk => { error += chunk }); child.stdout.resume()
    child.on("close",code => resolve({code,error}))
    child.stdin.end(`begin; set local role authenticated;
      select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
      select public.apply_workspace_ai_plan('00000000-0000-0000-0000-000000000001','62000000-0000-4000-8000-0000000000${n}');
      select pg_sleep(0.15); commit;`)
  })
  const revisions = await Promise.all([reviseConcurrently(25),reviseConcurrently(26)])
  if (revisions.filter(result => result.code === 0).length !== 1 || !revisions.some(result => result.error.includes("Plan or steps changed"))) throw new Error(`Concurrent revisions failed: ${JSON.stringify(revisions)}`)
  run("psql",args,{input:`select public.assert_ai((select count(*)=1 from public.workspace_ai_plan_applications where run_id in('62000000-0000-4000-8000-000000000025','62000000-0000-4000-8000-000000000026')),'one concurrent revision commits');`})
  const fulfillConcurrently = () => new Promise(resolve => {
    const child = spawn(join(postgresDirectory,"psql"),args,{stdio:["pipe","pipe","pipe"]})
    let error = ""; child.stderr.on("data",chunk => { error += chunk }); child.stdout.resume()
    child.on("close",code => resolve({code,error}))
    child.stdin.end(`begin; set local role service_role;
      select public.fulfill_ai_credit_purchase('71000000-0000-4000-8000-000000000002','cs_race','pi_race','test',1000,'usd');
      select pg_sleep(0.15); commit;`)
  })
  const payments = await Promise.all([fulfillConcurrently(), fulfillConcurrently()])
  if (payments.some(result => result.code !== 0)) throw new Error(`Concurrent credit fulfillment failed: ${JSON.stringify(payments)}`)
  run("psql",args,{input:`select public.assert_ai((select count(*)=1 from public.ai_credit_lots where operation_key='stripe-credit:test:pi_race'),'concurrent payment delivery grants once');`})
  runSql("supabase/tests/workspace-ai-limits.assertions.sql")
  const reserveWithCaps = n => new Promise(resolve => {
    const child = spawn(join(postgresDirectory,"psql"),args,{stdio:["pipe","pipe","pipe"]})
    let error = ""; child.stderr.on("data",chunk => { error += chunk }); child.stdout.resume()
    child.on("close",code => resolve({code,error}))
    child.stdin.end(`begin; set local role service_role;
      select public.reserve_workspace_ai_run('72000000-0000-4000-8000-00000000001${n}','00000000-0000-0000-0000-000000000004',
      '00000000-0000-0000-0000-00000000000${n}',repeat('a',64),'{}','cap race','{}',20,80000);
      select pg_sleep(0.15); commit;`)
  })
  const capped = await Promise.all([reserveWithCaps(4),reserveWithCaps(2)])
  if (capped.filter(result => result.code === 0).length !== 1 || !capped.some(result => result.error.includes("Organization monthly AI credit limit reached"))) throw new Error(`Concurrent limit admission failed: ${JSON.stringify(capped)}`)
  runSql("supabase/tests/workspace-ai-payment-restrictions.assertions.sql")
  runSql("supabase/tests/workspace-ai-usage.assertions.sql")
  runSql("supabase/tests/workspace-ai-allowances.assertions.sql")
  run("psql",args,{input:`set role service_role; select public.bind_ai_credit_subscription('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000004','test','sub_allowance_four','cus_allowance_four','75000000-0000-4000-8000-000000000004');`})
  const allowanceStart=new Date(Date.now()-86400000).toISOString(), allowanceEnd=new Date(Date.now()+29*86400000).toISOString()
  const grantConcurrently=()=>new Promise(resolve=>{
    const child=spawn(join(postgresDirectory,"psql"),args,{stdio:["pipe","pipe","pipe"]})
    let error="";child.stderr.on("data",chunk=>{error+=chunk});child.stdout.resume()
    child.on("close",code=>resolve({code,error}))
    child.stdin.end(`begin; set local role service_role; select public.grant_ai_credit_allowance('test','sub_allowance_four','cus_allowance_four','monthly-fixture-v1','in_allowance_race','${allowanceStart}','${allowanceEnd}'); select pg_sleep(0.1); commit;`)
  })
  const allowanceRace=await Promise.all([grantConcurrently(),grantConcurrently()])
  if(allowanceRace.some(result=>result.code!==0)) throw new Error(`Allowance race failed: ${JSON.stringify(allowanceRace)}`)
  run("psql",args,{input:`select public.assert_ai((select count(*)=1 from public.ai_credit_allowance_grants where subscription_id='sub_allowance_four'),'concurrent webhook/bind grants once');`})

  runSql("supabase/tests/workspace-ai-refills.assertions.sql")
  const refillConcurrently=()=>new Promise(resolve=>{
    const child=spawn(join(postgresDirectory,"psql"),args,{stdio:["pipe","pipe","pipe"]})
    let error="";child.stderr.on("data",chunk=>{error+=chunk});child.stdout.resume()
    child.on("close",code=>resolve({code,error}))
    child.stdin.end(`begin; set local role service_role; select public.prepare_next_ai_credit_refill('test','primary'); select pg_sleep(0.1); commit;`)
  })
  const refillRace=await Promise.all([refillConcurrently(),refillConcurrently()])
  if(refillRace.some(result=>result.code!==0))throw new Error(`Refill admission race failed: ${JSON.stringify(refillRace)}`)
  run("psql",args,{input:`select public.assert_ai((select count(*)=1 from public.ai_credit_refill_attempts where state='queued'),'concurrent refill admission creates one pending charge');
    insert into public.ai_credit_lots(org_id,operation_key,kind,credits) values('90000000-0000-4000-8000-000000000090','refill-concurrent-topup','included',500);
    select public.assert_ai(not public.start_ai_credit_refill_charge(id),'late balance restoration prevents automatic charge') from public.ai_credit_refill_attempts where state='queued';
    select public.assert_ai((select count(*)=0 from public.ai_credit_refill_attempts where state='queued'),'restored balance releases pending refill');`})

  runSql("supabase/tests/workspace-ai-provider-exposure.assertions.sql")
  await testResearchDraftRace({run, args, postgresDirectory})
  await testProviderExposureRaces({run, args, postgresDirectory})

  // Exercise the retained parent-row lock and unique turn constraint with two
  // real sessions, independently of wallet admission's single-running-run cap.
  const pendingOrg = "00000000-0000-0000-0000-000000000001"
  const pendingRoot = "87000000-0000-4000-8000-000000000001"
  const pendingObjective = "87000000-0000-4000-8000-000000000002"
  const pendingPlan = "87000000-0000-4000-8000-000000000003"
  const pendingProposal = "87000000-0000-4000-8000-000000000004"
  const pendingScope = { kind: "particle_research", userId: pendingOrg, organizationId: pendingOrg, canvasId: null }
  const rootScope = { ...pendingScope, mode: "new_objective", revision: 0,
    conversation: { id: pendingRoot, parentId: null, turn: 1, draftRevision: 0 } }
  const pendingBoard = { particleGraph: { particles: [{ id: pendingObjective, type: "objective", revision: 3,
    data: { planning: { plans: [], proposals: [{ id: pendingProposal, planId: pendingPlan, baseRevision: null,
      authorId: pendingOrg, researchRunId: pendingRoot, status: "pending" }] } } }] } }
  run("psql", args, { input: `insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,status,prompt,proposal,tariff,max_credits,max_provider_microdollars)
    values('${pendingRoot}','${pendingOrg}','${pendingOrg}',repeat('a',64),'plan','${JSON.stringify(rootScope)}','succeeded','Pending race','{}','{}',1,1000);
    insert into public.organization_workspace_boards(org_id,state) values('${pendingOrg}','${JSON.stringify(pendingBoard)}')
      on conflict(org_id) do update set state=excluded.state;` })
  const pendingTarget = { ...pendingScope, objectiveId: pendingObjective, revision: 3,
    plan: { id: pendingPlan, revision: 0 }, proposalId: pendingProposal,
    conversation: { id: pendingRoot, parentId: pendingRoot, turn: 2, draftRevision: 0 } }
  const continuePending = suffix => new Promise(resolve => {
    const child = spawn(join(postgresDirectory, "psql"), args, { stdio: ["pipe", "pipe", "pipe"] })
    let error = ""
    child.stderr.on("data", chunk => { error += chunk }); child.stdout.resume()
    child.on("error", error => resolve({ code: -1, error: error.message }))
    child.on("close", code => resolve({ code, error }))
    child.stdin.end(`begin; insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,status,prompt,tariff,max_credits,max_provider_microdollars)
      values('87000000-0000-4000-8000-00000000000${suffix}','${pendingOrg}','${pendingOrg}',repeat('b',64),'plan','${JSON.stringify(pendingTarget)}','reserved','Competing continuation','{}',1,1000);
      select pg_sleep(0.15); commit;`)
  })
  const pendingRace = await Promise.all([continuePending(5), continuePending(6)])
  if (pendingRace.filter(result => result.code === 0).length !== 1 || !pendingRace.some(result => /duplicate key/.test(result.error)))
    throw new Error(`Pending continuation race failed: ${JSON.stringify(pendingRace)}`)
  run("psql", args, { input: `select public.assert_ai((select count(*)=1 from public.workspace_ai_runs
    where target->'conversation'->>'parentId'='${pendingRoot}'),'one pending continuation wins the parent lock and turn uniqueness');` })

  console.log("[workspace-ai] Provider exposure, failed/canceled costs, UTC rollover and organization/platform races; Owner/member limits, stale edits, replay, UTC periods and capped concurrency; purchases, plan/application, accounting, cancellation and recovery passed.")
}

export function closeCommercialDatabase() {
  if (started) {
    spawnSync(join(postgresDirectory, "pg_ctl"), [
      "-D", dataDirectory, "-m", "fast", "-w", "stop",
    ])
  }
  if (dataDirectory) rmSync(dataDirectory, { force: true, recursive: true })
  if (socketDirectory) rmSync(socketDirectory, { force: true, recursive: true })
  started = false
  dataDirectory = undefined
  socketDirectory = undefined
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await verify() } finally { closeCommercialDatabase() }
}
