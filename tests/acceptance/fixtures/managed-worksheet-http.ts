import { execFileSync } from "node:child_process"

export const worksheetFixtureOrg = "10000000-0000-4000-8000-000000000001"
export const worksheetFixtureSocket = process.env.MANAGED_WORKSHEET_TEST_SOCKET
const roleSql = (actor: string, service: boolean, compiler = false) => {
  if (actor !== worksheetFixtureOrg) throw Error("Unknown synthetic actor")
  const role = service ? "service_role" : "authenticated"
  return `set role ${role}; set request.jwt.claim.role='${role}'; set request.jwt.claim.sub='${actor}';
    set request.headers='{"x-coach-house-actor-id":"${actor}"${compiler ? ', "x-coach-house-board-write":"particle-compiler-v1"' : ""}}';`
}
const literal = (value: unknown) => {
  if (value === null || value === undefined) return "null"
  const raw = typeof value === "object" ? JSON.stringify(value) : String(value)
  return "'" + raw.replaceAll("'", "''") + "'"
}
export function worksheetFixtureSql(sql: string) {
  const port = process.env.MANAGED_WORKSHEET_TEST_PORT
  if (
    !worksheetFixtureSocket?.startsWith("/tmp/ch-managed-worksheet-http-") ||
    !port ||
    !/^\d{4,5}$/.test(port)
  )
    throw Error("A dedicated local managed worksheet fixture is required")
  return execFileSync(
    "psql",
    [
      "-XqAt",
      "-v",
      "ON_ERROR_STOP=1",
      "--set=VERBOSITY=verbose",
      "-h",
      worksheetFixtureSocket,
      "-p",
      port,
      "-U",
      "postgres",
      "-d",
      "workspace_sharing_fixture_worksheet_http",
    ],
    {
      input: sql,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        PGOPTIONS:
          "-c statement_timeout=5000 -c timezone=UTC -c coach_house.workspace_sharing_fixture=isolated-test-only",
      },
    }
  ).trim()
}
// Replace the PostgREST transport only. All RPC bodies, roles, bindings and
// persisted results execute on the same isolated PostgreSQL instance.
export function worksheetSqlClient(actor: string, service: boolean) {
  return {
    auth: {
      getUser: async () => ({ data: { user: { id: actor } }, error: null }),
    },
    from(table: string) {
      if (!service || table !== "organization_workspace_boards")
        throw Error("Unsupported fixture table")
      return {
        select: (columns: string) => ({
          eq: (field: string, id: string) => ({
            maybeSingle: async () => {
              if (
                columns !== "state, updated_at" ||
                field !== "org_id" ||
                id !== actor
              )
                throw Error("Unexpected board read")
              const raw = worksheetFixtureSql(
                `select to_jsonb(b)::text from (select state, updated_at from public.organization_workspace_boards where org_id=${literal(id)}) b`
              )
              return { data: raw ? JSON.parse(raw) : null, error: null }
            },
          }),
        }),
      }
    },
    rpc(name: string, args: Record<string, unknown>) {
      if (
        !/^[a-z_]+$/.test(name) ||
        Object.keys(args).some((key) => !/^p_[a-z][a-z0-9_]*$/.test(key))
      )
        throw Error("Invalid test RPC")
      const parameters = Object.entries(args)
        .map(
          ([key, value]) =>
            `${key}=>${key === "p_record_ids" && Array.isArray(value) ? "array[" + value.map(literal).join(",") + "]::text[]" : literal(value)}`
        )
        .join(",")
      const call = async (compiler = false) => {
        try {
          const text = worksheetFixtureSql(
            roleSql(actor, service, compiler) +
              `select to_jsonb(public.${name}(${parameters}))::text;`
          )
          return { data: text ? JSON.parse(text) : null, error: null }
        } catch (error) {
          const message = String((error as { stderr?: string }).stderr ?? error)
          return {
            data: null,
            error: {
              code: message.match(/ERROR:\s+([0-9A-Z]{5}):/)?.[1] ?? "PGRST000",
              message,
            },
          }
        }
      }
      let result: ReturnType<typeof call> | undefined
      const invoke = (compiler = false) => (result ??= call(compiler))
      return {
        then: <A, B>(
          onSuccess: (value: Awaited<ReturnType<typeof call>>) => A,
          onReject: (reason: unknown) => B
        ) => invoke().then(onSuccess, onReject),
        abortSignal: () => invoke(),
        setHeader: (key: string, value: string) => {
          if (
            key !== "x-coach-house-board-write" ||
            value !== "particle-compiler-v1"
          )
            throw Error("Unexpected board header")
          return invoke(true)
        },
      }
    },
  }
}
