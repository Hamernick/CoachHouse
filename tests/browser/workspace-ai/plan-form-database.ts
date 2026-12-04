import { execFileSync, spawn } from "node:child_process"
import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { createRequire } from "node:module"
import type { DepOptimizationOptions } from "vite"

type BundleOptions = NonNullable<DepOptimizationOptions["esbuildOptions"]> & { stdin: { contents: string; resolveDir: string }; bundle: boolean; outfile: string; platform: "node"; format: "cjs" }

const repo = resolve(__dirname, "../../..")
const id = (n: number) => `10000000-0000-4000-8000-${n.toString().padStart(12, "0")}`
const org = id(2029)
export const generated = { kind: "plan_form", title: "Volunteer availability", question: "When can you help?", options: ["Weekday", "Weekend"] }
const quote = (value: string) => "'"+value.replaceAll("'","''")+"'"
const now = "2026-11-23T12:00:00.000Z"
function seed() {
  const node = (n: number, type: string, title: string, data: object) => ({
    id: id(n), workspaceId: org, type, title, description: "", position: {x: n-2000,y:0},
    positionMode: "managed", size:"medium", locked:false, revision:0, createdAt:now, updatedAt:now, status:"backlog", data,
  })
  const plan = { id:id(2010), revision:1, title:"Volunteer shifts", particleIds:[id(2001),id(2002),id(2003)],
    links:[{source:id(2001),target:id(2002),outcome:"weekday"},{source:id(2001),target:id(2003),outcome:"weekend"}] }
  return { schemaVersion:1, workspaceId:org, revision:2, minimumBaseRevision:0, rootId:null, receipts:[], connections:[], particles:[
    node(2000,"objective","Recruit volunteers",{unit:"",target:null,current:null,planning:{plans:[plan,{...plan,id:id(2011),title:"Second shift plan"}],proposals:[]}}),
    node(2001,"decision","Choose shift",{criteria:[],selectedOutcome:null,outcomes:[{id:"weekday",label:"Weekday"},{id:"weekend",label:"Weekend"}]}),
    node(2002,"activity","Book weekday shift",{template:"task",steps:[]}),node(2003,"activity","Book weekend shift",{template:"task",steps:[]}),
  ] }
}

