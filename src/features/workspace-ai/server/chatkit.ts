import "server-only"
import { z } from "zod"
import { getWorkspaceConversation, prepareWorkspaceConversationTurn } from "../conversation-actions"
import { newObjectiveTargetSchema, type NewObjectiveTarget } from "../research-types"
import { researchSnapshotSchema } from "../lib/research-snapshot"
import { researchPhaseLabels } from "../lib/research-phase"
import { executeWorkspaceResearch } from "./research-run"
import { readAiRequestBody } from "./request-body"
import { chatItem, chatThread, readChatThread } from "./chatkit-history"

const noStore = { "Cache-Control": "no-store" }
const input = z.object({ content: z.tuple([z.object({ type: z.literal("input_text"), text: z.string().trim().min(1).max(2000) })]),
  attachments: z.array(z.never()).max(0), quoted_text: z.null().optional() })
const read = z.object({ thread_id: z.uuid(), after: z.string().nullish(), limit: z.number().int().min(1).max(100).nullish(), order: z.enum(["asc", "desc"]).optional() })
const payload = z.discriminatedUnion("type", [
  z.object({ type: z.literal("threads.list"), params: read.omit({ thread_id: true }) }),
  z.object({ type: z.literal("threads.get_by_id"), params: read }),
  z.object({ type: z.literal("items.list"), params: read }),
  z.object({ type: z.literal("threads.create"), params: z.object({ input }) }),
  z.object({ type: z.literal("threads.add_user_message"), params: z.object({ input, thread_id: z.uuid() }) }),
])
const agreement = z.object({ maximumCredits: z.number().int().nonnegative(), tariffVersion: z.string().min(1).max(80),
  billingMode: z.literal("staging_allowance").optional() })

async function send(request: Request, scope: NewObjectiveTarget, root: string | null, prompt: string) {
  const runId = z.uuid().parse(request.headers.get("x-chat-run"))
  const quote = agreement.parse(JSON.parse(request.headers.get("x-chat-quote") ?? "null"))
  const history = root ? await getWorkspaceConversation(scope, root) : null
  const parent = history?.turns?.at(-1)
  if (root && (!parent || parent.unavailable)) throw new Error("Chat is unavailable.")
  const next = parent ? await prepareWorkspaceConversationTurn(scope, parent.id) : { target: scope }
  if (!next.target) throw new Error("Chat has changed. Reopen it to continue.")
  const headers = new Headers(request.headers)
  headers.delete("content-length")
  headers.delete("x-coach-house-chat")
  headers.set("accept", "application/json")
  const research = new Request(request.url, { method: "POST", headers, signal: request.signal,
    body: JSON.stringify({ id: runId, target: next.target, parentRunId: parent?.id, prompt, skill: "planning", ...quote }) })
  const threadId = root ?? runId
  const created = new Date().toISOString()
  const encoder = new TextEncoder()
  let closed = false
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: object) => { if (!closed) controller.enqueue(encoder.encode("data: " + JSON.stringify(event) + "\n\n")) }
      try {
        if (!root) emit({ type: "thread.created", thread: chatThread(threadId, created, null) })
        emit({ type: "thread.item.done", item: chatItem("user", prompt, runId, threadId, created) })
        emit({ type: "stream_options", stream_options: { allow_cancel: false } })
        const response = await executeWorkspaceResearch(research, phase => emit({ type: "progress_update", text: researchPhaseLabels[phase] }))
        const result = await response.json()
        if (!response.ok || result.run?.id !== runId) throw new Error(result.error ?? "Chat could not finish. Check its saved history.")
        const run = researchSnapshotSchema.parse(result.run)
        const text = run.result?.summary
        if (!text) throw new Error(run.pendingQuestion ? "Continue the questionnaire in the workspace composer." : "No completed reply is available. Check the saved chat.")
        emit({ type: "thread.item.done", item: chatItem("assistant", text, runId, threadId, created) })
      } catch (error) {
        emit({ type: "error", code: "custom", message: error instanceof Error ? error.message : "Chat is unavailable.", allow_retry: false })
      } finally { if (!closed) controller.close() }
    }, cancel() { closed = true },
  })
  return new Response(stream, { headers: { ...noStore, "Content-Type": "text/event-stream" } })
}

export async function handleWorkspaceChatKit(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return new Response(null, { status: 403 })
  try {
    const scope = newObjectiveTargetSchema.parse(JSON.parse(request.headers.get("x-chat-scope") ?? "null"))
    const message = payload.parse(await readAiRequestBody(request))
    if (message.type === "threads.create" || message.type === "threads.add_user_message") {
      return await send(request, scope, message.type === "threads.create" ? null : message.params.thread_id, message.params.input.content[0].text)
    }
    if (message.type === "threads.list") {
      const list = await getWorkspaceConversation(scope)
      if (!list.entries) throw new Error("Chat history is unavailable.")
      const rows = list.entries.map(entry => chatThread(entry.rootId, entry.createdAt, entry.customTitle ?? entry.title ?? null))
      rows.sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
      if (message.params.order !== "asc") rows.reverse()
      const start = message.params.after ? rows.findIndex(row => row.id === message.params.after) + 1 : 0
      const data = rows.slice(start, start + (message.params.limit ?? 20))
      const hasMore = start + data.length < rows.length
      return Response.json({ data, has_more: hasMore, after: hasMore ? data.at(-1)?.id : null }, { headers: noStore })
    }
    const { thread_id, after, limit, order } = message.params
    const thread = await readChatThread(scope, thread_id, limit ?? 20, after ?? undefined, order === "desc")
    return Response.json(message.type === "items.list" ? thread.items : thread, { headers: noStore })
  } catch {
    return Response.json({ error: "Chat request is unavailable. Reopen the conversation." }, { status: 400, headers: noStore })
  }
}
