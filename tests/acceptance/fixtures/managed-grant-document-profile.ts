import { generatedGrantStorage } from "./generated-grant-pdf-storage"
import {
  worksheetFixtureOrg as org,
  worksheetFixtureSql as sql,
  worksheetSqlClient,
} from "./managed-worksheet-http"

/** Only PostgREST's two SELECT chains are translated. PostgreSQL still evaluates
 * the signed-in role, RLS, selected organization and actual subscription. */
export function grantDocumentFixtureClient(viewer = org) {
  return {
    ...worksheetSqlClient(viewer, false),
    from(table: string) {
      const allowed =
        table === "organizations"
          ? [
              "profile",
              "updated_at",
              "user_id",
              "ein",
              "public_slug",
              "is_public",
              "location_lat",
              "location_lng",
            ]
          : table === "subscriptions"
            ? ["status", "metadata", "created_at"]
            : []
      return {
        select(input: string) {
          const fields = input.split(",").map((field) => field.trim())
          if (
            !fields.length ||
            !fields.every((field) => allowed.includes(field))
          )
            throw Error("Unexpected fixture projection")
          return {
            eq(key: string, actor: string) {
              if (key !== "user_id" || actor !== org)
                throw Error("Unexpected fixture actor")
              let predicate = ""
              const result = {
                not(column: string, op: string, value: string) {
                  if (
                    table !== "subscriptions" ||
                    column !== "stripe_subscription_id" ||
                    op !== "ilike" ||
                    value !== "stub_%"
                  )
                    throw Error("Unexpected fixture filter")
                  predicate = " and stripe_subscription_id not ilike 'stub_%'"
                  return result
                },
                order(column: string, opts: { ascending: boolean }) {
                  if (column !== "created_at" || opts.ascending !== false)
                    throw Error("Unexpected fixture sort")
                  predicate += " order by created_at desc"
                  return result
                },
                limit(count: number) {
                  if (count !== 1) throw Error("Unexpected fixture limit")
                  return result
                },
                abortSignal() {
                  return result
                },
                async maybeSingle() {
                  const raw =
                    sql(`set role authenticated;set request.jwt.claim.sub='${viewer}';set request.jwt.claim.role='authenticated';
          select row_to_json(v) from (select ${fields.join(",")} from public.${table} where user_id='${org}' ${predicate} limit 1) v;`)
                  return { data: raw ? JSON.parse(raw) : null, error: null }
                },
              }
              return result
            },
          }
        },
      }
    },
  }
}

let interruptedPresentationRequest: string | undefined
export function interruptPresentationCommitOnce(requestId: string) {
  interruptedPresentationRequest = requestId
}

export function grantDocumentAdminFixtureClient(actor: string) {
  const admin = worksheetSqlClient(actor, true)
  return {
    ...admin,
    ...generatedGrantStorage(actor),
    rpc(name: string, args: Record<string, unknown>) {
      if (name === "manage_generated_grant_file" && args.p_format === "pptx" && args.p_action === "commit" &&
          interruptedPresentationRequest && args.p_request === interruptedPresentationRequest) {
        interruptedPresentationRequest = undefined
        return Promise.resolve(admin.rpc(name, args)).then(result => result.error ? result : {
          data: null, error: { code: "08006", message: "Synthetic acknowledgement lost after commit" },
        })
      }
      if (name !== "read_workspace_ai_document_copy_sources")
        return admin.rpc(name, args)
      const ids = args.p_section_ids
      if (
        !/^[a-f0-9-]{36}$/.test(actor) ||
        args.p_actor_id !== actor ||
        args.p_org_id !== org ||
        !Array.isArray(ids) ||
        !ids.length ||
        ids.some(
          (id) =>
            typeof id !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(id)
        )
      )
        throw Error("Unexpected document source scope")
      const text =
        sql(`set role service_role;set request.jwt.claim.role='service_role';set request.headers='{"x-coach-house-actor-id":"${actor}"}';
      select public.read_workspace_ai_document_copy_sources('${org}','${actor}',array[${ids.map((id) => "'" + id + "'").join(",")}]::text[]);`)
      return Promise.resolve({ data: JSON.parse(text), error: null })
    },
  }
}
