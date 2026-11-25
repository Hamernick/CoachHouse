import "server-only"
import { composerContextReferenceSchema, composerContextReferencesSchema } from "@/lib/workspace/composer-context"
import { resolveComposerContextLabels } from "./composer-context"
import { z } from "zod"
import { getWorkspaceConversation } from "../conversation-actions"
import { newObjectiveTargetSchema } from "../research-types"
import { loadResearchContext } from "./research-context"
import { bridgeHeaders, chatKitEndpoint, workspaceSessionCookie } from "./chatkit-bridge"
import { chatQuote } from "./chatkit-execution"
import { chatThread, readChatThread } from "./chatkit-history"
import { managedAttachmentsEnabled } from "./managed-form-authoring"
import { chatAttachmentReference, promptWithChatAttachment } from "./private-chat-attachment"
import { readAiRequestBody } from "./request-body"
import { uploadedCsvBudgetCategory } from "../lib/uploaded-csv-budget"
import { boundedResponsesDeployment, boundedResponsesSelected } from "./bounded-responses-chat"

const input = z.object({ content: z.array(z.discriminatedUnion("type", [
  z.object({ type: z.literal("input_text"), text: z.string().max(2000) }),
  z.object({ type: z.literal("input_tag"), id: composerContextReferenceSchema.shape.id,
    data: z.object({ revision: composerContextReferenceSchema.shape.revision.optional() }) }),
])).min(1).max(41),
  attachments: z.array(chatAttachmentReference).max(1), quoted_text: z.literal("").nullish(), inference_options: z.object({}).default({}) })
const read = z.object({ thread_id: z.uuid(), after: z.string().nullish(), limit: z.number().int().min(1).max(100).nullish(), order: z.enum(["asc", "desc"]).optional() })
const payload = z.discriminatedUnion("type", [
  z.object({ type: z.literal("threads.list"), params: read.omit({ thread_id: true }) }),
  z.object({ type: z.literal("threads.get_by_id"), params: read.pick({ thread_id: true }) }),
  z.object({ type: z.literal("items.list"), params: read }),
  z.object({ type: z.literal("threads.create"), params: z.object({ input }) }),
  z.object({ type: z.literal("threads.add_user_message"), params: z.object({ input, thread_id: z.uuid() }) }),
])

