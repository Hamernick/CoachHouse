import "server-only"
import { z } from "zod"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { assertResearchCanvasAccess } from "@/features/workspace-ai/server/research-canvas-access"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const selection = z.strictObject({
  conversationId: z.uuid(), predecessorId: z.uuid(), successorId: z.uuid(),
  fromConfigurationHash: digest, toConfigurationHash: digest,
})
const prepared = z.strictObject({
  state: z.literal("prepared"), dispatch: z.literal(false),
  conversationId: z.uuid(), predecessorId: z.uuid(), successorId: z.uuid(),
  priorMemberText: z.string().min(1).max(2000),
})

/** Resolves only an independently granted app handoff. This entry has no
 * provider, wallet, reserve or claim capability. */
export async function prepareManagedHostedSuccessor(
  context: ResearchContext, input: z.infer<typeof selection>,
) {
  const { successorId, ...scope } = selection.parse(input)
  await assertResearchCanvasAccess(context)
  const { data, error } = await createSupabaseAdminClient({ actorId: context.user.id, requestTimeoutMs: 10000 })
    .rpc("manage_workspace_ai_conversation", {
      p_action: "prepare_hosted",
      p_id: successorId, p_org_id: context.target.organizationId, p_actor_id: context.user.id,
      p_payload: { ...scope, canvasId: context.canvasId },
    })
  if (error) throw new Error("Managed handoff unavailable")
  const receipt = prepared.parse(data)
  if (receipt.successorId !== successorId || receipt.predecessorId !== scope.predecessorId || receipt.conversationId !== scope.conversationId)
    throw new Error("Managed handoff unavailable")
  return receipt
}
