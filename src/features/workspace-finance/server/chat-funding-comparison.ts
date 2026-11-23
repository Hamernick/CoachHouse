import "server-only"

import { z } from "zod"
import { canManageWorkspaceFinance } from "@/lib/workspace/workspace-finance-access"
import { resourceMatchTargetSchema } from "../matching-types"
import { matchOpportunity } from "../lib/opportunity-matching"
import { needForNotice } from "./match-review"
import { fetchOfficialOpportunity } from "./opportunity-discovery"
import { resourceMatchContext, resourceMatchRpc } from "./resource-matches"

const comparisonScope = z.strictObject({
  target: resourceMatchTargetSchema,
  canvasId: z.uuid().nullable(),
})

const refreshScope = comparisonScope.extend({
  matchIds: z.array(z.uuid()).min(1).max(2).refine(
    ids => new Set(ids).size === ids.length,
    "Choose distinct opportunities to refresh.",
  ),
})

async function comparisonContext(input: z.infer<typeof comparisonScope>, writing: boolean) {
  const context = await resourceMatchContext(input.target, writing)
  if (context.canvasId !== input.canvasId) throw new Error("This resource is unavailable on the current canvas.")
  return context
}

export async function loadChatFundingComparison(input: unknown) {
  const scope = comparisonScope.parse(input)
  const context = await comparisonContext(scope, false)
  const [result, canDecide] = await Promise.all([
    resourceMatchRpc(context, "list"),
    canManageWorkspaceFinance({ activeOrg: context.activeOrg, supabase: context.supabase, userId: context.user.id }),
  ])
  return { matches: result.matches.filter(match => match.status === "saved"), canDecide }
}

export async function refreshSavedChatFundingComparison(input: unknown) {
  const { matchIds, ...scope } = refreshScope.parse(input)
  const context = await comparisonContext(scope, true)
  const { matches } = await resourceMatchRpc(context, "list")
  const selected = matchIds.map(id => {
    const match = matches.find(row => row.id === id && row.status === "saved")
    if (!match || match.stale) throw new Error("A selected opportunity changed. Reopen the current comparison.")
    return match
  })
  // Only the selected public opportunity IDs leave the app.
  const updates = await Promise.all(selected.map(async match => {
    const official = await fetchOfficialOpportunity(match.notice.externalId)
    if (official.externalId !== match.notice.externalId) throw new Error("The official notice could not be verified.")
    const notice = { ...official, discoveredAt: match.notice.discoveredAt }
    const need = needForNotice(match.need, notice)
    return { notice, need, assessment: matchOpportunity(notice, need), expectedUpdatedAt: match.updatedAt }
  }))
  // The canonical RPC rechecks finance and source access, resource revision
  // and all selected row revisions before storing any refreshed snapshot.
  const result = await resourceMatchRpc(context, "put", updates)
  return { matches: result.matches.filter(match => match.status === "saved"), canDecide: true }
}
