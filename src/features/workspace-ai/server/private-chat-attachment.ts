import "server-only"
import { z } from "zod"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { newObjectiveTargetSchema } from "../research-types"
import { loadResearchContext, type ResearchContext } from "./research-context"
import { managedAttachmentsEnabled } from "./managed-form-authoring"
import { privateChatFilename, privatePdfBytes, privateFileCoverage } from "../lib/private-chat-file"
import { privateChatFileContent } from "./private-chat-file-content"
import { readAiRequestBytes } from "./request-body"
import { uploadedCsvBudgetReply } from "../lib/uploaded-csv-budget"

export const chatAttachmentReference = z.strictObject({ id: z.uuid(), revision: z.uuid() })
export const uploadedBudgetSourceSchema = z.strictObject({ reference: chatAttachmentReference, question: z.string().trim().min(1).max(2000) })
export type UploadedBudgetSource = z.infer<typeof uploadedBudgetSourceSchema> & { root: string | null; actorId: string }

const filename = z.string().min(1).max(120).regex(privateChatFilename)
const attachmentFile = z.strictObject({ name: filename, content: z.string().min(1).max(2000) })
const uploaded = z.strictObject({ name: filename, reference: chatAttachmentReference })
const headers = { "Cache-Control": "no-store" }

async function attachment(context: ResearchContext, conversation: string, existing: boolean, input:
  { file: z.infer<typeof attachmentFile>; sourceSha256?: string } | { reference: z.infer<typeof chatAttachmentReference> }) {
  const { data, error } = await createSupabaseAdminClient({ actorId: context.user.id, requestTimeoutMs: 10000 })
    .rpc("private_chat_attachment", { p_org: context.target.organizationId, p_actor: context.user.id, p_canvas: context.canvasId,
      p_conversation: conversation, p_existing: existing, p_file: "file" in input ? input.file : null,
      p_reference: "reference" in input ? input.reference : null,
      ...("file" in input && input.sourceSha256 ? { p_source_sha256: input.sourceSha256 } : {}) })
  if (error) throw new Error("Attachment unavailable")
  return data
}

export async function uploadPrivateChatAttachment(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return new Response(null, { status: 403, headers })
  if (!managedAttachmentsEnabled()) return Response.json({ error: "File processing is unavailable for this chat." }, { status: 409, headers })
  try {
    const scopeHeader = request.headers.get("x-chat-scope")
    const declaredTarget = scopeHeader ? newObjectiveTargetSchema.parse(JSON.parse(scopeHeader)) : null
    const declaredContext = declaredTarget ? await loadResearchContext(declaredTarget, false, { includeDataViewSources: false }) : null
    const bytes = await readAiRequestBytes(request, declaredContext ? privatePdfBytes + 12_000 : undefined)
    const form = await new Response(new Uint8Array(bytes), { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData()
    const target = newObjectiveTargetSchema.parse(JSON.parse(String(form.get("target"))))
    const scope = z.uuid().parse(form.get("uploadScope"))
    const existing = form.has("rootId")
    if (existing && scope !== form.get("rootId")) throw new Error("Invalid scope")
    if (declaredTarget && JSON.stringify(target) !== JSON.stringify(declaredTarget)) throw new Error("Invalid target")
    const context = declaredContext ?? await loadResearchContext(target, false, { includeDataViewSources: false })
    const file = form.get("file")
    if (!(file instanceof File)) return Response.json({ error: "Choose a file to attach." }, { status: 422, headers })
    let parsed: Awaited<ReturnType<typeof privateChatFileContent>>
    try { parsed = await privateChatFileContent(file, request.signal) }
    catch (cause) { return Response.json({ error: cause instanceof Error ? cause.message : "File unavailable." }, { status: 422, headers }) }
    request.signal.throwIfAborted()
    const saved = await attachment(context, scope, existing, { file: { name: file.name, content: parsed.content }, sourceSha256: parsed.sourceSha256 })
    return Response.json(uploaded.parse(saved), { headers })
  } catch { return Response.json({ error: "This attachment could not be saved in this chat." }, { status: 400, headers }) }
}

export async function promptWithChatAttachment(prompt: string, context: ResearchContext, conversation: string, existing: boolean,
  reference: z.infer<typeof chatAttachmentReference>) {
  const file = attachmentFile.parse(await attachment(context, conversation, existing, { reference }))
  // The submitted text becomes part of this actor's private immutable message,
  // preserving both the exact bytes disclosed and the run's normal input hash.
  const message = attachmentPrompt(prompt, file)
  return message.length <= 2000 ? message : null
}

function attachmentPrompt(message: string, attachedText: z.infer<typeof attachmentFile>) {
  const coverage = privateFileCoverage(attachedText.name)
  return JSON.stringify({ message, attachedText, ...(coverage ? { coverage } : {}) })
}

export async function readUploadedBudgetReply(source: UploadedBudgetSource, context: ResearchContext, run: string, prompt: string) {
  if (!managedAttachmentsEnabled() || context.user.id !== source.actorId) throw new Error("Attachment unavailable")
  const file = attachmentFile.parse(await attachment(context, source.root ?? run, Boolean(source.root), { reference: source.reference }))
  if (attachmentPrompt(source.question, file) !== prompt) throw new Error("Attachment changed")
  return uploadedCsvBudgetReply(source.question, file, source.reference)
}
