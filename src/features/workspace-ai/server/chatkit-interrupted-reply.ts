import "server-only"
import { z } from "zod"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import type { NewObjectiveTarget } from "../research-types"
import { verifyInterruptedReply } from "./chatkit-bridge"

export async function saveInterruptedReply(run: string, actor: string, target: NewObjectiveTarget, partial: unknown) {
  const input = z.object({ text: z.string().min(1).max(1500), proof: z.string().length(64) }).safeParse(partial)
  if (!input.success) return false
  const { text, proof } = input.data
  try {
    if (!await verifyInterruptedReply(actor, target.organizationId, target.canvasId, run, text, proof)) return false
    const { data, error } = await createSupabaseAdminClient({ actorId: actor, requestTimeoutMs: 10000 }).rpc("save_chatkit_interrupted_reply", {
      p_id: run, p_actor: actor, p_org: target.organizationId, p_canvas: target.canvasId, p_text: text,
    })
    return !error && data === true
  } catch { return false }
}