export async function handleWorkspaceChatKit(request: Request) {
  const noStore = { "Cache-Control": "no-store" }
  if (request.headers.get("origin") !== new URL(request.url).origin) return new Response(null, { status: 403 })
  try {
    const scope = newObjectiveTargetSchema.parse(JSON.parse(request.headers.get("x-chat-scope") ?? "null"))
    const message = payload.parse(await readAiRequestBody(request))
    const readQuote = () => chatQuote.parse(JSON.parse(request.headers.get("x-chat-quote") ?? "null"))
    const quote = boundedResponsesSelected() && "input" in message.params ? readQuote() : null
    if (quote && "input" in message.params) {
      const profile = boundedResponsesDeployment()
      if (!profile)
        return Response.json({ error: "Chat is unavailable.", failure: { code: "ai_disabled" } }, { status: 409, headers: noStore })
      if (message.params.input.attachments.length || message.params.input.content.some(part => part.type === "input_tag"))
        return Response.json({ error: "Remove attached files and selected sources before sending this message." }, { status: 409, headers: noStore })
      if (quote.embeddingApproval || quote.billingMode || quote.maximumCredits !== profile.maxCredits || quote.tariffVersion !== profile.tariff.version)
        return Response.json({ error: "Chat pricing changed. Reopen the chat and try again." }, { status: 409, headers: noStore })
    }
    const root = "thread_id" in message.params ? message.params.thread_id : null
    let thread = null
    let threads = null
    let turn = null
    if (root) {
      const page = message.type === "items.list" ? message.params : null
      thread = await readChatThread(scope, root, new URL(request.url).origin, page?.limit ?? 20, page?.after ?? undefined, Boolean(page && page.order !== "asc"))
    }
    if (message.type === "threads.list") {
      const list = await getWorkspaceConversation(scope)
      if (!list.entries) throw new Error("Chat history is unavailable.")
      threads = list.entries.map(entry => chatThread(entry.rootId, entry.createdAt, entry.customTitle ?? entry.title ?? null))
    }
    if ("input" in message.params) {
      const context = quote
        ? await loadResearchContext(scope, false, { includeDataViewSources: false })
        : await loadResearchContext(scope, false)
      const parts = message.params.input.content
      const versions = new Map<string, string | null>()
      for (const part of parts) {
        if (part.type !== "input_tag") continue
        const revision = part.data.revision ?? null
        if (versions.has(part.id) && versions.get(part.id) !== revision)
          return Response.json({ error: "Selected context changed. Select it again.", failure: { code: "sources_changed" } }, { status: 409, headers: noStore })
        versions.set(part.id, revision)
      }
      const references = composerContextReferencesSchema.parse(Array.from(versions, ([id, revision]) => ({ id, revision })))
      const labels = references.length ? await resolveComposerContextLabels(context, references) : []
      if (labels.length !== references.length) return Response.json({ error: "Selected context changed. Select it again.", failure: { code: "sources_changed" } }, { status: 409, headers: noStore })
      const names = new Map(labels.map(record => [record.id, record.title]))
      let prompt = z.string().trim().min(1).max(2000).parse(parts.map(part => part.type === "input_text"
        ? part.text : `@{${names.get(part.id)}}`).join(""))
      const run = z.uuid().parse(request.headers.get("x-chat-run"))
      const [file] = message.params.input.attachments
      const uploadedBudget = file && uploadedCsvBudgetCategory(prompt) ? { reference: file, question: prompt } : undefined
      if (file) {
        if (request.headers.get("x-chat-client") !== "managed" || !managedAttachmentsEnabled())
          return Response.json({ error: "File processing is unavailable for this chat." }, { status: 409, headers: noStore })
        const scopeId = root ?? run
        if (scopeId !== request.headers.get("x-chat-upload-scope"))
          return Response.json({ error: "Select the attachment again in this chat." }, { status: 409, headers: noStore })
        const combined = await promptWithChatAttachment(prompt, context, scopeId, Boolean(root), file)
        if (!combined) return Response.json({ error: "Shorten the message or attached text to fit the 2,000-character turn." }, { status: 422, headers: noStore })
        prompt = combined
        message.params.input.attachments = []
      }
      message.params.input.content = [{ type: "input_text", text: prompt }]
      turn = { actor: context.user.id, scope, root, prompt, ...(request.headers.get("x-chat-client") === "managed" ? { managedOnly: true } : {}), ...(references.length ? { context: references } : {}),
        run, quote: quote ?? readQuote(), ...(uploadedBudget ? { uploadedBudget } : {}) }
    }
    const body = JSON.stringify({ message: { ...message, metadata: {} }, thread, threads, turn })
    const headers = await bridgeHeaders("process", body, turn ? workspaceSessionCookie(request) : "")
    const endpoint = chatKitEndpoint()
    const response = await fetch(endpoint, { method: "POST", headers, body, redirect: "error", cache: "no-store", signal: request.signal })
      .catch(() => null)
    if (!turn && (!response || response.status >= 500)) {
      return Response.json({ error: "Chat request is unavailable. Reopen the conversation." }, { status: 503, headers: noStore })
    }
    if (!response?.ok) throw new Error("Chat service unavailable")
    return new Response(response.body, { headers: { ...noStore, "Content-Type": response.headers.get("Content-Type") ?? "application/json" } })
  } catch {
    return Response.json({ error: "Chat request is unavailable. Reopen the conversation." }, { status: 400, headers: noStore })
  }
}
