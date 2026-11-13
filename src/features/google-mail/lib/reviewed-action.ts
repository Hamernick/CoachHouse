import { simpleParser, type AddressObject } from "mailparser"
import { GoogleMailError, type MailProviderMessage, type MailRecord } from "../types"
import { normalizeGoogleMailInput } from "./message"
const addresses = (value?: AddressObject | AddressObject[]) => (Array.isArray(value) ? value : value ? [value] : []).flatMap(group => group.value.map(item => item.address ?? ""))
/** Bounded raw source, no remote images, or attachment fetches. */
export async function inspectMail(message: MailProviderMessage) {
  if (message.raw.length > 12 * 1024 * 1024) throw new GoogleMailError("message_too_large", 413)
  const bytes = Buffer.from(message.raw, "base64url")
  if (bytes.length > 8 * 1024 * 1024) throw new GoogleMailError("message_too_large", 413)
  const parsed = await simpleParser(bytes, { skipHtmlToText: false, skipTextToHtml: true, skipImageLinks: true, keepCidLinks: true, keepDeliveryStatus: true, maxHtmlLengthToParse: 1024 * 1024, maxHeadSize: 64 * 1024, maxChildNodes: 100 }).catch(() => { throw new GoogleMailError("unsupported_message", 422) })
  if (parsed.textConversionError) throw new GoogleMailError("unsupported_message", 422)
  if ((parsed.text?.length ?? 0) > 1024 * 1024 || (parsed.html && parsed.html.length > 1024 * 1024) || parsed.attachments.length > 20) throw new GoogleMailError("message_too_large", 413)
  const references = typeof parsed.references === "string" ? [parsed.references] : parsed.references ?? []
  return {
    subject: parsed.subject ?? "", text: parsed.text ?? "", html: parsed.html === false ? undefined : parsed.html,
    from: addresses(parsed.from), to: addresses(parsed.to), cc: addresses(parsed.cc), bcc: addresses(parsed.bcc), replyTo: addresses(parsed.replyTo),
    messageId: parsed.messageId ?? "", threadId: message.threadId, inReplyTo: parsed.inReplyTo, references,
    attachments: parsed.attachments.map(item => ({ name: item.filename ?? "attachment", mimeType: item.contentType, data: item.content.toString("base64"), ...(item.contentId ? { contentId: item.contentId.replace(/^<|>$/g, "") } : {}) })),
  }
}
export async function matchesMailReceipt(record: MailRecord, message: MailProviderMessage) {
  if (!record.raw || !message.labelIds.includes("SENT") || (record.draft.threadId && message.threadId !== record.draft.threadId)) return false
  const [expected, actual] = await Promise.all([inspectMail({ id: "expected", threadId: message.threadId, labelIds: [], raw: record.raw }), inspectMail(message)])
  // Added delivery headers/dates are provider-owned. Every reviewed delivery/content field must match.
  return JSON.stringify(expected) === JSON.stringify(actual)
}
export async function replyToMail(message: MailProviderMessage, sender: string) {
  const display = await inspectMail(message)
  try {
    const to = (display.replyTo.length ? display.replyTo : display.from).filter(email => email !== sender)
    return { display, replyDraft: normalizeGoogleMailInput({ to, cc: [], bcc: [], subject: display.subject, text: "", attachments: [], threadId: message.threadId, inReplyTo: display.messageId, references: [...display.references, display.messageId] }) }
  } catch { return { display } }
}
