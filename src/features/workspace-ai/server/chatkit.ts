import "server-only"
import { managedWorksheetSelectionSchema } from "@/lib/workspace/managed-worksheet-selection"
import { composerContextReferenceSchema, composerContextReferencesSchema } from "@/lib/workspace/composer-context"
import { resolveComposerContextLabels } from "./composer-context"
import { z } from "zod"
import { getWorkspaceConversation } from "../conversation-actions"
import { newObjectiveTargetSchema } from "../research-types"
import { loadResearchContext } from "./research-context"
import { bridgeHeaders, chatKitEndpoint, workspaceSessionCookie } from "./chatkit-bridge"
import { chatQuote, chatKitWorksheetAdmitted } from "./chatkit-execution"
import { managedChatRequestDeployment } from "./managed-chat-session"
import { worksheetGrantReady, prepareManagedWorksheetTool } from "./managed-worksheet-request"
import { resolvePlacedWorksheetReport } from "./placed-worksheet-report"
import { worksheetVarianceRequest } from "@/lib/workspace/worksheet-variance-report"
import { chatThread, readChatThread } from "./chatkit-history"
import { managedAttachmentsEnabled } from "./managed-form-authoring"
import { chatAttachmentReference, promptWithChatAttachment } from "./private-chat-attachment"
import { memoryInstruction } from "../lib/conversational-memory"
import { memoryCommandError, saveChatMemory } from "./conversational-memory"
import { readAiRequestBody } from "./request-body"
import { requestsManagedCanvasPlan } from "@/lib/workspace/managed-canvas-plan"
import { canvasPlanActorAllowed, managedCanvasPlansEnabled } from "./managed-canvas-plan"
import { requestsUploadedCsvAnalysis } from "../lib/uploaded-csv-budget"
import { boundedResponsesDeployment, boundedResponsesSelected } from "./bounded-responses-chat"

const input = z.object({ worksheetSelection: managedWorksheetSelectionSchema.optional(), content: z.array(z.discriminatedUnion("type", [
  z.object({ type: z.literal("input_text"), text: z.string().max(2000) }),
  z.object({ type: z.literal("input_tag"), id: composerContextReferenceSchema.shape.id,
    data: z.object({ revision: composerContextReferenceSchema.shape.revision.optional() }) }),
])).min(1).max(41),
  attachments: z.array(chatAttachmentReference).max(1), quoted_text: z.literal("").nullish(), inference_options: z.object({}).passthrough().default({}) })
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
    if ("input" in message.params) {
      const input = message.params.input
      const texts = input.content.flatMap(part => part.type === "input_text" ? [part.text] : [])
      if (requestsManagedCanvasPlan(texts.join(""))) {
        if (!managedCanvasPlansEnabled() || boundedResponsesSelected())
          return Response.json({ error: "Whole-plan generation is unavailable in this chat." }, { status: 409, headers: noStore })
        if (message.type !== "threads.create" || input.attachments.length || input.content.some(part => part.type === "input_tag"))
          return Response.json({ error: "Start a new chat without attached sources to generate a whole canvas plan." }, { status: 409, headers: noStore })
      }
      const instruction = texts.map(memoryInstruction).find(value => value !== null) ?? memoryInstruction(texts.join(""))
      if (instruction) {
        if (instruction === "invalid" || input.content.length !== 1 || input.attachments.length || Object.keys(input.inference_options).length) return memoryCommandError()
        const root = "thread_id" in message.params ? message.params.thread_id : null
        return await saveChatMemory(request, scope, z.uuid().parse(request.headers.get("x-chat-run")), root, instruction)
      }
    }
    const readQuote = () => chatQuote.parse(JSON.parse(request.headers.get("x-chat-quote") ?? "null"))
    let worksheet = "input" in message.params ? message.params.input.worksheetSelection : undefined
    const sourceInput = "input" in message.params ? message.params.input : null
    const tags = sourceInput?.content.filter(part => part.type === "input_tag") ?? []
    const reportPrompt = sourceInput?.content.flatMap(part => part.type === "input_text" ? [part.text] : []).join("").trim() ?? ""
    const reportUnavailable = () => Response.json({ error: "Select one available native worksheet and explicitly name the five report fields.", failure: {code:"sources_changed"} }, {status:409, headers:noStore})
    let reportFromPlacement = false
    if (tags.some(tag => tag.id.startsWith("particle:"))) {
      try { reportFromPlacement = Boolean(worksheetVarianceRequest(reportPrompt)) }
      catch { return reportUnavailable() }
    }
    const bounded = boundedResponsesSelected()
    const submittedQuote = (worksheet || reportFromPlacement || bounded) && "input" in message.params ? readQuote() : null
    if ((worksheet || reportFromPlacement) && (message.type !== "threads.create" || request.headers.get("x-chat-client") !== "managed" || bounded
      || message.params.input.attachments.length || (reportFromPlacement ? tags.length !== 1 || Boolean(worksheet) : tags.length > 0)
      || Object.keys(message.params.input.inference_options).length || !submittedQuote || !await chatKitWorksheetAdmitted(request, submittedQuote))) {
      return Response.json({ error: "The selected worksheet is unavailable for this message.", failure: { code: "sources_changed" } }, { status: 409, headers: noStore })
    }
    const quote = bounded ? submittedQuote : null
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
      const context = quote || worksheet || reportFromPlacement
        ? await loadResearchContext(scope, false, { includeDataViewSources: false })
        : await loadResearchContext(scope, false)
      if (worksheet || reportFromPlacement) {
        const deployment = await managedChatRequestDeployment(request,false,true)
        if (!deployment.worksheet || !await worksheetGrantReady(context, deployment.configuration)) return reportUnavailable()
      }
      if (reportFromPlacement) {
        const tag = tags[0]
        const selected = await resolvePlacedWorksheetReport(context,{id:tag.id,revision:tag.data.revision ?? null},reportPrompt).catch(() => null)
        if (!selected) return reportUnavailable()
        worksheet = selected
        message.params.input.content = [{type:"input_text",text:reportPrompt}]
      }
      if (worksheet) {
        if (!reportFromPlacement) {
          const valid = await prepareManagedWorksheetTool(context, worksheet, z.uuid().parse(request.headers.get("x-chat-run")), reportPrompt).catch(() => null)
          if (!valid) return reportUnavailable()
        }
        // ChatKit only consumes its native message shape. The chosen scope
        // travels separately inside the signed turn and is never prompt text.
        delete message.params.input.worksheetSelection
      }
      const parts = message.params.input.content
      const planText = parts.flatMap(part => part.type === "input_text" ? [part.text] : []).join("")
      if (requestsManagedCanvasPlan(planText) && !canvasPlanActorAllowed(scope.organizationId, context.user.id, scope.canvasId))
        return Response.json({ error: "Whole-plan generation is unavailable in this chat." }, { status:409, headers:noStore })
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
      const uploadedBudget = file && requestsUploadedCsvAnalysis(prompt) ? { reference: file, question: prompt } : undefined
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
      message.params.input.inference_options = {}
      message.params.input.content = [{ type: "input_text", text: prompt }]
      turn = { actor: context.user.id, scope, root, prompt, ...(request.headers.get("x-chat-client") === "managed" ? { managedOnly: true } : {}), ...(references.length ? { context: references } : {}),
        run, quote: submittedQuote ?? readQuote(), ...(worksheet ? { worksheetSelection: worksheet } : {}), ...(uploadedBudget ? { uploadedBudget } : {}) }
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