/** Unix-socket-only disposable PostgreSQL. Never consumes a database URL or provider credentials. */
export async function planFormDatabase() {
  const folder = realpathSync(mkdtempSync(join(tmpdir(),"ch-plan-form-")))
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", PATH: process.env.PATH, LANG:"C", LC_ALL:"C", PGOPTIONS:"-c coach_house.workspace_sharing_fixture=isolated-test-only -c statement_timeout=15000" }
  const database = "workspace_sharing_fixture_plan_forms"
  const connection = ["-h",folder,"-p","55432","-U","postgres"]
  const run = (bin:string, args:string[], input?:string) => execFileSync(bin,args,{env,input,encoding:"utf8",stdio:["pipe","pipe","pipe"]}).trim()
  const sql = (command:string) => run("psql",["-XqAt","-v","ON_ERROR_STOP=1",...connection,"-d",database],command)
  async function withRollbackWriteHold(check: () => void) {
    const session = spawn("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1", ...connection, "-d", database], { env })
    let stderr = ""
    session.stderr.on("data", chunk => { stderr += chunk.toString() })
    session.stdin.on("error", () => { /* The process result reports startup or connection errors. */ })
    const exited = new Promise<number | null>((done, reject) => {
      session.once("error", reject)
      session.once("close", done)
    })
    const ready = new Promise<void>(done => {
      let stdout = ""
      session.stdout.on("data", chunk => {
        stdout += chunk.toString()
        if (stdout.includes("write hold acquired")) done()
      })
    })
    try {
      session.stdin.write(`begin; set local idle_in_transaction_session_timeout='20s';
        lock table public.organization_workspace_boards, public.organization_forms, public.organization_form_source_operations,
          public.organization_workspace_placements, public.organization_form_canvas_clocks,
          public.workspace_plan_form_steps, public.workspace_plan_form_answers in share mode nowait;
        select 'write hold acquired';\n`)
      await Promise.race([ready, exited.then(() => { throw new Error(stderr || "Write hold ended before acquisition.") })])
      check()
    } finally {
      session.stdin.end("rollback;\n")
      const code = await exited
      if (code !== 0) throw new Error(stderr || "Write hold did not release cleanly.")
    }
  }
  let started = false
  const close = () => {
    if(started) run("pg_ctl",["-D",join(folder,"data"),"-m","fast","-w","stop"])
    rmSync(folder,{recursive:true,force:true})
  }
  let actor = org
  let generatedRunId: string | null = null
  const rpc = (name: string, inputs: Record<string,unknown>) => {
    const allowed = ["workspace_plan_form_step","organization_form_source_command","read_workspace_canvas_projection","read_workspace_particle_ai_files","read_workspace_particle_ai_documents"]
    if (!allowed.includes(name)) throw new Error("Unexpected fixture RPC")
    const args = name === "read_workspace_canvas_projection" ? [quote(org),quote(actor)]
      : name.startsWith("read_workspace_particle_ai") ? [quote(org),quote(actor),`array[${(inputs.p_record_ids as string[]).map(quote)}]::text[]`]
      : [quote(actor),quote(JSON.stringify(inputs.p_command))+"::jsonb"]
    try {
      const data = JSON.parse(sql(`begin; set local role service_role; set local request.jwt.claim.role='service_role'; set local request.headers=${quote(JSON.stringify({"x-coach-house-actor-id":actor}))}; select public.${name}(${args.join(",")}); commit;`))
      return {data,error:null}
    } catch (error) {
      const stderr = String((error as {stderr?:string}).stderr)
      return {data:null,error:{code:/changed|route|duplicate key/.test(stderr) ? "PT409" : /access required|unavailable/i.test(stderr) ? "42501" : "22023", message:stderr}}
    }
  }
  try {
    run("initdb",["--no-locale","-E","UTF8","-A","trust","-U","postgres","-D",join(folder,"data")])
    run("pg_ctl",["-D",join(folder,"data"),"-l",join(folder,"server.log"),"-o",`-c listen_addresses='' -k '${folder}' -p 55432`,"-w","start"])
    started = true
    run("createdb",[...connection,database])
    run("psql",["-Xq","-v","ON_ERROR_STOP=1",...connection,"-d",database,"-f",join(repo,"supabase/tests/independent-form-sources-fixture.sql"),"-f",join(repo,"supabase/migrations/20261123080000_plan_form_steps.sql")])
    sql(`insert into auth.users values(${quote(org)},'plan-owner@example.invalid',now()); insert into public.profiles values(${quote(org)}); insert into public.organizations(user_id,profile,updated_at) values(${quote(org)},'{}',now()); insert into public.organization_workspace_boards(org_id,updated_by,state) values(${quote(org)},${quote(org)},jsonb_build_object('particleGraph',${quote(JSON.stringify(seed()))}::jsonb));`)
    const requireFrom = createRequire(realpathSync(join(repo,"node_modules/vite/package.json")))
    const esbuild = requireFrom("esbuild") as { build: (options: BundleOptions) => Promise<unknown> }
    const bundle = join(folder,"actions.cjs")
    const shims: Record<string,string> = {
      "@/features/workspace-data-views": 'export * from "./src/features/workspace-data-views/lib/index"',
      "@/lib/auth/request-context": "export async function resolveAuthenticatedAppContext(){return globalThis.planFormFixture.context()}",
      "@/lib/supabase/admin": "export function createSupabaseAdminClient(){return {rpc:globalThis.planFormFixture.rpc}}",
      "./server/research-run": "export async function readResearchRun(id){return globalThis.planFormFixture.run(id)}",
      "./research-run": "export async function readResearchRun(id){return globalThis.planFormFixture.run(id)}",
      "./server/research-output-config": "export function researchFormOutputsEnabled(){return true}",
      "./research-output-config": "export function researchFormOutputsEnabled(){return true}",
      "server-only": "",
    }
    await esbuild.build({stdin: { contents: [
      'export * from "./src/features/workspace-ai/managed-plan-form-actions"',
      'export * from "./src/features/workspace-ai/managed-form-canvas-action"',
    ].join("\n"), resolveDir: repo },bundle:true,outfile:bundle,platform:"node",format:"cjs",
      plugins:[{name:"fixture-actor-and-provider",setup(build){build.onResolve({filter:/.*/},args=>Object.hasOwn(shims,args.path)?{path:args.path,namespace:"fixture"}:null)
        build.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents:shims[args.path],resolveDir:repo,loader:"js"}))}}],
      logLevel:"silent",tsconfig:join(repo,"tsconfig.json")})
    Object.assign(globalThis, {planFormFixture:{rpc,context:()=>({user:{id:actor},activeOrg:{orgId:org,role:actor===org?"owner":"staff"}}),
      run:(runId:string)=>{
        if (runId !== generatedRunId || actor !== org) throw new Error("Unknown private generated draft")
        return {id:runId,status:"succeeded",result:{responseKind:"answer",summary:JSON.stringify(generated)}}
      }}})
    const actions = requireFrom(bundle) as typeof import("../../../src/features/workspace-ai/managed-plan-form-actions") & typeof import("../../../src/features/workspace-ai/managed-form-canvas-action")
    return { close, actions, rpc, sql, withRollbackWriteHold, org, recordGeneration:(runId:string)=>{generatedRunId=runId}, actor:(value:string)=>{actor=value}, id,
      board: () => { const result=rpc("read_workspace_canvas_projection",{}); if(result.error) throw Error(result.error.message); return result.data.state.particleGraph } }
  } catch(error) { close(); throw error }
}
