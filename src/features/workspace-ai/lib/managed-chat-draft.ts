import { privateChatFilename } from "./private-chat-file"
import { z } from "zod"
import { quotedReplySchema } from "./reply-passage"
import { composerContextReferenceSchema, type ComposerContextReference, type ComposerContextSelection } from "@/lib/workspace/composer-context"
import { composerDraftStorage, type ConversationComposerScope } from "./conversation-composer-draft"

export const privateAttachment = z.strictObject({ id: z.uuid(), revision: z.uuid() })
const attachmentName = z.string().min(1).max(120).regex(privateChatFilename)
const segments = z.array(z.union([z.string().max(2000), composerContextReferenceSchema])).max(2000)
export type DraftSegments = z.infer<typeof segments>
const draftSchema = z.strictObject({
  id: z.uuid(), text: z.string().max(2000), attachment: privateAttachment.nullable(), attempt: z.uuid().nullable(),
  quoted: quotedReplySchema.nullable().optional(),
  fileName: attachmentName.nullable().default(null), parts: segments.nullable().default(null),
})
export type ManagedChatDraft = z.infer<typeof draftSchema> & { refs: Pick<ComposerContextSelection,"id" | "revision" | "token">[] }
const key = (scope: ConversationComposerScope, root: string | null) =>
  `workspace-ai:composer-draft:${scope.userId}:${scope.organizationId}:${scope.canvasId ?? "default"}:managed:${root ?? "new"}`

export function draftSegments(draft: ManagedChatDraft): DraftSegments | null {
  if (draft.parts) return draft.parts
  const refs = new Map(draft.refs.map(value => [value.token,value]))
  if (!refs.size) return null
  const parts = draft.text.split(/(@\{[^}]*\})/g).map(text => {
    const source = refs.get(text)
    return source ? { id: source.id, revision: source.revision } : text
  })
  return parts.some(part => typeof part !== "string") ? parts : null
}

export const sourceParts = (parts: DraftSegments) => Array.from(new Map(parts
  .filter((part): part is ComposerContextReference => typeof part !== "string").map(ref => [ref.id, ref])).values())

export function loadManagedChatDraft(scope: ConversationComposerScope, root: string | null): ManagedChatDraft {
  try {
    const raw = composerDraftStorage()?.getItem(key(scope, root))
    if (raw) {
      const draft = draftSchema.parse(JSON.parse(raw))
      const text = draft.parts?.map(part => typeof part === "string" ? part : "[Selected source]").join("") ?? draft.text
      return { ...draft, text, refs: [] }
    }
  } catch { /* Storage may be unavailable in private browsing. */ }
  return { id: root ?? crypto.randomUUID(), text: "", attachment: null, fileName: null, attempt: null, parts: null, refs: [] }
}

export function saveManagedChatDraft(scope: ConversationComposerScope, root: string | null, draft: ManagedChatDraft) {
  // Store only opaque identities and their positions. Restore titles only after
  // the current signed-in actor can read each exact source revision again.
  const parts = draftSegments(draft)
  const stored = { id: draft.id, text: parts ? "" : draft.text, parts, attachment: draft.attachment,
    fileName: draft.fileName, attempt: draft.attempt, quoted: draft.quoted }
  try { composerDraftStorage()?.setItem(key(scope, root), JSON.stringify(stored)) }
  catch { /* React keeps the current edit. */ }
}

export function removeManagedChatDraft(scope: ConversationComposerScope, root: string | null) {
  try { composerDraftStorage()?.removeItem(key(scope, root)) } catch { /* Optional storage. */ }
}
