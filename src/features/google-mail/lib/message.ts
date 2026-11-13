import { createHash } from "node:crypto"
import { z } from "zod"
import { GoogleMailError, type MailDraft } from "../types"

const header = z.string().max(998).refine(value => !/[\r\n\x00-\x1f\x7f]/.test(value))
const address = z.email().max(254).regex(/^[\x21-\x7e]+$/)
const messageId = z.string().regex(/^<[^<>\s@]+@[^<>\s@]+>$/).max(255)
const attachment = z.strictObject({
  name: header.min(1).refine(value => Buffer.byteLength(value, "utf8") <= 120), mimeType: z.string().max(127).regex(/^[\w!#$&^.+-]+\/[\w!#$&^.+-]+$/),
  data: z.string().max(8 * 1024 * 1024).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
  contentId: z.string().regex(/^[A-Za-z0-9_.@-]{1,200}$/).optional(),
})
export const mailDraftSchema = z.strictObject({
  to: z.array(address).max(50), cc: z.array(address).max(50), bcc: z.array(address).max(50),
  subject: header, text: z.string().max(1024 * 1024), html: z.string().max(1024 * 1024).optional(),
  attachments: z.array(attachment).max(20), threadId: z.string().regex(/^[a-f0-9]+$/i).max(128).optional(),
  inReplyTo: messageId.optional(), references: z.array(messageId).max(100).optional(),
}).superRefine((draft, ctx) => {
  if (draft.to.length + draft.cc.length + draft.bcc.length < 1 || draft.to.length + draft.cc.length + draft.bcc.length > 100)
    ctx.addIssue({ code: "custom", message: "Use 1–100 recipients." })
  if (draft.threadId && (!draft.inReplyTo || !draft.references?.length))
    ctx.addIssue({ code: "custom", message: "Replies require original message references." })
  if (!draft.threadId && (draft.inReplyTo || draft.references?.length))
    ctx.addIssue({ code: "custom", message: "Reply references require the original thread." })
  if (draft.attachments.reduce((size, item) => size + item.data.length, 0) > 8 * 1024 * 1024)
    ctx.addIssue({ code: "custom", message: "Attachments exceed the supported size." })
})
export function normalizeGoogleMailInput(value: unknown): MailDraft {
  const result = mailDraftSchema.safeParse(value)
  if (!result.success) throw new GoogleMailError("invalid_draft", 422)
  return result.data
}
const lines = (value: string) => value.match(/.{1,76}/g)?.join("\r\n") ?? ""
const encoded = (value: string) => lines(Buffer.from(value, "utf8").toString("base64"))
function encodedSubject(value: string) {
  const words: string[] = []; let part = ""
  for (const character of value) {
    if (Buffer.byteLength(part + character, "utf8") > 42) { words.push(part); part = "" }
    part += character
  }
  words.push(part)
  return words.map(word => `=?UTF-8?B?${Buffer.from(word).toString("base64")}?=`).join("\r\n ")
}
const textPart = (kind: "plain" | "html", value: string) =>
  `Content-Type: text/${kind}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${encoded(value)}`
export const mailDigest = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex")

/** Pure deterministic serialization: no provider drafts, dropped attachments or implicit edits. */
export function composeMail(draftInput: MailDraft, from: string, id: string) {
  const draft = normalizeGoogleMailInput(draftInput)
  if (!address.safeParse(from).success || !messageId.safeParse(id).success) throw new GoogleMailError("invalid_sender", 422)
  const boundary = "ch-" + mailDigest(JSON.stringify({ draft, from, id })).slice(0, 40)
  let body = textPart("plain", draft.text)
  if (draft.html !== undefined) body = `Content-Type: multipart/alternative; boundary="${boundary}-alt"\r\n\r\n--${boundary}-alt\r\n${body}\r\n--${boundary}-alt\r\n${textPart("html", draft.html)}\r\n--${boundary}-alt--`
  if (draft.attachments.length) {
    const parts = draft.attachments.map(item => {
      const name = encodeURIComponent(item.name).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase())
      return `Content-Type: ${item.mimeType}\r\nContent-Disposition: ${item.contentId ? "inline" : "attachment"}; filename*=UTF-8''${name}\r\n${item.contentId ? `Content-ID: <${item.contentId}>\r\n` : ""}Content-Transfer-Encoding: base64\r\n\r\n${lines(item.data)}`
    })
    body = `Content-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n--${boundary}\r\n${[body, ...parts].join(`\r\n--${boundary}\r\n`)}\r\n--${boundary}--`
  }
  const headers = [`From: ${from}`, `To: ${draft.to.join(",\r\n ")}`, ...(draft.cc.length ? [`Cc: ${draft.cc.join(",\r\n ")}`] : []), ...(draft.bcc.length ? [`Bcc: ${draft.bcc.join(",\r\n ")}`] : []),
    // Encode all subjects, including ASCII; reject control characters before encoding.
    `Subject: ${encodedSubject(draft.subject)}`, `Message-ID: ${id}`, "MIME-Version: 1.0",
    ...(draft.inReplyTo ? [`In-Reply-To: ${draft.inReplyTo}`, `References: ${draft.references!.join("\r\n ")}`] : [])]
  const raw = Buffer.from(headers.join("\r\n") + "\r\n" + body + "\r\n", "utf8").toString("base64url")
  if (raw.length > 8 * 1024 * 1024) throw new GoogleMailError("message_too_large", 422)
  return { raw, digest: mailDigest(raw), messageId: id }
}
