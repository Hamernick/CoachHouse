import "server-only"
import { isResearchReply } from "../lib/research-response"
import { createHash } from "node:crypto"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { researchDraftCheckpointSchema, researchFormDraftCheckpointSchema, researchFormDraftWriteSchema, sameResearchDraft } from "../lib/research-draft-checkpoint"
import { createResearchDraft, applyResearchFormDraft, validateResearchFormRecoveryDraft, validateResearchRecoveryDraft, type ResearchDraft } from "../lib/research-draft"
import type { ResearchResult, ResearchFormProposal } from "../research-types"
import { parseFormSourceResult } from "@/features/organization-forms"
import { researchFormCommand } from "../lib/research-contract"

export async function accessResearchFormOutputDraft(result: ResearchFormProposal, actorId: string, input?: unknown) {
  const write = input === undefined ? undefined : researchFormDraftWriteSchema.parse(input)
  if (write?.draft) validateResearchFormRecoveryDraft(result, write.draft, write.attempted)
  const { data, error } = await createSupabaseAdminClient({ actorId, requestTimeoutMs: 10000 }).rpc("access_workspace_research_draft", {
    p_run_id: result.runId, p_org_id: result.target.organizationId, p_actor_id: actorId,
    p_base: createHash("sha256").update(JSON.stringify(result)).digest("hex"),
    p_edit_id: write?.editId ?? null, p_revision: write?.revision ?? null, p_draft: write?.draft ?? null, p_attempted: write?.attempted ?? false,
  })
  if (error) throw new Error("The saved form draft could not be verified")
  const checkpoint = researchFormDraftCheckpointSchema.parse(data)
  if (checkpoint.draft) validateResearchFormRecoveryDraft(result, checkpoint.draft, checkpoint.attempted)
  if (checkpoint.application) parseFormSourceResult(researchFormCommand(applyResearchFormDraft(result, checkpoint.draft)), checkpoint.application)
  return checkpoint
}

export async function readResearchOutputDraft(result: ResearchResult, actorId: string) {
  if (isResearchReply(result)) throw new Error("Chat replies have no editable plan draft.")
  const { data, error } = await createSupabaseAdminClient({ actorId, requestTimeoutMs: 10000 }).rpc("access_workspace_research_draft", {
    p_run_id: result.runId, p_org_id: result.target.organizationId, p_actor_id: actorId,
    p_base: createHash("sha256").update(JSON.stringify(result)).digest("hex"),
    p_edit_id: null, p_revision: null, p_draft: null, p_attempted: false,
  })
  if (error) throw new Error("The saved source-effect draft could not be verified. Retry without changing it.")
  const checkpoint = researchDraftCheckpointSchema.parse(data)
  if (checkpoint.draft) validateResearchRecoveryDraft(result, checkpoint.draft, checkpoint.attempted)
  return checkpoint
}

export async function requireResearchOutputDraft(result: ResearchResult, actorId: string, input?: ResearchDraft) {
  const checkpoint = await readResearchOutputDraft(result, actorId)
  if (!checkpoint.attempted || !checkpoint.draft || !sameResearchDraft(checkpoint.draft, input ?? createResearchDraft(result)))
    throw new Error("Review and preserve this exact source-effect draft before applying it.")
  return checkpoint.draft
}
