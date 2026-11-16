import "server-only"
import { createHash } from "node:crypto"
import { z } from "zod"
import {
  reserveManagedChatTurn, claimManagedChatTurn, correlateManagedChatTurn,
  recordManagedChatResult, cancelManagedChatTurn,
  type ManagedChatIdentity, type ManagedChatFinancialState,
} from "@/features/ai-credits/accounting"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { researchRequestSchema, type ResearchRequest } from "../research-types"
import { researchSnapshotSchema } from "../lib/research-snapshot"
import type {
  ManagedChatAuthority, ManagedChatPort, ManagedChatStopPort, ManagedChatCompletion, ManagedChatStopReceiptInput,
} from "../managed-conversation-types"
import type { ResearchContext } from "./research-context"
import { assertResearchCanvasAccess } from "./research-canvas-access"

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex")
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const providerId = z.string().min(1).max(200)
const identitySchema = z.strictObject({
  runId: z.uuid(), organizationId: z.uuid(), actorId: z.uuid(), conversationId: z.uuid(),
  parentRunId: z.uuid().nullable(), draftRevision: z.number().int().nonnegative(), turn: z.number().int().min(1).max(12),
  configurationHash: digest, accessRevision: digest, inputHash: digest,
})
const authorizedSchema = z.strictObject({
  state: z.literal("authorized"), identity: identitySchema, canvasId: z.uuid().nullable(),
  providerSessionId: providerId.nullable(), rootTurnId: providerId.nullable(),
  previousRootTurnId: providerId.nullable(), knownRootTurnIds: z.array(providerId).max(12),
})
const authoritySchema = z.union([authorizedSchema, z.strictObject({ state: z.literal("unavailable"), runId: z.uuid(),
  reason: z.enum(["access_denied", "conversation_changed", "sources_changed"]) }),
z.strictObject({ state: z.literal("unknown"), runId: z.uuid(), reason: z.literal("accounting_unavailable") })])
const financialSchema = z.strictObject({
  state: z.literal("known"), runId: z.uuid(), memberBilling: z.enum(["disabled", "pending_usage", "zero", "settled"]),
  memberChargedCredits: z.number().nonnegative().nullable(), providerCostState: z.enum(["unconfirmed", "measured"]),
  maximumProviderExposureMicrodollars: z.number().nonnegative().nullable(), observedHighWaterMicrodollars: z.number().nonnegative(),
  estimatedMicrodollars: z.number().nonnegative().nullable(),
})
const unknown = (runId: string) => ({ state: "unknown" as const, runId, reason: "accounting_unavailable" as const })

export class ManagedConversationUnavailable extends Error {
  constructor(readonly reason: "unsupported_scope" | "conversation_changed" | "verification_unavailable") {
    super("Managed chat is unavailable. Reopen the chat and retry.")
  }
}

async function command(action: string, scope: Pick<ManagedChatIdentity, "runId" | "organizationId" | "actorId">, payload: unknown) {
  const { data, error } = await createSupabaseAdminClient({ actorId: scope.actorId, requestTimeoutMs: 10000 }).rpc("manage_workspace_ai_conversation", {
    p_action: action, p_id: scope.runId, p_org_id: scope.organizationId, p_actor_id: scope.actorId, p_payload: z.json().parse(payload),
  })
  if (error) throw error
  return data
}

async function bindStopReceipt(scope: Pick<ManagedChatIdentity, "runId" | "organizationId" | "actorId">, receipt: ManagedChatStopReceiptInput) {
  try {
    const saved = z.strictObject({ state: z.literal("recorded"), runId: z.uuid() }).parse(await command("bind_stop", scope, receipt))
    return saved.runId === scope.runId ? saved : unknown(scope.runId)
  } catch { return unknown(scope.runId) }
}

/** Only new plain-chat roots and their managed descendants enter this port.
 * The provider receives this prompt and its own authorized session history;
 * selected sources, implicit canvas content and legacy sessions are excluded.
 */
