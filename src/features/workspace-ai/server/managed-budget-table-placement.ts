import "server-only"

import { readReplyTable, worksheetFromMarkdownBlock } from "../lib/managed-chat-worksheet"
import { parseManagedBudgetTable } from "../lib/managed-budget-table"
import { researchDataViewOutputsEnabled } from "./research-output-config"
import { readResearchRun } from "./research-run"

export async function readAuthorizedManagedBudgetTable(organizationId: string, canvasId: string | null, runId: string, kind: "budget_table" | "worksheet" = "budget_table", block?: { start: number; end: number }) {
  if (!researchDataViewOutputsEnabled()) throw new Error("Generated tables are unavailable.")
  const snapshot = await readResearchRun(runId, {
    mode: "new_objective", revision: 0, organizationId, canvasId,
  }, { standaloneTablePlacement: true, requireManagedChat: kind === "worksheet" ? "worksheet" : true })
  const result = snapshot.result
  if (snapshot.status !== "succeeded" || result?.responseKind !== "answer" || !result.dependencies)
    throw new Error("Reopen the completed table draft before adding it.")
  const draft = kind === "budget_table" ? parseManagedBudgetTable(result.summary)
    : block ? worksheetFromMarkdownBlock(runId, result.summary, block.start, block.end) : readReplyTable(result.summary)
  if (!draft) throw new Error("Reopen the completed table draft before adding it.")

  // Native tables are organization-readable. Copy only standalone draft data.
  const dependencies = result.dependencies
  if (result.sources.length || dependencies.records.length || dependencies.contextParticleIds?.length || dependencies.nativeFileIds?.length
    || dependencies.dataViews?.length || dependencies.tableAnalyses?.length || dependencies.googleMail
    || dependencies.personalMemory || dependencies.organizationMemory)
    throw new Error("This draft uses sources with separate access.")
  return draft
}
