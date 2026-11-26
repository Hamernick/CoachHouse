import "server-only"
import { z } from "zod"
import { readAiRun } from "@/features/ai-credits/accounting"
import type { ManagedChatIdentity } from "@/features/ai-credits/accounting"
import { hasAttachedText } from "./managed-chat-stream-text"

const past = z.object({
  id: z.uuid(), prompt: z.string().min(1).max(2000),
  target: z.object({ mode: z.literal("new_objective"), runtime: z.literal("managed_chat"), userId: z.uuid(), organizationId: z.uuid(),
    canvasId: z.uuid().nullable(), conversation: z.object({ id: z.uuid(), parentId: z.uuid().nullable(), turn: z.int().positive() }) }),
})

/** The actor-scoped reader returns immutable prompts. Unknown or incomplete
 * ancestry keeps this turn on its normal terminal disclosure path. */
export async function managedHistoryWithoutAttachments(identity: ManagedChatIdentity, canvasId: string | null) {
  let next = identity.parentRunId
  try {
    for (let turn = identity.turn - 1; turn > 0 && turn < 12; --turn) {
      if (!next) return false
      const raw = past.parse(await readAiRun(next, identity.organizationId, identity.actorId))
      const link = raw.target.conversation
      if (raw.id !== next || raw.target.organizationId !== identity.organizationId || raw.target.userId !== identity.actorId ||
          raw.target.canvasId !== canvasId || link.id !== identity.conversationId || link.turn !== turn || hasAttachedText(raw.prompt)) return false
      if (turn === 1) return raw.id === identity.conversationId && link.parentId === null
      next = link.parentId
    }
  } catch { return false }
  return false
}
