export class GoogleMailError extends Error {
  constructor(public code: string, public status = 400) { super(code); this.name = "GoogleMailError" }
}
export type MailAttachment = { name: string; mimeType: string; data: string; contentId?: string }
export type MailDraft = {
  to: string[]; cc: string[]; bcc: string[]; subject: string; text: string;
  html?: string; attachments: MailAttachment[];
  threadId?: string; inReplyTo?: string; references?: string[];
}
export type MailIdentity = { actorId: string; orgId: string; subject: string; email: string; connectionRevision: string }
export type MailState = "draft" | "approved" | "dispatching" | "unknown" | "accepted" | "sent"
export type MailRecord = {
  id: string; revision: number; identity: MailIdentity; draft: MailDraft;
  state: MailState; digest: string | null; raw: string | null; messageId: string;
  providerMessageId: string | null; providerThreadId: string | null; updatedAt: string;
}
export type MailProviderMessage = { id: string; threadId: string; labelIds: string[]; raw: string }
export type MailConnection = {
  actorId: string; subject: string; email: string; revision: string;
  status: "connected" | "reconnect_required"; scopes: string[]; refreshSecret: unknown;
}
export type MailHistoryEntry = Pick<MailRecord, "id" | "revision" | "state" | "updatedAt"> & { subject: string }
export type MailSummary = { configured: boolean; connected: boolean; email: string | null; orgId: string; records: MailHistoryEntry[]; nextCursor: string | null }
