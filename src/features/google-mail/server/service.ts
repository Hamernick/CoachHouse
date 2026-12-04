import "server-only"
import { GoogleMailError, type MailConnection, type MailDraft, type MailIdentity, type MailRecord } from "../types"
import { composeMail, normalizeGoogleMailInput } from "../lib/message"
import { inspectMail, matchesMailReceipt, replyToMail } from "../lib/reviewed-action"
import { getMailConnection, getMailRecord, createMailRecord, editMailRecord, approveMailRecord, claimMailRecord, settleMailRecord, listMailRecords } from "./store"
import { mailAccessToken } from "./oauth"
import { listMailMessages, readMailMessage, readMailThread, sendMailMessage } from "./google-api"
import { mailConfigured } from "./config"
type Actor = { actorId: string; orgId: string }
function mailIdentity(actor: Actor, connection: MailConnection): MailIdentity {
  return { actorId: actor.actorId, orgId: actor.orgId, subject: connection.subject, email: connection.email, connectionRevision: connection.revision }
}
export async function currentMailIdentity(actor: Actor) {
  const connection = await getMailConnection(actor.actorId, actor.orgId)
  if (!connection || connection.status !== "connected") throw new GoogleMailError("reconnect_required", 409)
  return { connection, identity: mailIdentity(actor, connection) }
}
async function recheck(identity: MailIdentity) {
  const current = await currentMailIdentity(identity)
  if (JSON.stringify(current.identity) !== JSON.stringify(identity)) throw new GoogleMailError("connection_changed", 409)
}
export async function mailSummary(actor: Actor, cursor?: string) {
  if (!mailConfigured()) return { configured: false, connected: false, email: null, orgId: actor.orgId, records: [], nextCursor: null }
  const connection = await getMailConnection(actor.actorId, actor.orgId)
  if (!connection || connection.status !== "connected") return { configured: true, connected: false, email: null, orgId: actor.orgId, records: [], nextCursor: null }
  const identity = mailIdentity(actor, connection)
  try { await mailAccessToken(connection) } catch (error) {
    if (!(error instanceof GoogleMailError) || !["reconnect_required", "permission_required"].includes(error.code)) throw error
    await recheck(identity)
    return { configured: true, connected: false, email: null, orgId: actor.orgId, records: [], nextCursor: null }
  }
  await recheck(identity)
  const history = await listMailRecords(identity, cursor)
  await recheck(identity)
  return { configured: true, connected: true, email: connection.email, orgId: actor.orgId, ...history }
}
export function publicMailRecord(record: MailRecord) { const { raw: _raw, ...result } = record; return result }
export async function searchMail(actor: Actor, query: string, pageToken?: string, signal?: AbortSignal) {
  const { identity, connection } = await currentMailIdentity(actor), token = await mailAccessToken(connection)
  await recheck(identity)
  const result = await listMailMessages(token, query, pageToken, signal)
  await recheck(identity)
  return result
}
export async function readMail(actor: Actor, id: string, signal?: AbortSignal) {
  const { identity, connection } = await currentMailIdentity(actor), token = await mailAccessToken(connection)
  await recheck(identity)
  const message = await readMailMessage(token, id, signal)
  let display: Awaited<ReturnType<typeof replyToMail>> | { unavailableReason: string }
  try { display = await replyToMail(message, identity.email) } catch (error) {
    if (!(error instanceof GoogleMailError) || !["unsupported_message", "message_too_large"].includes(error.code)) throw error
    display = { unavailableReason: error.code }
  }
  await recheck(identity)
  return { message, ...display }
}
export async function saveMailDraft(actor: Actor, id: string, input: unknown, revision?: number) {
  const { identity, connection } = await currentMailIdentity(actor)
  await mailAccessToken(connection)
  await recheck(identity)
  const draft = normalizeGoogleMailInput(input)
  const record = revision === undefined ? await createMailRecord(identity, id, draft) : await editMailRecord(identity, id, revision, draft)
  await recheck(identity)
  return record
}
async function verifyReply(identity: MailIdentity, token: string, draft: MailDraft) {
  if (!draft.threadId) return
  const thread = await readMailThread(token, draft.threadId)
  const messages = await Promise.all(thread.messages.map(inspectMail))
  const source = messages.find(message => message.messageId === draft.inReplyTo)
  if (!source || source.subject !== draft.subject || !draft.references?.includes(source.messageId)) throw new GoogleMailError("stale_reply", 409)
  await recheck(identity)
}
export async function approveMail(actor: Actor, id: string, revision: number) {
  const { identity, connection } = await currentMailIdentity(actor)
  const record = await getMailRecord(identity, id)
  if (record.revision !== revision) throw new GoogleMailError("draft_conflict", 409)
  if (record.identity.connectionRevision !== identity.connectionRevision) throw new GoogleMailError("connection_changed", 409)
  const token = await mailAccessToken(connection)
  await verifyReply(identity, token, record.draft)
  await recheck(identity)
  const approved = await approveMailRecord(identity, id, revision, composeMail(record.draft, identity.email, record.messageId))
  await recheck(identity)
  return approved
}
function isMailAuthorityError(error: unknown): error is GoogleMailError {
  return error instanceof GoogleMailError && ["unauthorized", "forbidden", "workspace_changed", "connection_changed", "reconnect_required", "permission_required"].includes(error.code)
}
export async function sendMail(actor: Actor, id: string, revision: number, digest: string, signal?: AbortSignal) {
  const { identity, connection } = await currentMailIdentity(actor)
  const token = await mailAccessToken(connection)
  await recheck(identity)
  signal?.throwIfAborted()
  const claim = await claimMailRecord(identity, id, revision, digest)
  if (!claim.claimed) {
    await recheck(identity)
    return claim.record
  }
  // Once claimed, even interruption before HTTP is retained: no lease expiry can resend.
  let sent: { id: string; threadId: string }
  try {
    await recheck(identity)
    if (!claim.record.raw) throw new GoogleMailError("invalid_approval")
    sent = await sendMailMessage(token, claim.record.raw, claim.record.draft.threadId, signal)
  } catch (error) {
    let failure = error
    try { await settleMailRecord(identity, id, digest, { state: "unknown" }) }
    catch (settlementError) {
      if (!isMailAuthorityError(failure) && isMailAuthorityError(settlementError)) failure = settlementError
    }
    // Authority denial hides retained client content; it never releases the claim.
    throw isMailAuthorityError(failure) ? failure : new GoogleMailError("send_unknown", 409)
  }
  // Lost persistence response leaves dispatching, not a retryable draft.
  let record: MailRecord
  try { record = await settleMailRecord(identity, id, digest, { state: "accepted", providerMessageId: sent.id, providerThreadId: sent.threadId }) }
  catch (error) { throw isMailAuthorityError(error) ? error : new GoogleMailError("send_unknown", 409) }
  // Disclosure denial must not rewrite a persisted receipt or hide access loss
  // behind send_unknown: the client must clear its private mailbox view.
  await recheck(identity)
  return record
}
export async function recoverMail(actor: Actor, id: string, signal?: AbortSignal) {
  const { identity, connection } = await currentMailIdentity(actor)
  const token = await mailAccessToken(connection)
  await recheck(identity)
  const record = await getMailRecord(identity, id)
  await recheck(identity)
  if (!["dispatching", "unknown", "accepted", "sent"].includes(record.state)) return record
  let ids: string[]
  if (record.providerMessageId) ids = [record.providerMessageId]
  else {
    const found = await listMailMessages(token, `in:sent rfc822msgid:${record.messageId}`, undefined, signal)
    // Incomplete or multiple results cannot establish unique positive evidence.
    await recheck(identity)
    if (found.nextPageToken || found.messages.length !== 1) return record
    ids = found.messages.map(message => message.id)
  }
  const message = await readMailMessage(token, ids[0], signal)
  const matches = await matchesMailReceipt(record, message)
  await recheck(identity)
  if (!matches) return record
  const settled = await settleMailRecord(identity, id, record.digest!, { state: "sent", providerMessageId: message.id, providerThreadId: message.threadId })
  await recheck(identity)
  return settled
}
export async function reopenMail(actor: Actor, id: string) {
  const { identity, connection } = await currentMailIdentity(actor)
  await mailAccessToken(connection)
  const record = await getMailRecord(identity, id)
  await recheck(identity)
  return record
}

/** Public connector identity for shared capability consumers; never returns credentials. */
export async function getMailIdentity(actor: Actor) {
  const { identity, connection } = await currentMailIdentity(actor)
  await mailAccessToken(connection)
  await recheck(identity)
  return identity
}
