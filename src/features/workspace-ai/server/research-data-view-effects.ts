import "server-only"
import { createProjectDataViewCommandSchema, createExistingDataViewCommandSchema, dataViewCreateReceiptSchema } from "@/features/workspace-data-views"
import { readProjectDataViewCreation, readExistingDataViewCreation, createLinkedSheetView, runDataViewCommand } from "@/features/workspace-data-views/server"
import { researchViewBinding, type ResearchSourceEffect } from "../lib/research-data-view"
import { readPlanBudgetCreation } from "./plan-budget-creation"
import { createBudgetViewCommand, defaultBudgetColumns } from "../lib/managed-budget-table-placement"
import type { ResearchResult } from "../research-types"

export function researchDataViewCommands(result: ResearchResult, canvasId?: string | null) {
  return result.items.filter(item => item.kind === "data_view").map(item => {
    const binding = researchViewBinding(result.outputBindings, item.key)
    if (binding.budgetRows) {
      if (item.dataView?.kind !== "table" || item.dataView.sourceViewId !== binding.viewId || binding.existingSource)
        throw Error("Plan budget identity changed")
      return { key: item.key, existingSource: undefined, command: createBudgetViewCommand({ kind: "budget_table", title: item.title,
        rows: binding.budgetRows, columns: defaultBudgetColumns }, result.target.organizationId, binding.viewId, binding.requestId) }
    }
    const source=item.dataView?.kind==="projects"?item.dataView:binding.existingSource?.source
    if(!source || (item.dataView?.kind!=="projects" && (item.dataView?.sourceViewId!==binding.existingSource?.viewId||item.dataView?.kind!==source.kind)))throw Error("Data view source identity changed")
    const schema=source.kind==="projects"?createProjectDataViewCommandSchema:createExistingDataViewCommandSchema
    return { key: item.key, existingSource:binding.existingSource, command: schema.parse({ action: "create_view", organizationId: result.target.organizationId,
      viewId: binding.viewId, requestId: binding.requestId, name: item.title, source, ...(source.kind === "table" && canvasId !== undefined ? { canvasId: canvasId ?? "default" } : {}) }) }
  })
}

/** Read-only inspection proves the exact source operation, not merely that an
 * actor with access can find a view with the same public UUID. */
export async function inspectResearchDataViewEffects(result: ResearchResult, canvasId?: string | null): Promise<ResearchSourceEffect[]> {
  return Promise.all(researchDataViewCommands(result, canvasId).map(async ({ key, command, existingSource }) => {
    const reply = await (command.source.kind === "new_table" ? readPlanBudgetCreation(command, canvasId) : command.source.kind==="projects"?readProjectDataViewCreation(command):readExistingDataViewCreation(command,existingSource))
    const base = { key, kind: "data_view" as const, viewId: command.viewId, name: null }
    if (!reply.ok) return { ...base, status: reply.code === "denied" ? "denied" as const : reply.code === "conflict" ? "conflict" as const : "uncertain" as const,
      message: reply.code === "denied" ? "Current source access could not be verified. Creation status is unavailable." : "Creation could not be confirmed. Retry the same saved draft." }
    if (!reply.data.receipt) return { ...base, status: "not_created" as const, message: "No creation receipt for this exact request. The plan is unchanged." }
    if (!reply.data.view) return { ...base, status: "denied" as const, message: "Creation is confirmed, but the saved view is no longer available. It will not be recreated." }
    return { ...base, name: reply.data.view.name, status: "created" as const, message: "Saved view creation confirmed. Plan application is separate." }
  }))
}

/** Called only after explicit Apply and a verified durable attempted draft.
 * Completed effects are read, never executed again; failures remain per source. */
export async function applyResearchDataViewEffects(result: ResearchResult, canvasId?: string | null): Promise<ResearchSourceEffect[]> {
  const commands = researchDataViewCommands(result, canvasId)
  const effects = await inspectResearchDataViewEffects(result, canvasId)
  for (const [index, entry] of commands.entries()) {
    if (effects[index].status !== "not_created") continue
    const reply = await (entry.command.source.kind==="sheets"?createLinkedSheetView(entry.command,entry.existingSource):runDataViewCommand(entry.command))
    if (!reply.ok) {
      effects[index] = { ...effects[index], status: reply.code === "denied" ? "denied" : reply.code === "conflict" ? "conflict" : "uncertain", message: reply.error }
      continue
    }
    const receipt = dataViewCreateReceiptSchema.safeParse(reply.data)
    if (!receipt.success || receipt.data.viewId !== entry.command.viewId) {
      effects[index] = { ...effects[index], status: "uncertain", message: "The response did not confirm this view. Check its saved receipt before retrying." }
      continue
    }
    effects[index] = { ...effects[index], name: entry.command.name, status: "created", message: "Saved view created. Plan application is separate." }
  }
  return effects
}
