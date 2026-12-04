import { z } from "zod"

// These are authoring limits for native text drafts. No publishing account,
// delivery address, media upload or scheduled action is part of a draft.
const heading = z.string().trim().min(1).max(100).regex(/^[^\r\n\u2028\u2029]+$/u)
const body = z.string().trim().min(1).max(1200)
export const managedEmailDraftSchema = z.strictObject({ kind: z.literal("email_draft"), subject: heading, body })
export const managedCommunicationDraftSchema = z.discriminatedUnion("kind", [
  managedEmailDraftSchema,
  z.strictObject({ kind: z.literal("announcement_draft"), headline: heading, body }),
  z.strictObject({ kind: z.literal("short_social_draft"), title: heading, body }),
])

// Some provider replies place an entire composed email in the ordinary message
// branch. Recognize the subject/body boundary without reinterpreting user prompts.
const subjectHeaders = ["subject:", "**subject:**", "**subject**:"]

export function couldStartEmailDraft(text: string) {
  const start = text.trimStart().slice(0, "**subject:**".length).toLowerCase()
  return subjectHeaders.some(header => header.startsWith(start) || start.startsWith(header))
}

export function emailDraftFromMessage(text: string) {
  const match = /^(?:subject:|\*\*subject:\*\*|\*\*subject\*\*:)[ \t]*([^\r\n]+)\r?\n[ \t]*\r?\n([\s\S]+)$/i.exec(text.trim())
  if (!match || /^(?:to|cc|bcc|from|reply-to):/im.test(match[2])) return null
  const parsed = managedEmailDraftSchema.safeParse({ kind: "email_draft", subject: match[1], body: match[2] })
  if (!parsed.success) return null
  const canonical = JSON.stringify(parsed.data)
  return canonical.length <= 1500 ? canonical : null
}

export const starterEmailDraft = {
  kind: "email_draft", origin: "starter_template",
  subject: "Checking in on [project]",
  body: "Hi [Name],\n\nHow is [project] coming along? I’d appreciate a quick update on what’s working and where you could use a hand.\n\nThanks,\n[Your name]",
} as const

// Origin is accepted on the stored receipt only. Provider reply schemas omit
// this field. Keep older stored starters readable if the default copy changes.
const storedStarter = managedEmailDraftSchema.extend({ origin: z.literal("starter_template") })

export function communicationDocument(value: unknown) {
  const starter = storedStarter.safeParse(value)
  if (starter.success) return { kind: starter.data.kind, title: starter.data.subject, body: starter.data.body, origin: starter.data.origin }
  const parsed = managedCommunicationDraftSchema.safeParse(value)
  if (!parsed.success) return null
  const draft = parsed.data
  const title = draft.kind === "email_draft" ? draft.subject
    : draft.kind === "announcement_draft" ? draft.headline : draft.title
  return { kind: draft.kind === "email_draft" ? draft.kind : "document_draft" as const, title, body: draft.body }
}
