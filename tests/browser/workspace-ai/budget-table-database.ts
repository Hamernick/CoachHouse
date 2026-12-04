import { execFileSync } from "node:child_process"
import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { ParticleGraph } from "../../../src/features/workspace-particles"
import type { DepOptimizationOptions } from "vite"

type BundleOptions = NonNullable<DepOptimizationOptions["esbuildOptions"]> & {
  stdin: { contents: string; resolveDir: string }; bundle: boolean; outfile: string; platform: "node"; format: "cjs"
}

// Browser identity, model output and the board transport are controlled. The
// production table action runs over native SQL, while the production particle
// reducer writes the fixture board state into the same disposable database.
export async function budgetTableDatabase() {
  const root = resolve(__dirname, "../../..")
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "ch-budget-table-")))
  const database = "workspace_sharing_fixture_budget_table"
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test", PATH: process.env.PATH, LC_ALL: "C",
    PGOPTIONS: "-c statement_timeout=10000 -c coach_house.workspace_sharing_fixture=isolated-test-only",
  }
  const run = (program: string, args: string[], input?: string) =>
    execFileSync(program, args, { env, input, encoding: "utf8", maxBuffer: 8_000_000, stdio: ["pipe", "pipe", "pipe"] }).trim()
  const conn = ["-h", directory, "-p", "55432", "-U", "postgres"]
  const psql = ["-XqAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", ...conn, "-d", database]
  const sql = (input: string) => run("psql", psql, input)
  const quote = (value: string) => "'" + value.replaceAll("'", "''") + "'"
  let started = false
  const close = () => {
    try { if (started) run("pg_ctl", ["-D", join(directory, "data"), "-m", "fast", "-w", "stop"]) }
    finally { rmSync(directory, { recursive: true, force: true }) }
  }
  try {
    run("initdb", ["--no-locale", "-E", "UTF8", "-A", "trust", "-U", "postgres", "-D", join(directory, "data")])
    run("pg_ctl", ["-D", join(directory, "data"), "-l", join(directory, "server.log"),
      "-o", `-c listen_addresses='' -k '${directory}' -p 55432`, "-w", "start"])
    started = true
    run("createdb", [...conn, database])
    run("psql", [...psql, "-f", join(root, "supabase/tests/workspace-data-views-fixture.sql")])
    sql("select public.fixture_data_views()")
    // This fixture models the owner's default canvas. Named canvases have no grants.
    sql(`create function public.workspace_canvas_actor_can(org uuid, canvas text, actor uuid, capability text)
      returns boolean language sql stable as $$
        select canvas='default' and actor=org and actor=auth.uid() and capability in ('view','edit')
      $$`)
    const organizationId = sql("select public.fixture_form_id(1)")
    const org = quote(organizationId)
    const graph = () => JSON.parse(sql(`select state->'particleGraph' from public.organization_workspace_boards where org_id=${org}`)) as ParticleGraph
    const drafts = new Map<string, unknown>()
    const getAuthorizedDraft = (orgId: string, canvasId: string | null, runId: string) => {
      if (orgId !== organizationId || canvasId !== null || !drafts.has(runId)) throw new Error("Fixture run unavailable")
      return drafts.get(runId)
    }
    const supabase = {
      auth: { getUser: () => ({ data: { user: { id: organizationId } }, error: null }) },
      rpc(name: string, args: { p_command: unknown }) {
        if (name !== "workspace_data_view_command" && name !== "workspace_edit_table_column" && name !== "workspace_budget_grid" && name !== "workspace_workbook" && name !== "workspace_create_budget_grid") throw new Error("Unexpected fixture RPC")
        return { abortSignal() {
          try {
            const data = JSON.parse(sql(`begin; set local role authenticated; set local request.jwt.claim.sub=${org};
              select public.${name}(${quote(JSON.stringify(args.p_command))}::jsonb); commit;`))
            return { data, error: null }
          } catch (cause) {
            const message = String((cause as { stderr?: string }).stderr ?? cause)
            return { data: null, error: { code: message.match(/ERROR:\s+([0-9A-Z]{5}):/)?.[1], message } }
          }
        } }
      },
    }
    const writeBoard = async (input: unknown, canvasId?: string) => {
      if (canvasId !== undefined) throw new Error("Unexpected fixture canvas")
      const previous = graph()
      const result = await actions.applyParticleBatch(previous, input, new Date().toISOString())
      if (!result.ok || result.value.replayed) return result
      const stored = quote(JSON.stringify(result.value.graph))
      const updated = sql(`update public.organization_workspace_boards
        set state=jsonb_set(state,'{particleGraph}',${stored}::jsonb)
        where org_id=${org} and state#>>'{particleGraph,revision}'=${quote(String(previous.revision))} returning 1`)
      if (updated !== "1") throw new Error("Fixture board revision changed")
      return result
    }
    const globals = globalThis as typeof globalThis & { budgetTableFixture?: unknown }
    globals.budgetTableFixture = {
      context: () => ({ user: { id: organizationId }, activeOrg: { orgId: organizationId, role: "owner" }, supabase }),
      board: () => ({ data: { state: { particleGraph: graph() } }, error: null }),
      writeBoard, getAuthorizedDraft, supabase,
    }
    const action = join(root, "src/app/(dashboard)/my-organization/_lib/workspace-budget-table-actions.ts")
    const dataView = join(root, "src/features/workspace-data-views/server/actions.ts")
    const dataViewLib = join(root, "src/features/workspace-data-views/lib/index.ts")
    const budgetPlacement = join(root, "src/features/workspace-ai/lib/managed-budget-table-placement.ts")
    const graphOperations = join(root, "src/features/workspace-particles/lib/graph-operations.ts")
    const graphValidation = join(root, "src/features/workspace-particles/lib/graph-validation.ts")
    const shims: Record<string, string> = {
      "server-only": "",
      "@/lib/auth/request-context": "export function resolveAuthenticatedAppContext(){return globalThis.budgetTableFixture.context()}",
      "@/lib/supabase/server": "export function createSupabaseServerClient(){return globalThis.budgetTableFixture.supabase}",
      "@/lib/organization/particle-board-read": "export function readWorkspaceBoardForProjection(){return globalThis.budgetTableFixture.board()}",
      "@/lib/organization/workspace-canvas-access": "export function assertWorkspaceCanvasAccess() {}",
      "@/features/workspace-ai/server": `export {budgetIdentity, createBudgetViewCommand, managedBudgetTablePlacementInputSchema} from ${JSON.stringify(budgetPlacement)};
        export function readAuthorizedManagedBudgetTable(...args){return globalThis.budgetTableFixture.getAuthorizedDraft(...args)}`,
      "@/features/workspace-data-views": `export * from ${JSON.stringify(dataViewLib)}`,
      "@/features/workspace-data-views/server": `export {runDataViewCommand} from ${JSON.stringify(dataView)}`,
      "@/features/workspace-particles/server": "export function projectParticleGraphAudience(graph){return graph}",
      "./response-source": "export async function runResponseDataView(){return null}",
      "./sheet-source": "export async function runSheetDataView(){return null}",
      "./workspace-particle-write": "export function writeWorkspaceParticleBatch(...args){return globalThis.budgetTableFixture.writeBoard(...args)}",
    }
    const requireFrom = createRequire(realpathSync(join(root, "node_modules/vite/package.json")))
    const esbuild = requireFrom("esbuild") as { build: (options: BundleOptions) => Promise<unknown> }
    const bundle = join(directory, "actions.cjs")
    await esbuild.build({
      stdin: {
        contents: `export {placeManagedBudgetTable} from ${JSON.stringify(action)};
          export {runDataViewCommand} from ${JSON.stringify(dataView)};
          export {applyParticleBatch} from ${JSON.stringify(graphOperations)};
          export {emptyParticleGraph} from ${JSON.stringify(graphValidation)};`,
        resolveDir: root,
      },
      bundle: true, platform: "node", format: "cjs", outfile: bundle, logLevel: "silent", tsconfig: join(root, "tsconfig.json"),
      plugins: [{
        name: "budget-table-browser-fixture",
        setup(build) {
          build.onResolve({ filter: /.*/ }, args => {
            if ((args.path === "./sheet-source" || args.path === "./response-source") && args.importer !== dataView) return null
            return Object.hasOwn(shims, args.path) ? { path: args.path, namespace: "fixture" } : null
          })
          build.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: shims[args.path], resolveDir: root, loader: "js" }))
        },
      }],
    })
    const actions = requireFrom(bundle) as Pick<typeof import("../../../src/app/(dashboard)/my-organization/_lib/workspace-budget-table-actions"), "placeManagedBudgetTable">
      & Pick<typeof import("../../../src/features/workspace-data-views/server/actions"), "runDataViewCommand">
      & Pick<typeof import("../../../src/features/workspace-particles/lib/graph-operations"), "applyParticleBatch">
      & Pick<typeof import("../../../src/features/workspace-particles/lib/graph-validation"), "emptyParticleGraph">
    sql(`update public.organization_workspace_boards
      set state=jsonb_build_object('particleGraph',${quote(JSON.stringify(actions.emptyParticleGraph(organizationId)))}::jsonb)
      where org_id=${org}`)
    return {
      organizationId,
      graph,
      sql,
      close() { delete globals.budgetTableFixture; close() },
      recordDraft(runId: string, draft: unknown) { drafts.set(runId, draft) },
      ...actions,
    }
  } catch (error) { delete (globalThis as { budgetTableFixture?: unknown }).budgetTableFixture; close(); throw error }
}
