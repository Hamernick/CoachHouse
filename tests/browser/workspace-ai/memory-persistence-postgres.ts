import { accessSync, constants, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { execFileSync, spawnSync } from "node:child_process"
import { join } from "node:path"

export const memoryId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const literal = (value: unknown) => value == null ? "null" : typeof value === "boolean" ? String(value)
  : typeof value === "number" && Number.isSafeInteger(value) ? String(value) : `'${String(value).replaceAll("'", "''")}'`

/** Private fixture cluster only. Identity is supplied by the server session,
 * never by the browser payload. Closure remains a labeled controlled boundary. */
export function startMemoryPostgres(root: string) {
  const bin = process.env.POSTGRES_BINDIR?.trim() || execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim()
  for (const name of ["initdb", "pg_ctl", "psql"]) accessSync(join(bin, name), constants.X_OK)
  const directory = mkdtempSync("/tmp/ch-memory-ui-"), data = join(directory, "data")
  let started = false
  const command = (name: string, args: string[], input?: string) => spawnSync(join(bin, name), args, {
    cwd: root, encoding: "utf8", input, env: { ...process.env, LC_ALL: "C" },
  })
  const checked = (name: string, args: string[], input?: string) => {
    const result = command(name, args, input)
    if (result.status !== 0) throw new Error(`${name}: ${result.stderr || result.stdout || result.error?.message}`)
    return result.stdout.trim()
  }
  const args = ["-h", directory, "-p", "5432", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-Atq"]
  const sql = (input: string) => checked("psql", args, input)
  const file = (path: string) => {
    const input = readFileSync(join(root, path), "utf8")
    // Historical SQL-only fixture IDs are valid PostgreSQL UUIDs but not RFC
    // identities accepted by production Zod schemas. Normalize fixture seeds only.
    sql(path.startsWith("supabase/tests/") ? input.replaceAll("00000000-0000-0000-0000-", "00000000-0000-4000-8000-") : input)
  }
  const stop = () => {
    if (started) checked("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"])
    started = false
    rmSync(directory, { recursive: true, force: true })
  }
  try {
    checked("initdb", ["-D", data, "-A", "trust", "-U", "postgres"])
    checked("pg_ctl", ["-D", data, "-o", `-F -k ${directory} -p 5432 -c listen_addresses=''`, "-l", join(directory, "postgres.log"), "-w", "start"])
    started = true
    file("supabase/tests/google-drive-rls.bootstrap.sql")
    file("supabase/tests/workspace-ai.bootstrap.sql")
    const metering = readFileSync(join(root, "supabase/migrations/20261022120000_workspace_ai_metering.sql"), "utf8")
    sql(metering.slice(metering.indexOf("create function public.can_use_workspace_ai("), metering.indexOf("create function public.reserve_workspace_ai_run(")))
    sql(`create function auth.role() returns text language sql as 'select current_setting(''request.jwt.claim.role'',true)';
      create table fixture_closure(org_id uuid primary key);
      create function public.guard_organization_closure(org uuid) returns void language plpgsql as $$begin
        if exists(select 1 from public.fixture_closure where org_id=org) then raise exception 'Closed';end if;end$$;
      create function public.can_read_workspace_ai(org uuid,actor uuid) returns boolean language sql as
        'select public.can_use_workspace_ai(org,actor) and not exists(select 1 from public.fixture_closure where org_id=org)';`)
    file("supabase/migrations/20261111100000_personal_workspace_memory.sql")
    file("supabase/migrations/20261111110000_organization_workspace_memory.sql")
  } catch (error) { stop(); throw error }
  return {
    directory, sql, stop,
    reset() {
      sql(`truncate public.personal_workspace_memory,public.organization_workspace_memory,public.fixture_closure;
        insert into public.organization_memberships values('${memoryId(1)}','${memoryId(2)}','staff')
        on conflict(org_id,member_id) do update set role='staff';`)
    },
    snapshot() {
      return JSON.parse(sql(`select json_build_object('personal',(select coalesce(json_agg(t order by org_id,user_id),'[]') from public.personal_workspace_memory t),
        'shared',(select coalesce(json_agg(t order by org_id),'[]') from public.organization_workspace_memory t))`))
    },
    rpc(actorId: string, name: string, parameters: Record<string, unknown>) {
      if (!["manage_personal_workspace_memory", "manage_organization_workspace_memory"].includes(name)) throw new Error("Unexpected fixture RPC")
      const values = ["p_org_id", "p_action", "p_revision", "p_entry_id", "p_value", "p_enabled"].map(key => literal(parameters[key]))
      const input = `begin;set local role authenticated;set local request.jwt.claim.role='authenticated';
        select set_config('request.jwt.claim.sub',${literal(actorId)},true);
        select public.${name}(${values.join(",")});commit;`
      const result = command("psql", args, input)
      if (result.status !== 0) return { data: null, error: { code: result.stderr.match(/ERROR:\s+([A-Z0-9]{5}):/)?.[1] ?? "fixture_error" } }
      const row = result.stdout.trim().split("\n").findLast(line => line.startsWith("{"))
      if (!row) throw new Error("Missing canonical Memory RPC result")
      return { data: JSON.parse(row), error: null }
    },
  }
}
