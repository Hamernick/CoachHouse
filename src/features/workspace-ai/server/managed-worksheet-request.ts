import "server-only"

import { calculateWorksheetVariance } from "@/features/workspace-data-views/server/worksheet-variance"
import { worksheetVarianceRequest } from "@/lib/workspace/worksheet-variance-report"
import type { ManagedWorksheetEvidence } from "@/lib/workspace/managed-worksheet-evidence"
import type { ManagedWorksheetSelection } from "@/lib/workspace/managed-worksheet-selection"
import type { ManagedWorksheetAccessContext } from "./managed-worksheet-access"
import type { ManagedWorksheetTool } from "./managed-worksheet-tool"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import type { ManagedConversationConfiguration } from "../managed-conversation-types"
import { ResearchRecoveryError } from "./research-recovery"

const currentScope = (context: ManagedWorksheetAccessContext) => ({
  actorId: context.user.id, organizationId: context.target.organizationId, canvasId: context.canvasId ?? "default",
})

export async function worksheetGrantReady(context: ManagedWorksheetAccessContext, config: ManagedConversationConfiguration) {
  const staging = config.staging
  if (!staging || config.worksheetProfileHash !== config.configurationHash) return false
  try {
    const {data,error} = await createSupabaseAdminClient({actorId:context.user.id,requestTimeoutMs:10000})
      .rpc("workspace_ai_worksheet_profile_ready", {p_org:context.target.organizationId,p_actor:context.user.id,
        p_policy:staging.policyId,p_project:staging.providerProjectId,p_hash:config.configurationHash})
    return !error && data === true
  } catch { return false }
}

export async function revalidateWorksheetReport(context: ManagedWorksheetAccessContext, evidence: ManagedWorksheetEvidence, prompt: string) {
  try {
    const request = worksheetVarianceRequest(prompt)
    if (!request) return false
    await calculateWorksheetVariance(currentScope(context), evidence.selection, request, { evidence })
    return true
  } catch { return false }
}

export async function prepareManagedWorksheetTool(context: ManagedWorksheetAccessContext, selection: ManagedWorksheetSelection, runId: string, prompt: string): Promise<ManagedWorksheetTool> {
  try {
    const request = worksheetVarianceRequest(prompt)
    if (!request) throw Error("Missing report request")
    const scope = currentScope(context)
    const current = await calculateWorksheetVariance(scope, selection, request)
    const { query } = current.evidence
    return {
      columns: current.columns,
      providerPrompt: `Call the worksheet lookup once with exactly these selected columns and month condition: ${JSON.stringify(query)}`,
      async lookup(args, binding, signal) {
        if (signal.aborted || binding.runId !== runId || JSON.stringify(args) !== JSON.stringify(query)) return { ok:false }
        try {
          const { evidence } = await calculateWorksheetVariance(scope, selection, request, { evidence:current.evidence })
          return signal.aborted ? { ok:false } : { ok:true, evidence }
        } catch { return { ok:false } }
      },
    }
  } catch { throw new ResearchRecoveryError("sources_changed") }
}
