import "server-only"
import { z } from "zod"
import { getWorkspaceConversation } from "../conversation-actions"
import { newObjectiveTargetSchema } from "../research-types"
import { loadResearchContext } from "./research-context"
import { bridgeHeaders, chatKitEndpoint, workspaceSessionCookie } from "./chatkit-bridge"
import { chatQuote } from "./chatkit-execution"
import { chatThread, readChatThread } from "./chatkit-history"
import { readAiRequestBody } from "./request-body"

const input = z.object({ content: z.tuple([z.object({ type: z.literal("input_text"), text: z.string().trim().min(1).max(2000) })]),
  attachments: z.array(z.never()).max(0), quoted_text: z.literal("").nullish(), inference_options: z.object({}).default({}) })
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
    const root = "thread_id" in message.params ? message.params.thread_id : null
    let thread = null
    let threads = null
    let turn = null
    if (root) {
      const page = message.type === "items.list" ? message.params : null
      thread = await readChatThread(scope, root, page?.limit ?? 20, page?.after ?? undefined, Boolean(page && page.order !== "asc"))
    }
    if (message.type === "threads.list") {
      const list = await getWorkspaceConversation(scope)
      if (!list.entries) throw new Error("Chat history is unavailable.")
      threads = list.entries.map(entry => chatThread(entry.rootId, entry.createdAt, entry.customTitle ?? entry.title ?? null))
    }
    if ("input" in message.params) {
      const actor = (await loadResearchContext(scope, false)).user.id
      turn = { actor, scope, root, prompt: message.params.input.content[0].text, run: z.uuid().parse(request.headers.get("x-chat-run")),
        quote: chatQuote.parse(JSON.parse(request.headers.get("x-chat-quote") ?? "null")) }
    }
    const body = JSON.stringify({ message: { ...message, metadata: {} }, thread, threads, turn })
    const headers = await bridgeHeaders("process", body, turn ? workspaceSessionCookie(request) : "")
    const response = await fetch(chatKitEndpoint(), { method: "POST", headers, body, redirect: "error", cache: "no-store", signal: request.signal })
    if (!response.ok) throw new Error("Chat service unavailable")
    return new Response(response.body, { headers: { ...noStore, "Content-Type": response.headers.get("Content-Type") ?? "application/json" } })
  } catch {
    return Response.json({ error: "Chat request is unavailable. Reopen the conversation." }, { status: 400, headers: noStore })
  }
}
