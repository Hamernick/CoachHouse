import "server-only"

import { z } from "zod"
import { modelBudgetRevisionEnvelope } from "../lib/managed-budget-table-revision"
import { parseManagedWidget } from "../lib/managed-widget"
import { managedWidgetAuthoringEnabled, managedWidgetAuthoringInstructions } from "./managed-widget-authoring"
import type { AgentTextParam } from "openai/resources/beta/agents/agents"
import { managedBudgetTableSchema, parseManagedBudgetTable } from "../lib/managed-budget-table"
import { managedDocumentDraftSchema, parseManagedDocumentDraft } from "../lib/managed-document-draft"
import { managedPlanFormConfigSchema, parseManagedPlanFormPreview } from "../lib/managed-plan-form-preview"
import { managedFormAuthoringInstructions, validManagedFormReply } from "./managed-form-authoring"
import { parseManagedFundingReply } from "../lib/managed-funding-reply"
import { researchDataViewOutputsEnabled, researchFormOutputsEnabled } from "./research-output-config"

const message = z.strictObject({ kind: z.literal("message"), text: z.string().trim().min(1).max(1300) })

// A structured envelope may contain whitespace and escaped characters. Only
// the validated, canonical result is stored in the existing reply column.
export const structuredChatEnvelopeLimit = 16_000

function managedDocumentOutputsEnabled() {
  return process.env.WORKSPACE_AI_DOCUMENT_OUTPUTS === "1" && process.env.NEXT_PUBLIC_WORKSPACE_AI_PRESENTATION === "1"
}

export function managedChatStructuredOutputEnabled() {
  return managedDocumentOutputsEnabled() || researchDataViewOutputsEnabled()
}

function managedChatReplySchema(documents: boolean, budgets: boolean, forms: boolean) {
  return z.strictObject({ result: z.union([
    message,
    ...(managedWidgetAuthoringEnabled() ? [z.strictObject({ kind: z.literal("widget"), json: z.string().min(1).max(1500) })] : []),
    ...(documents ? [managedDocumentDraftSchema] : []),
    ...(budgets ? [managedBudgetTableSchema] : []),
    ...(forms ? [managedPlanFormConfigSchema] : []),
  ]) })
}

export function managedChatOutputConfig(): { instructions: string; format: NonNullable<AgentTextParam["format"]> } | null {
  const documents = managedDocumentOutputsEnabled()
  const budgets = researchDataViewOutputsEnabled()
  if (!documents && !budgets) return null
  const formInstructions = managedFormAuthoringInstructions("structured")
  const forms = Boolean(formInstructions)
  const jsonSchema = z.toJSONSchema(managedChatReplySchema(documents, budgets, forms), { target: "draft-7" })
  delete jsonSchema.$schema
  return {
    instructions: "Use the configured result schema. Use message for ordinary answers and clarifications."
      + (managedWidgetAuthoringEnabled() ? " " + managedWidgetAuthoringInstructions() + " For a display widget, put the hydrated tree as a JSON string in the widget result’s json field." : "")
      + (documents ? " For an explicit request to draft a new standalone document, use document_draft with a title and a short plain-text body. Use paragraphs and keep the body within 1200 characters." : "")
      + " A draft has no authority to save, overwrite, send or publish. Finish any required questions before emitting the final result."
      + (formInstructions ? " " + formInstructions : "")
      + (budgets && process.env.WORKSPACE_AI_MANAGED_BUDGET_CONTINUATIONS === "1"
        ? " Use budget_table for a standalone editable program budget on any turn. To revise a budget, return the complete updated table with the existing title and all unchanged rows and amounts. Change only what the user requested. For a separate budget or copy, follow the explicit request. Use message for an ambiguous target, commentary, or budgets that depend on a file, selected document or funding context. Never use Markdown or a display widget for an editable budget. Supply one to eight Category and Amount (USD) rows. Amounts are decimal strings without currency symbols, commas, or formulas. Use 0.00 for unknown template amounts. Never invent rates or claim compliance."
        : (budgets ? " Use budget_table for a request to create a program budget, budget template or editable budget table on the first chat turn without a file or selected source. Use the program and figures the user supplies. For a blank template use 0.00 for unknown amounts. Do not invent rates or imply the budget is certified or compliant. Supply a title and one to eight rows with Category and Amount (USD). Send amount as a decimal string without a currency symbol, commas, or formulas. For budgets that depend on files, selected documents or earlier chat content, use message." : "")),
    format: { type: "json_schema", schema: jsonSchema },
  }
}

export function normalizeManagedChatReply(output: string, structured: boolean): string | null {
  if (modelBudgetRevisionEnvelope(output)) return null
  if (!structured && /^\s*\{/.test(output) && /"type"\s*:\s*"(?:Card|ListView)"/.test(output)) {
    const widget = parseManagedWidget(output)
    return managedWidgetAuthoringEnabled() && widget ? JSON.stringify(widget) : null
  }
  if (!structured) return output.trim() && !parseManagedFundingReply(output) && !parseManagedBudgetTable(output) &&
    validManagedFormReply(output) ? output : null
  try {
    const parsed = managedChatReplySchema(managedDocumentOutputsEnabled(), researchDataViewOutputsEnabled(), researchFormOutputsEnabled())
      .safeParse(JSON.parse(output))
    if (!parsed.success) return null
    const { result } = parsed.data
    if (result.kind === "message") {
      return parseManagedWidget(result.text) || parseManagedDocumentDraft(result.text) || parseManagedPlanFormPreview(result.text) ||
        parseManagedFundingReply(result.text) || parseManagedBudgetTable(result.text) ? null : result.text
    }
    if (result.kind === "widget") {
      const widget = parseManagedWidget(result.json)
      return widget ? JSON.stringify(widget) : null
    }
    const canonical = JSON.stringify(result)
    return canonical.length <= 1500 ? canonical : null
  } catch { return null }
}
