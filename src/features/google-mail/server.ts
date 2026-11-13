import "server-only"
export { mailHandler, mailCallback } from "./server/actions"
// Manual routes exclusively own approval/send. Model consumers receive only
// current-authorized reads, private draft preparation and authorized reopening.
export { searchMail, readMail, saveMailDraft, reopenMail, getMailIdentity } from "./server/service"
export { mailDraftSchema } from "./lib/message"
export type { MailDraft, MailAttachment, MailIdentity, MailProviderMessage, MailRecord } from "./types"