export async function createManagedConversationPort(input: {
  context: ResearchContext; request: ResearchRequest; configurationHash: string
}): Promise<ManagedChatPort> {
  const request = researchRequestSchema.parse(input.request), configurationHash = digest.parse(input.configurationHash)
  const { context } = input
  if (request.target.mode !== "new_objective" || request.publicResearch || request.context?.length || request.embeddingApproval
    || request.target.organizationId !== context.target.organizationId || request.target.canvasId !== context.canvasId
    || context.target.mode !== "new_objective") throw new ManagedConversationUnavailable("unsupported_scope")
  await assertResearchCanvasAccess(context)
  const scope = { runId: request.id, organizationId: request.target.organizationId, actorId: context.user.id }
  let rootId = request.id, turn = 1
  if (request.parentRunId) {
    const parent = authorizedSchema.extend({ status: z.enum(["succeeded", "failed", "canceled"]), targetRevision: z.number().int().nonnegative() })
      .safeParse(await command("parent", { ...scope, runId: request.parentRunId }, { canvasId: context.canvasId }))
    if (!parent.success || parent.data.identity.configurationHash !== configurationHash || parent.data.canvasId !== context.canvasId
      || parent.data.targetRevision !== request.target.revision) throw new ManagedConversationUnavailable("conversation_changed")
    rootId = parent.data.identity.conversationId; turn = parent.data.identity.turn + 1
  }
  const identity = Object.freeze(identitySchema.parse({ ...scope, conversationId: rootId, parentRunId: request.parentRunId ?? null,
    turn, draftRevision: 0, configurationHash,
    accessRevision: hash({ runtime: "managed_chat", organizationId: scope.organizationId, actorId: scope.actorId, canvasId: context.canvasId, rootId }),
    inputHash: hash({ request, actorId: scope.actorId, canvasId: context.canvasId, rootId, turn, draftRevision: 0, configurationHash }),
  }))
  async function readAuthority(): Promise<ManagedChatAuthority> {
    try {
      await assertResearchCanvasAccess(context)
      const authority = authoritySchema.parse(await command("read", scope, { ...identity }))
      if (authority.state === "authorized" && (JSON.stringify(authority.identity) !== JSON.stringify(identity) || authority.canvasId !== context.canvasId))
        return { state: "unavailable", runId: scope.runId, reason: "conversation_changed" }
      return authority
    } catch { return { state: "unavailable", runId: scope.runId, reason: "access_denied" } }
  }
  async function authorized() {
    const authority = await readAuthority()
    if (authority.state !== "authorized") throw new ManagedConversationUnavailable("verification_unavailable")
    return authority
  }
  return {
    identity, prompt: request.prompt,
    async reserve(configuration) {
      if (configuration.configurationHash !== identity.configurationHash || configuration.tariff.version !== request.tariffVersion
        || configuration.maxCredits !== request.maximumCredits) return unknown(scope.runId)
      return reserveManagedChatTurn({ ...identity, ...configuration,
        conversation: { prompt: request.prompt, canvasId: context.canvasId, targetRevision: request.target.revision } })
    },
    readAuthority,
    async claim({ kind }) {
      try {
        const current = await authorized()
        return await claimManagedChatTurn({ ...identity, kind, providerSessionId: current.providerSessionId })
      } catch { return unknown(scope.runId) }
    },
    bind: receipt => correlateManagedChatTurn({ ...identity, ...receipt }),
    async complete(result): Promise<ManagedChatCompletion> {
      try {
        if (result.outcome === "succeeded") {
          await authorized()
          z.string().trim().min(1).max(1500).parse(result.summary)
        }
        const { summary, ...terminal } = result
        const receipt = await recordManagedChatResult({ ...identity, ...terminal, replyText: summary })
        if (receipt.state !== "recorded") return receipt
        const raw = await command("snapshot", scope, {})
        const snapshot = researchSnapshotSchema.parse(raw)
        if (snapshot.id !== scope.runId) return unknown(scope.runId)
        return { ...receipt, snapshot }
      } catch { return unknown(scope.runId) }
    },
    cancel: ({ operationId }) => cancelManagedChatTurn({ ...scope, operationId }),
    bindStopReceipt: receipt => bindStopReceipt(scope, receipt),
    async observeUsage(observation): Promise<ManagedChatFinancialState> {
      try {
        const financial = financialSchema.parse(await command("usage", scope, { ...identity, ...observation }))
        return financial.runId === scope.runId ? financial : unknown(scope.runId)
      } catch { return unknown(scope.runId) }
    },
  }
}

/** Reconstruct a stop capability after reload without loading private prose. */
export async function loadManagedConversationStopPort(scope: {
  runId: string; organizationId: string; actorId: string
}): Promise<ManagedChatStopPort> {
  try {
    z.strictObject({ runId: z.uuid(), organizationId: z.uuid(), actorId: z.uuid() }).parse(scope)
    const raw = await command("read_stop", scope, {})
    const legacy = z.strictObject({ state: z.literal("not_managed") }).safeParse(raw)
    if (legacy.success) return legacy.data
    const managed = z.strictObject({ state: z.literal("managed"), runId: z.uuid() }).parse(raw)
    if (managed.runId !== scope.runId) return unknown(scope.runId)
    return { state: "managed", runId: scope.runId,
      cancel: ({ operationId }) => cancelManagedChatTurn({ ...scope, operationId }),
      bindStopReceipt: receipt => bindStopReceipt(scope, receipt),
    }
  } catch { return unknown(scope.runId) }
}
