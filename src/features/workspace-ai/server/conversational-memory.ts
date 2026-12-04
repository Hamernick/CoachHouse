import "server-only"
import { z } from "zod"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import type { AuthenticatedAppRequestContext } from "@/lib/auth/request-context"
import type { MemoryInstruction } from "../lib/conversational-memory"
import type { NewObjectiveTarget } from "../research-types"
import { chatItem, chatThread } from "./chatkit-history"
import { personalMemoryEnabled, organizationMemoryEnabled } from "./personal-memory"
import { researchContextFingerprint } from "./research-dependencies"
import { loadResearchContext } from "./research-context"

const receipt = z.object({ id: z.uuid(), rootId: z.uuid(), createdAt: z.string(), state: z.string(), marker: z.string(), summary: z.string() })
const noStore = { "Cache-Control": "no-store" }
export function memoryCommandError(message = 'Send one instruction, such as “Remember for me: …” or “Remember for our organization: …”, without attachments or selected sources.') {
  return Response.json({ error: message }, { status: 409, headers: noStore })
}

export async function stopMemoryTurn(actor: AuthenticatedAppRequestContext, id: string, target: NewObjectiveTarget) {
  if (actor.activeOrg.orgId !== target.organizationId) return null
  const { data, error } = await actor.supabase.rpc("conversational_memory_turn", {
    p_phase: "cancel", p_id: id, p_org: target.organizationId, p_canvas: target.canvasId, p_revision: target.revision,
    p_root: null, p_audience: null, p_value: null, p_context_hash: null,
  })
  if (error) throw new Error("Stop could not be verified.")
  return data === null ? null : z.object({ state: z.string() }).parse(data).state
}

export async function saveChatMemory(request: Request, scope: NewObjectiveTarget, id: string, root: string | null, instruction: MemoryInstruction) {
  if (process.env.WORKSPACE_AI_CONVERSATIONAL_MEMORY_ENABLED !== "1" || !(instruction.audience === "personal" ? personalMemoryEnabled() : organizationMemoryEnabled()))
    return memoryCommandError("Memory is unavailable for this workspace.")
  const context = await loadResearchContext(scope, false, { includeDataViewSources: false })
  const args = { p_id: id, p_org: scope.organizationId, p_canvas: scope.canvasId, p_revision: scope.revision, p_root: root,
    p_audience: instruction.audience, p_value: instruction.value, p_context_hash: researchContextFingerprint(context, scope) }
  const command = async (phase: "prepare" | "save") => {
    const { data, error } = await context.supabase.rpc("conversational_memory_turn", { ...args, p_phase: phase })
    if (error) throw new Error("Memory could not be saved.")
    const result = receipt.parse(data)
    if (result.id !== id || result.rootId !== (root ?? id)) throw new Error("Memory receipt unavailable.")
    return result
  }
  try {
    request.signal.throwIfAborted()
    let result = await command("prepare")
    if (result.state === "reserved") {
      if (request.signal.aborted) {
        await stopMemoryTurn(context, id, scope)
        return memoryCommandError("Memory save canceled.")
      }
      result = await command("save")
    }
    if (result.state !== "succeeded") return memoryCommandError("Memory was not saved. Check your settings and send a new message.")
    const user = chatItem("user", result.marker, id, result.rootId, result.createdAt)
    const assistant = chatItem("assistant", result.summary, id, result.rootId, result.createdAt)
    const events = [
      ...(!root ? [{ type: "thread.created", thread: chatThread(result.rootId, result.createdAt, "Memory") }] : []),
      { type: "thread.item.done", item: user }, { type: "thread.item.done", item: assistant },
    ]
    return new Response(events.map(event => "data: " + JSON.stringify(event) + "\n\n").join(""),
      { headers: { ...noStore, "Content-Type": "text/event-stream" } })
  } catch {
    return memoryCommandError("Memory could not be saved. Check that Memory is enabled and that you can manage the selected audience.")
  }
}

const routeSchema = z.object({ parentId: z.uuid(), rootId: z.uuid(), providerParentId: z.uuid().nullable(),
  revision: z.number().int().nonnegative(), turn: z.number().int().min(1).max(12) })

export async function readMemoryProviderRoute(parent: string, org: string, actor: string, canvas: string | null, runtime: "managed_chat" | "bounded_responses_chat") {
  if (process.env.WORKSPACE_AI_CONVERSATIONAL_MEMORY_ENABLED !== "1") return null
  const { data, error } = await createSupabaseAdminClient({ actorId: actor, requestTimeoutMs: 10000 }).rpc("workspace_memory_provider_route", {
    p_parent: parent, p_org: org, p_actor: actor, p_canvas: canvas, p_runtime: runtime,
  })
  if (error) throw new Error("Conversation unavailable.")
  if (data === null) return null
  const route = routeSchema.parse(data)
  if (route.parentId !== parent) throw new Error("Conversation changed.")
  return route
}
