import "server-only"

import { parseManagedBudgetTable } from "../lib/managed-budget-table"
import { researchDataViewOutputsEnabled } from "./research-output-config"
import { readResearchRun } from "./research-run"

export async function readAuthorizedManagedBudgetTable(organizationId: string, canvasId: string | null, runId: string) {
  if (!researchDataViewOutputsEnabled()) throw new Error("Generated tables are unavailable.")
  const snapshot = await readResearchRun(runId, {
    mode: "new_objective", revision: 0, organizationId, canvasId,
  }, { requireManagedChat: true })
  const result = snapshot.result
  const draft = snapshot.status === "succeeded" && result?.responseKind === "answer"
    ? parseManagedBudgetTable(result.summary) : null
  if (!draft || !result || !result.dependencies) throw new Error("Reopen the completed table draft before adding it.")

  // Native tables are organization-readable. Copy only standalone draft data.
  const dependencies = result.dependencies
  if (result.sources.length || dependencies.records.length || dependencies.contextParticleIds?.length || dependencies.nativeFileIds?.length
    || dependencies.dataViews?.length || dependencies.tableAnalyses?.length || dependencies.googleMail
    || dependencies.personalMemory || dependencies.organizationMemory)
    throw new Error("This draft uses sources with separate access.")
  return draft
}
