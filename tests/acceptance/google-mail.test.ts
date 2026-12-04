import { beforeEach, describe, expect, it, vi } from "vitest"
import { GoogleMailError, type MailConnection, type MailDraft, type MailIdentity, type MailRecord } from "@/features/google-mail/types"
import { composeMail, normalizeGoogleMailInput } from "@/features/google-mail/lib/message"
import { inspectMail, matchesMailReceipt } from "@/features/google-mail/lib/reviewed-action"
vi.mock("server-only", () => ({}))
const mocks = vi.hoisted(() => ({ store: { getMailConnection: vi.fn(), getMailRecord: vi.fn(), createMailRecord: vi.fn(), editMailRecord: vi.fn(), approveMailRecord: vi.fn(), claimMailRecord: vi.fn(), settleMailRecord: vi.fn(), listMailRecords: vi.fn() }, token: vi.fn(), provider: { listMailMessages: vi.fn(), readMailMessage: vi.fn(), readMailThread: vi.fn(), sendMailMessage: vi.fn() } }))
vi.mock("@/features/google-mail/server/store", () => mocks.store)
vi.mock("@/features/google-mail/server/oauth", () => ({ mailAccessToken: mocks.token }))
vi.mock("@/features/google-mail/server/google-api", () => mocks.provider)
vi.mock("@/features/google-mail/server/config", () => ({ mailConfigured: () => true }))
import { approveMail, sendMail, recoverMail, readMail, searchMail, saveMailDraft, reopenMail, mailSummary, getMailIdentity } from "@/features/google-mail/server/service"
const actor = { actorId: "10000000-0000-4000-8000-000000000001", orgId: "10000000-0000-4000-8000-000000000002" }
const identity: MailIdentity = { ...actor, subject: "subject", email: "sender@example.org", connectionRevision: "rev1" }
const draft = (): MailDraft => ({ to: ["to@example.org"], cc: ["cc@example.org"], bcc: ["bcc@example.org"], subject: "Résumé — hello", text: "Hello\nSecond line", html: "<p>Hello</p><img src=\"cid:pic\">", attachments: [{ name: "résumé.bin", mimeType: "application/octet-stream", data: Buffer.from([0, 1, 255, 13, 10]).toString("base64") }, { name: "pic.png", mimeType: "image/png", data: "YWJj", contentId: "pic" }] })
let record: MailRecord
let connection: MailConnection
beforeEach(() => {
  vi.resetAllMocks()
  connection = { actorId: actor.actorId, subject: identity.subject, email: identity.email, revision: identity.connectionRevision, status: "connected", scopes: [], refreshSecret: {} }
  record = { id: "10000000-0000-4000-8000-000000000003", revision: 1, identity: { ...identity }, draft: draft(), state: "draft", raw: null, digest: null, messageId: "<stable@coachhouse.invalid>", providerMessageId: null, providerThreadId: null, updatedAt: "2026-11-13T00:00:00Z" }
  mocks.store.getMailConnection.mockImplementation(async () => structuredClone(connection))
  mocks.store.getMailRecord.mockImplementation(async () => structuredClone(record))
  mocks.token.mockResolvedValue("token")
  mocks.store.approveMailRecord.mockImplementation(async (_i, _id, revision, approval) => {
    if (revision !== record.revision) throw new GoogleMailError("draft_conflict", 409)
    Object.assign(record, approval, { state: "approved" }); return structuredClone(record)
  })
  mocks.store.claimMailRecord.mockImplementation(async (_i, _id, revision, digest) => {
    if (revision !== record.revision || digest !== record.digest) throw new GoogleMailError("approval_required", 409)
    const claimed = record.state === "approved"; if (claimed) record.state = "dispatching"
    return { record: structuredClone(record), claimed }
  })
  mocks.store.settleMailRecord.mockImplementation(async (_i, _id, _digest, receipt) => { Object.assign(record, receipt); return structuredClone(record) })
  mocks.provider.sendMailMessage.mockResolvedValue({ id: "provider1", threadId: "thread1" })
})
describe("Gmail exact reviewed MIME", () => {
  it("round trips all recipients, both bodies, Unicode names and binary/inline attachments", async () => {
    const input = draft(), composed = composeMail(input, identity.email, record.messageId)
    const parsed = await inspectMail({ id: "1", threadId: "2", labelIds: [], raw: composed.raw })
    expect(parsed).toMatchObject({ to: input.to, cc: input.cc, bcc: input.bcc, subject: input.subject, text: input.text, html: input.html, attachments: input.attachments, messageId: record.messageId })
    expect(composeMail(input, identity.email, record.messageId)).toEqual(composed)
  })
  it.each(["to", "cc", "bcc", "subject", "text", "html", "attachments"])("binds changed %s into a different approval digest", field => {
    const original = draft(), changed = structuredClone(original)
    if (["to", "cc", "bcc"].includes(field)) changed[field as "to"] = ["changed@example.org"]
    else if (field === "attachments") changed.attachments[0].data = "eHl6"
    else changed[field as "text"] = "changed"
    expect(composeMail(changed, identity.email, record.messageId).digest).not.toBe(composeMail(original, identity.email, record.messageId).digest)
  })
  it.each(["subject", "to", "name"])("refuses header injection through %s", field => {
    const input = draft()
    if (field === "subject") input.subject = "Hello\r\nBcc: other@example.org"
    if (field === "to") input.to = ["to@example.org\r\nBcc: other@example.org"]
    if (field === "name") input.attachments[0].name = "x\r\nContent-Type: text/html"
    expect(() => normalizeGoogleMailInput(input)).toThrow("invalid_draft")
  })
  it("refuses malformed attachment bytes and incomplete reply identity", () => {
    expect(() => normalizeGoogleMailInput({ ...draft(), attachments: [{ name: "x", mimeType: "text/plain", data: "truncated!" }] })).toThrow()
    expect(() => normalizeGoogleMailInput({ ...draft(), threadId: "abc123" })).toThrow()
    expect(() => normalizeGoogleMailInput({ ...draft(), attachments: [{ name: "x", mimeType: "text/" + "a".repeat(1000), data: "YWJj" }] })).toThrow()
  })
  it("folds long Unicode subjects and recipients without changing their values", async () => {
    const input = { ...draft(), subject: "界".repeat(300), to: Array.from({ length: 50 }, (_, index) => `${index}${"x".repeat(60)}@example.org`) }
    const composed = composeMail(input, identity.email, record.messageId)
    const source = Buffer.from(composed.raw, "base64url").toString("utf8")
    expect(source.split("\r\n").every(line => Buffer.byteLength(line) <= 998)).toBe(true)
    expect((source.match(/=\?UTF-8\?B\?[^?]*\?=/g) ?? []).every(word => word.length <= 75)).toBe(true)
    expect(await inspectMail({ id: "1", threadId: "2", labelIds: [], raw: composed.raw })).toMatchObject({ subject: input.subject, to: input.to })
  })
  it("displays an HTML-only source as safe text without changing its original", async () => {
    const raw = Buffer.from('From: one@example.org\r\nTo: two@example.org\r\nSubject: HTML\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n<p>Hello reader</p><img src="https://external.invalid/tracker">').toString("base64url")
    const result = await inspectMail({ id: "1", threadId: "2", labelIds: [], raw })
    expect(result.text).toContain("Hello reader")
    expect(result.text).not.toContain("<p>")
  })
  it("requires unique positive Sent content evidence, not just a Message-ID", async () => {
    Object.assign(record, composeMail(record.draft, identity.email, record.messageId))
    const message = { id: "provider1", threadId: "thread1", labelIds: ["SENT"], raw: record.raw! }
    expect(await matchesMailReceipt(record, message)).toBe(true)
    expect(await matchesMailReceipt(record, { ...message, labelIds: [] })).toBe(false)
    expect(await matchesMailReceipt(record, { ...message, raw: composeMail({ ...draft(), to: ["other@example.org"] }, identity.email, record.messageId).raw })).toBe(false)
  })
})
describe("Gmail reviewed service and recovery", () => {
  describe.each(["connection_changed", "reconnect_required", "forbidden"])("late %s disclosure denial", code => {
    function loseAccess() {
      if (code === "connection_changed") connection.revision = "replacement"
      else if (code === "reconnect_required") connection.status = "reconnect_required"
      else mocks.store.getMailConnection.mockRejectedValue(new GoogleMailError("forbidden", 403))
    }
    it.each(["create", "edit", "approve"] as const)("withholds a committed %s response", async operation => {
      const write = operation === "create" ? mocks.store.createMailRecord : operation === "edit" ? mocks.store.editMailRecord : mocks.store.approveMailRecord
      write.mockImplementation(async () => {
        record.state = operation === "approve" ? "approved" : "draft"
        loseAccess()
        return structuredClone(record)
      })
      const result = operation === "approve" ? approveMail(actor, record.id, 1) : saveMailDraft(actor, record.id, draft(), operation === "edit" ? 1 : undefined)
      await expect(result).rejects.toThrow(code)
      expect(write).toHaveBeenCalledOnce()
      expect(record.state).toBe(operation === "approve" ? "approved" : "draft")
      expect(mocks.provider.sendMailMessage).not.toHaveBeenCalled()
    })
    it.each(["send", "recover", "replay"] as const)("withholds %s receipts without undoing the effect or enabling another send", async operation => {
      const approved = await approveMail(actor, record.id, 1)
      if (operation === "replay") {
        record.state = "accepted"
        mocks.store.claimMailRecord.mockImplementationOnce(async () => {
          loseAccess()
          return { claimed: false, record: structuredClone(record) }
        })
      } else {
        if (operation === "recover") {
          record.state = "unknown"
          mocks.provider.listMailMessages.mockResolvedValue({ messages: [{ id: "provider1" }] })
          mocks.provider.readMailMessage.mockResolvedValue({ id: "provider1", threadId: "thread1", labelIds: ["SENT"], raw: approved.raw })
        }
        mocks.store.settleMailRecord.mockImplementation(async (_identity, _id, _digest, receipt) => {
          Object.assign(record, receipt)
          loseAccess()
          return structuredClone(record)
        })
      }
      const result = operation === "recover" ? recoverMail(actor, record.id) : sendMail(actor, record.id, 1, approved.digest!)
      await expect(result).rejects.toThrow(code)
      const expectedState = operation === "recover" ? "sent" : "accepted"
      expect(record.state).toBe(expectedState)
      expect(mocks.store.settleMailRecord).toHaveBeenCalledTimes(operation === "replay" ? 0 : 1)
      // Restore the same authority and replay the original command: no new dispatch.
      connection.revision = identity.connectionRevision; connection.status = "connected"
      mocks.store.getMailConnection.mockImplementation(async () => structuredClone(connection))
      expect((await sendMail(actor, record.id, 1, approved.digest!)).state).toBe(expectedState)
      expect(mocks.provider.sendMailMessage).toHaveBeenCalledTimes(operation === "send" ? 1 : 0)
    })
  })
  it("approves exact saved bytes then sends once across simultaneous requests and replays", async () => {
    const approved = await approveMail(actor, record.id, 1)
    await Promise.all([sendMail(actor, record.id, 1, approved.digest!), sendMail(actor, record.id, 1, approved.digest!)])
    await sendMail(actor, record.id, 1, approved.digest!)
    expect(mocks.provider.sendMailMessage).toHaveBeenCalledTimes(1)
    expect(mocks.provider.sendMailMessage).toHaveBeenCalledWith("token", approved.raw, undefined, undefined)
    expect(record.state).toBe("accepted")
  })
  it("rejects stale review before approving or sending", async () => {
    record.revision = 2
    await expect(approveMail(actor, record.id, 1)).rejects.toThrow("draft_conflict")
    expect(mocks.store.approveMailRecord).not.toHaveBeenCalled()
    expect(mocks.provider.sendMailMessage).not.toHaveBeenCalled()
  })
  it("requires reapproval after reconnect", async () => {
    connection.revision = "reconnected"
    await expect(approveMail(actor, record.id, 1)).rejects.toThrow("connection_changed")
    expect(mocks.store.approveMailRecord).not.toHaveBeenCalled()
  })
  it("refuses revoked access before disclosure, draft save, review or dispatch", async () => {
    mocks.token.mockRejectedValue(new GoogleMailError("reconnect_required", 409))
    await expect(readMail(actor, "id")).rejects.toThrow("reconnect_required")
    await expect(searchMail(actor, "in:inbox")).rejects.toThrow("reconnect_required")
    await expect(saveMailDraft(actor, record.id, draft())).rejects.toThrow("reconnect_required")
    await expect(reopenMail(actor, record.id)).rejects.toThrow("reconnect_required")
    await expect(approveMail(actor, record.id, 1)).rejects.toThrow("reconnect_required")
    await expect(sendMail(actor, record.id, 1, "bad")).rejects.toThrow("reconnect_required")
    expect(mocks.provider.sendMailMessage).not.toHaveBeenCalled()
  })
  it("blocks disclosure when connection changes during a provider read", async () => {
    mocks.provider.listMailMessages.mockImplementation(async () => { connection.revision = "changed"; return { messages: [] } })
    await expect(searchMail(actor, "in:inbox")).rejects.toThrow("connection_changed")
  })
  it("binds mailbox history and its access token to the same connection after an account switch", async () => {
    const original = structuredClone(connection)
    connection = { ...connection, email: "replacement@example.org", subject: "replacement", revision: "rev2" }
    mocks.store.getMailConnection.mockResolvedValueOnce(original)
    await expect(mailSummary(actor)).rejects.toThrow("connection_changed")
    expect(mocks.token).toHaveBeenCalledWith(original)
    expect(mocks.store.listMailRecords).not.toHaveBeenCalled()
  })
  it.each(["draft", "approved", "dispatching", "unknown", "accepted", "sent"] as const)("denies recovery of %s before loading private content when provider authority is revoked", async state => {
    record.state = state
    mocks.token.mockRejectedValue(new GoogleMailError("reconnect_required", 409))
    await expect(recoverMail(actor, record.id)).rejects.toThrow("reconnect_required")
    expect(mocks.store.getMailRecord).not.toHaveBeenCalled()
    expect(mocks.store.settleMailRecord).not.toHaveBeenCalled()
    expect(mocks.provider.listMailMessages).not.toHaveBeenCalled()
    expect(mocks.provider.sendMailMessage).not.toHaveBeenCalled()
  })
  it.each(["draft", "approved"] as const)("rechecks authority before disclosing unchanged %s recovery", async state => {
    record.state = state
    mocks.store.getMailRecord.mockImplementation(async () => {
      connection.revision = "changed"
      return structuredClone(record)
    })
    await expect(recoverMail(actor, record.id)).rejects.toThrow("connection_changed")
    expect(mocks.store.settleMailRecord).not.toHaveBeenCalled()
    expect(mocks.provider.sendMailMessage).not.toHaveBeenCalled()
  })
  it("denies recovery when the connection changes while provider authority is checked", async () => {
    mocks.token.mockImplementation(async () => { connection.revision = "changed"; return "token" })
    await expect(recoverMail(actor, record.id)).rejects.toThrow("connection_changed")
    expect(mocks.store.getMailRecord).not.toHaveBeenCalled()
  })
  it.each(["draft", "approved"] as const)("returns an authorized %s unchanged without dispatch or settlement", async state => {
    record.state = state
    expect(await recoverMail(actor, record.id)).toEqual(record)
    expect(mocks.token).toHaveBeenCalledOnce()
    expect(mocks.store.settleMailRecord).not.toHaveBeenCalled()
    expect(mocks.provider.sendMailMessage).not.toHaveBeenCalled()
  })
  it("keeps a lost send reply unknown with no second dispatch", async () => {
    const approved = await approveMail(actor, record.id, 1)
    mocks.provider.sendMailMessage.mockRejectedValue(new GoogleMailError("send_unknown", 409))
    await expect(sendMail(actor, record.id, 1, approved.digest!)).rejects.toThrow("send_unknown")
    expect(record.state).toBe("unknown")
    await sendMail(actor, record.id, 1, approved.digest!)
    expect(mocks.provider.sendMailMessage).toHaveBeenCalledTimes(1)
  })
  it("keeps a lost receipt-store reply dispatching, never resendable", async () => {
    const approved = await approveMail(actor, record.id, 1)
    mocks.store.settleMailRecord.mockRejectedValue(new Error("database timeout"))
    await expect(sendMail(actor, record.id, 1, approved.digest!)).rejects.toThrow("send_unknown")
    expect(record.state).toBe("dispatching")
    await sendMail(actor, record.id, 1, approved.digest!)
    expect(mocks.provider.sendMailMessage).toHaveBeenCalledTimes(1)
  })
  describe.each(["forbidden", "connection_changed", "reconnect_required"])("send authority failure %s", code => {
    it.each(["postclaim", "accepted receipt", "unknown receipt"])("preserves denial at %s and keeps recovery locked", async stage => {
      const approved = await approveMail(actor, record.id, 1)
      const denial = new GoogleMailError(code, code === "forbidden" ? 403 : 409)
      if (stage === "postclaim") {
        mocks.store.claimMailRecord.mockImplementationOnce(async () => {
          record.state = "dispatching"
          mocks.store.getMailConnection.mockRejectedValue(denial)
          return { claimed: true, record: structuredClone(record) }
        })
      } else if (stage === "unknown receipt") {
        mocks.provider.sendMailMessage.mockRejectedValue(new GoogleMailError("send_unknown", 409))
      }
      mocks.store.settleMailRecord.mockRejectedValue(denial)
      await expect(sendMail(actor, record.id, 1, approved.digest!)).rejects.toBe(denial)
      expect(record.state).toBe("dispatching")
      expect(mocks.store.settleMailRecord).toHaveBeenCalledOnce()
      expect(mocks.store.settleMailRecord.mock.calls[0][3].state).toBe(stage === "accepted receipt" ? "accepted" : "unknown")
      // Restored authority and absent Sent evidence cannot authorize another send.
      mocks.store.getMailConnection.mockImplementation(async () => structuredClone(connection))
      mocks.provider.listMailMessages.mockResolvedValue({ messages: [] })
      expect((await recoverMail(actor, record.id)).state).toBe("dispatching")
      expect((await sendMail(actor, record.id, 1, approved.digest!)).state).toBe("dispatching")
      expect(mocks.provider.sendMailMessage).toHaveBeenCalledTimes(stage === "postclaim" ? 0 : 1)
    })
  })
  it.each([{ messages: [] }, { messages: [{ id: "a" }, { id: "b" }] }, { messages: [{ id: "a" }], nextPageToken: "more" }])("keeps absent/ambiguous/incomplete recovery unknown (%j)", async found => {
    Object.assign(record, composeMail(record.draft, identity.email, record.messageId), { state: "unknown" })
    mocks.provider.listMailMessages.mockResolvedValue(found)
    expect((await recoverMail(actor, record.id)).state).toBe("unknown")
    expect(mocks.provider.sendMailMessage).not.toHaveBeenCalled()
    expect(mocks.store.settleMailRecord).not.toHaveBeenCalled()
  })
  it("withholds unknown recovery data if access changes during empty search", async () => {
    Object.assign(record, composeMail(record.draft, identity.email, record.messageId), { state: "unknown" })
    mocks.provider.listMailMessages.mockImplementation(async () => { connection.revision = "revoked"; return { messages: [] } })
    await expect(recoverMail(actor, record.id)).rejects.toThrow("connection_changed")
  })
  it("allows reconnect from summary without disclosing history on provider revocation", async () => {
    mocks.token.mockRejectedValue(new GoogleMailError("reconnect_required", 409))
    expect(await mailSummary(actor)).toEqual({ configured: true, connected: false, email: null, orgId: actor.orgId, records: [], nextCursor: null })
    expect(mocks.store.listMailRecords).not.toHaveBeenCalled()
  })
  it("recovers a unique exact Sent message and reopens without another send", async () => {
    Object.assign(record, composeMail(record.draft, identity.email, record.messageId), { state: "unknown" })
    mocks.provider.listMailMessages.mockResolvedValue({ messages: [{ id: "provider1", threadId: "thread1" }] })
    mocks.provider.readMailMessage.mockResolvedValue({ id: "provider1", threadId: "thread1", labelIds: ["SENT"], raw: record.raw })
    expect((await recoverMail(actor, record.id)).state).toBe("sent")
    expect((await reopenMail(actor, record.id)).providerMessageId).toBe("provider1")
    expect(mocks.provider.sendMailMessage).not.toHaveBeenCalled()
  })
  it("returns only current credential-free identity for shared consumers", async () => {
    expect(await getMailIdentity(actor)).toEqual(identity)
    expect(await getMailIdentity(actor)).not.toHaveProperty("refreshSecret")
  })
  it("retains the complete original when MIME exceeds supported parser bounds", async () => {
    const raw = Buffer.from(`From: source@example.org\r\nX-Large: ${"a".repeat(70000)}\r\n\r\nOriginal bytes`).toString("base64url")
    mocks.provider.readMailMessage.mockResolvedValue({ id: "1", threadId: "2", labelIds: [], raw })
    const result = await readMail(actor, "1")
    expect(result).toMatchObject({ message: { raw }, unavailableReason: "unsupported_message" })
    expect(result).not.toHaveProperty("replyDraft")
  })
  it("history lists only bounded metadata and retains pagination", async () => {
    const page = { records: [{ id: record.id, revision: 1, subject: record.draft.subject, state: "draft", updatedAt: record.updatedAt }], nextCursor: record.id }
    mocks.store.listMailRecords.mockResolvedValue(page)
    expect(await mailSummary(actor, record.id)).toMatchObject(page)
    expect(mocks.store.listMailRecords).toHaveBeenCalledWith(identity, record.id)
  })
})
