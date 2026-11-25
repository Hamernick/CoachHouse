import "server-only"

import OpenAI from "openai"
import { z } from "zod"
import { recoverBoundedResponsesChat } from "./bounded-responses-chat"
import { readAiRequestBody } from "./request-body"

const eventSchema = z.object({
  type: z.enum(["response.completed", "response.failed", "response.incomplete", "response.cancelled"]),
  data: z.object({ id: z.string().regex(/^resp_[A-Za-z0-9_-]{1,160}$/) }),
})

export async function handleBoundedResponsesWebhook(request: Request) {
  const headers = { "Cache-Control": "no-store" }
  const webhookSecret = process.env.OPENAI_BOUNDED_RESPONSES_WEBHOOK_SECRET?.trim()
  const apiKey = process.env.OPENAI_API_KEY?.trim()
  // Recovery remains available with funded generation switched off.
  if (!webhookSecret || !apiKey) return new Response(null, { status: 503, headers })

  let event: ReturnType<typeof eventSchema.safeParse>
  try {
    const client = new OpenAI({ apiKey, webhookSecret, maxRetries: 0 })
    const body = await readAiRequestBody(request, true)
    event = eventSchema.safeParse(await client.webhooks.unwrap(body, request.headers))
  } catch {
    return new Response(null, { status: 400, headers })
  }
  if (!event.success) return new Response(null, { status: 204, headers })

  try {
    const saved = await recoverBoundedResponsesChat(event.data.data.id)
    // A temporary lack of terminal usage stays unresolved for redelivery.
    return new Response(null, { status: saved === "pending" ? 503 : 204, headers })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
