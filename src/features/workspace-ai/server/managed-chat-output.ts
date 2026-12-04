import "server-only"
import type { ManagedNativeContextPrepared } from "../managed-conversation-types"

import { managedCanvasPlanSchema } from "@/lib/workspace/managed-canvas-plan"
import { managedCanvasPlansEnabled } from "./managed-canvas-plan"
import { z } from "zod"
import { modelBudgetRevisionEnvelope } from "../lib/managed-budget-table-revision"
import { parseManagedWidget } from "../lib/managed-widget"
import { managedWidgetAuthoringEnabled, managedWidgetAuthoringInstructions } from "./managed-widget-authoring"
import type { AgentTextParam } from "openai/resources/beta/agents/agents"
import { managedBudgetTableSchema, parseManagedBudgetTable } from "../lib/managed-budget-table"
import { emailDraftFromMessage, managedCommunicationDraftSchema, starterEmailDraft } from "../lib/managed-communication-draft"
import { managedAuthoringDraftSchema, parseManagedDocumentDraft } from "../lib/managed-document-draft"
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

export function communicationDraftsEnabled() {
  return managedDocumentOutputsEnabled() && process.env.WORKSPACE_AI_COMMUNICATION_DRAFTS === "1"
}

// Only an entire request delegating the email content qualifies for a starter.
export function requestsGenericEmailTemplate(prompt: string) {
  const request = /^(?:please\s+)?(?:(?:would|could|can) you\s+)?(?:please\s+)?(?:draft|write|compose|create|generate|make|prepare)\s+(?:(?:me|us)\s+)?(?:(?:a|an|one)\s+)?(?:(?:random|sample|example)\s+)?e-?mail\b/i
  const text = prompt.trim()
  const match = request.exec(text)
  if (!match) return false
  const remainder = text.slice(match[0].length).toLowerCase().replace(/[.,!?—–-]+/g, " ").replace(/\s+/g, " ").trim()
  return /^(?:please )?(?:(?:(?:it )?(?:can|could) be (?:about )?anything|about anything|any topic|you (?:can )?(?:choose|pick) the topic)(?: like a template)?(?: (?:just )?make (?:one|it) up)?|(?:just )?make (?:one|it) up)(?: please)?$/.test(remainder)
}

