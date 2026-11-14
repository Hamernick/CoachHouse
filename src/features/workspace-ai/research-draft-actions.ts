"use server"
import { createHash } from "node:crypto"
import { z } from "zod"
import { resolveAuthenticatedAppContext } from "@/lib/auth/request-context"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { readResearchRun } from "./server/research-run"
import { validateResearchRecoveryDraft } from "./lib/research-draft"
import { researchDraftCheckpointSchema, researchDraftWriteSchema, type ResearchDraftReply } from "./lib/research-draft-checkpoint"
import type { ResearchTarget } from "./research-types"
import { researchFormTargetSchema } from "./research-types"
import { readResearchFormRunRecord, assertResearchFormChatAccess } from "./server/research-run"
import { accessResearchFormOutputDraft } from "./server/research-output-draft"
import { researchFormDraftWriteSchema } from "./lib/research-draft-checkpoint"

/** Same recovery store and atomic CAS as plan drafts; form IDs and before data
 * remain in the immutable run. An applied form cannot be discarded with its chat. */
export async function accessWorkspaceResearchFormDraft(id: string, target: unknown, input?: unknown) {
  try {
    const parsed = researchFormTargetSchema.parse(target)
    const write = input === undefined ? undefined : researchFormDraftWriteSchema.parse(input)
    const { context, run, result, checkpoint } = await readResearchFormRunRecord(id, parsed)
    if (!result || result.responseKind !== "proposal" || !checkpoint) throw new Error("Form proposal unavailable")
    if (!write) return { checkpoint }
    // Only explicit Apply starts source effects. Recovery saves cannot claim an
    // attempt or change/discard one already pinned, even before SQL rejects it.
    if (write.attempted || checkpoint.attempted) throw new Error("Keep the attempted form draft")
    const saved = await accessResearchFormOutputDraft(result, context.user.id, write)
    await assertResearchFormChatAccess(context, run)
    return { checkpoint: saved }
  } catch { return { error: "Form draft could not be verified. Your edits are still here. Retry." } }
}

/** Private recovery is separate from immutable generation and canonical proposals. */
export async function accessWorkspaceResearchDraft(id: string, target: ResearchTarget, input?: unknown): Promise<ResearchDraftReply> {
  try {
    z.uuid().parse(id)
    const write = input === undefined ? undefined : researchDraftWriteSchema.parse(input)
    const actor = await resolveAuthenticatedAppContext()
    if (actor.activeOrg.orgId !== target.organizationId) throw new Error("Scope changed")
    // This reader verifies the run owner, scope and every observed source again.
    const run = await readResearchRun(id, target)
    if (!run.result || run.applicability !== "review_required") throw new Error("Result unavailable")
    if (write?.draft) validateResearchRecoveryDraft(run.result, write.draft, write.attempted)
    const base = createHash("sha256").update(JSON.stringify(run.result)).digest("hex")
    const client = createSupabaseAdminClient({ actorId: actor.user.id, requestTimeoutMs: 10000 })
    if (write && write.draft === null && run.result.outputBindings?.length) {
      const prior = await client.rpc("access_workspace_research_draft", { p_run_id: id, p_org_id: target.organizationId, p_actor_id: actor.user.id, p_base: base,
        p_edit_id: null, p_revision: null, p_draft: null, p_attempted: false })
      if (prior.error) throw new Error("Draft unavailable")
      if (researchDraftCheckpointSchema.parse(prior.data).attempted)
        return { error: "Source application has started. Keep this saved draft to recover its exact requests; earlier source effects may already exist." }
      // A concurrent attempt increments the same checkpoint revision; the
      // canonical CAS below then rejects this stale discard atomically.
    }
    const { data, error } = await client.rpc("access_workspace_research_draft", {
      p_run_id: id, p_org_id: target.organizationId, p_actor_id: actor.user.id, p_base: base,
      p_edit_id: write?.editId ?? null, p_revision: write?.revision ?? null,
      p_draft: write?.draft ?? null, p_attempted: write?.attempted ?? false,
    })
    if (error) {
      if (error.code === "40001") return { error: "Draft changed elsewhere. Reopen research before saving.", conflict: true }
      throw new Error("Draft unavailable")
    }
    const checkpoint = researchDraftCheckpointSchema.parse(data)
    if (checkpoint.draft) validateResearchRecoveryDraft(run.result, checkpoint.draft, checkpoint.attempted)
    return { checkpoint }
  } catch { return { error: "Draft could not be verified. Your edits are still here. Retry." } }
}
