import "server-only"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { GoogleMailError, type MailConnection, type MailDraft, type MailIdentity, type MailRecord } from "../types"

type Actor = Pick<MailIdentity, "actorId" | "orgId">
/** Service-only RPC; actor and organization must come from authenticated route context. */
export async function mailStore(identity: Actor, command: Record<string, unknown>): Promise<unknown> {
  const client = createSupabaseAdminClient({ actorId: identity.actorId })
  const rpc = client.rpc.bind(client) as unknown as (name: "google_mail_command", args: {
    p_actor_id: string; p_org_id: string; p_command: Record<string, unknown>
  }) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>
  const { data, error } = await rpc("google_mail_command", {
    p_actor_id: identity.actorId, p_org_id: identity.orgId, p_command: command,
  })
  if (error) {
    const known = new Set(["invalid", "invalid_state", "invalid_connection", "invalid_approval", "invalid_receipt", "forbidden", "connection_changed", "reconnect_required", "draft_unavailable", "draft_conflict", "dispatch_locked", "approval_required", "invalid_transition", "receipt_conflict"])
    const code = known.has(error.message ?? "") ? error.message! : "storage_unavailable"
    throw new GoogleMailError(code, error.code === "42501" ? 403 : ["40001", "55000"].includes(error.code ?? "") ? 409 : error.code === "22023" ? 400 : 503)
  }
  return data
}
export async function getMailConnection(actorId: string, orgId: string): Promise<MailConnection | null> {
  return await mailStore({ actorId, orgId }, { op: "connection" }) as MailConnection | null
}
export type MailRecordPage = {
  records: (Pick<MailRecord, "id" | "revision" | "state" | "updatedAt"> & { subject: string })[]
  nextCursor: string | null
}
export async function listMailRecords(identity: MailIdentity, cursor?: string): Promise<MailRecordPage> {
  return await mailStore(identity, { op: "list", identity, ...(cursor ? { cursor } : {}) }) as MailRecordPage
}
export async function getMailRecord(identity: MailIdentity, id: string): Promise<MailRecord> {
  return await mailStore(identity, { op: "get", identity, id }) as MailRecord
}
export async function createMailRecord(identity: MailIdentity, id: string, draft: MailDraft): Promise<MailRecord> {
  return await mailStore(identity, { op: "create", identity, id, draft }) as MailRecord
}
export async function editMailRecord(identity: MailIdentity, id: string, revision: number, draft: MailDraft): Promise<MailRecord> {
  return await mailStore(identity, { op: "edit", identity, id, revision, draft }) as MailRecord
}
export async function approveMailRecord(identity: MailIdentity, id: string, revision: number, approval: { raw: string; digest: string; messageId: string }): Promise<MailRecord> {
  return await mailStore(identity, { op: "approve", identity, id, revision, ...approval }) as MailRecord
}
export async function claimMailRecord(identity: MailIdentity, id: string, revision: number, digest: string): Promise<{ record: MailRecord; claimed: boolean }> {
  return await mailStore(identity, { op: "claim", identity, id, revision, digest }) as { record: MailRecord; claimed: boolean }
}
export async function settleMailRecord(identity: MailIdentity, id: string, digest: string, receipt: { state: "unknown" | "accepted" | "sent"; providerMessageId?: string; providerThreadId?: string }): Promise<MailRecord> {
  return await mailStore(identity, { op: "settle", identity, id, digest, ...receipt }) as MailRecord
}