function replyDeclinesOrReportsError(text: string) {
  // Provider refusal events never enter the message schema. Preserve ordinary
  // messages that also communicate a refusal, a safety boundary, or a failure.
  return /\b(?:cannot|can['’]t|couldn['’]t|unable|won['’]t|will not|refus\w*|declin\w*|not (?:allowed|authorized|permitted|able)|error|failed|unavailable|unsafe|safety|policy|sorry|apologi[sz]e)\b/i.test(text)
}

export function managedChatMessage(prompt: string, disclosure?: ManagedNativeContextPrepared["disclosure"], previousResponseCanceled = false) {
  if (!disclosure && !previousResponseCanceled) return prompt
  return JSON.stringify({
    ...(previousResponseCanceled && !disclosure ? { previousResponseStatus: "canceled" } : {}),
    message: prompt,
    ...(disclosure ? { selectedContext: [disclosure] } : {}),
  })
}

function managedChatReplySchema(documents: boolean, budgets: boolean, forms: boolean) {
  return z.strictObject({ result: z.union([
    message,
    ...(managedWidgetAuthoringEnabled() ? [z.strictObject({ kind: z.literal("widget"), json: z.string().min(1).max(1500) })] : []),
    ...(documents ? [managedAuthoringDraftSchema] : []),
    ...(communicationDraftsEnabled() ? managedCommunicationDraftSchema.options : []),
    ...(budgets ? [managedBudgetTableSchema] : []),
    ...(forms ? [managedPlanFormConfigSchema] : []),
  ]) })
}

export function managedChatOutputConfig(canvasPlans = false): { instructions: string; format: NonNullable<AgentTextParam["format"]> } | null {
  if (canvasPlans && managedCanvasPlansEnabled()) {
    // The application validates string lengths again when binding native items.
    const schema = z.toJSONSchema(z.strictObject({ result: managedCanvasPlanSchema }), {
      target: "draft-7",
      override: ({ jsonSchema }) => {
        if (jsonSchema.type === "string") {
          delete jsonSchema.minLength
          delete jsonSchema.maxLength
        }
      },
    })
    delete schema.$schema
    return {
      instructions: "Draft one editable canvas_plan now, containing every requested deliverable. Use note for a brief, budget for USD line items, and form for usable questions. Preserve supplied facts, shift options, exact budget amounts, row counts, and totals. Write “To be confirmed” for unspecified logistics. Label proposed estimates as estimates. Never invent confirmed names, dates, locations, or commitments. Do not ask follow-up questions or claim the plan is already saved.",
      format: { type: "json_schema", schema },
    }
  }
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
      + (documents ? " For an explicit request to draft a new standalone document, use document_draft with a title and a short plain-text body. For a presentation, slides or PowerPoint request, use presentation_draft. Supply the deck title and one text block per content slide, separated by blank lines. Start each block with its short heading on a line by itself, then the slide text. The deck title creates the cover. Keep each draft body within 1200 characters." : "")
      + (communicationDraftsEnabled()
        ? " When the user wants an email written or revised, return an editable email_draft with a single-line subject and body. Interpret the whole conversation. If they leave the topic or audience up to you, choose a neutral example and draft it now. Use placeholders for unknown specifics. Ask a question only when missing information is essential to the requested draft. Answer questions about email normally. For an announcement use announcement_draft with a headline and body. For a short text-only social post use short_social_draft with a private working title and post copy. For a requested revision return the entire revised draft in its original format. Do not add recipients, delivery settings or media. Ask for clarification when the requested format needs media or a specific platform format you cannot provide."
        : "")
      + " A draft has no authority to save, overwrite, send or publish. Finish any required questions before emitting the final result."
      + (formInstructions ? " " + formInstructions : "")
      + (budgets && process.env.WORKSPACE_AI_MANAGED_BUDGET_CONTINUATIONS === "1"
        ? " Use budget_table for a standalone editable program budget on any turn. To revise a budget, return the complete updated table with the existing title and all unchanged rows and amounts. Change only what the user requested. For a separate budget or copy, follow the explicit request. Use message for an ambiguous target, commentary, or budgets that depend on a file, selected document or funding context. Never use Markdown or a display widget for an editable budget. Supply one to eight Category and Amount (USD) rows. Amounts are decimal strings without currency symbols, commas, or formulas. Use 0.00 for unknown template amounts. Never invent rates or claim compliance."
        : (budgets ? " Use budget_table for a request to create a program budget, budget template or editable budget table on the first chat turn without a file or selected source. Use the program and figures the user supplies. For a blank template use 0.00 for unknown amounts. Do not invent rates or imply the budget is certified or compliant. Supply a title and one to eight rows with Category and Amount (USD). Send amount as a decimal string without a currency symbol, commas, or formulas. For budgets that depend on files, selected documents or earlier chat content, use message." : "")),
    format: { type: "json_schema", schema: jsonSchema },
  }
}

export function normalizeManagedChatReply(output: string, structured: boolean, offerStarter = false): string | null {
  if (modelBudgetRevisionEnvelope(output)) return null
  if (!structured && /^\s*\{/.test(output) && /"type"\s*:\s*"(?:Card|ListView)"/.test(output)) {
    const widget = parseManagedWidget(output)
    return managedWidgetAuthoringEnabled() && widget ? JSON.stringify(widget) : null
  }
  if (!structured) return output.trim() && !parseManagedDocumentDraft(output) && !parseManagedFundingReply(output) && !parseManagedBudgetTable(output) &&
    validManagedFormReply(output) ? output : null
  try {
    const parsed = managedChatReplySchema(managedDocumentOutputsEnabled(), researchDataViewOutputsEnabled(), researchFormOutputsEnabled())
      .safeParse(JSON.parse(output))
    if (!parsed.success) return null
    const { result } = parsed.data
    if (result.kind === "message") {
      if (parseManagedWidget(result.text) || parseManagedDocumentDraft(result.text) || parseManagedPlanFormPreview(result.text) ||
        parseManagedFundingReply(result.text) || parseManagedBudgetTable(result.text)) return null
      if (!communicationDraftsEnabled()) return result.text
      return emailDraftFromMessage(result.text) ??
        (offerStarter && !replyDeclinesOrReportsError(result.text) ? JSON.stringify(starterEmailDraft) : result.text)
    }
    if (result.kind === "widget") {
      const widget = parseManagedWidget(result.json)
      return widget ? JSON.stringify(widget) : null
    }
    const canonical = JSON.stringify(result)
    return canonical.length <= 1500 ? canonical : null
  } catch { return null }
}
