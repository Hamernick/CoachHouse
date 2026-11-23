import "server-only"

import { z } from "zod"
import type { AgentTextParam } from "openai/resources/beta/agents/agents"
import { managedDocumentDraftSchema, parseManagedDocumentDraft } from "../lib/managed-document-draft"
import { managedPlanFormConfigSchema, parseManagedPlanFormPreview } from "../lib/managed-plan-form-preview"
import { validManagedFormReply } from "./managed-form-authoring"
import { parseManagedFundingReply } from "../lib/managed-funding-reply"
import { researchFormOutputsEnabled } from "./research-output-config"

const message = z.strictObject({ kind: z.literal("message"), text: z.string().trim().min(1).max(1300) })
const documentReply = z.strictObject({ result: z.union([message, managedDocumentDraftSchema]) })
const documentOrFormReply = z.strictObject({ result: z.union([message, managedDocumentDraftSchema, managedPlanFormConfigSchema]) })

export function managedDocumentOutputsEnabled() {
  return process.env.WORKSPACE_AI_DOCUMENT_OUTPUTS === "1" && process.env.NEXT_PUBLIC_WORKSPACE_AI_PRESENTATION === "1"
}

export function managedDocumentOutputConfig(): { instructions: string; format: NonNullable<AgentTextParam["format"]> } | null {
  if (!managedDocumentOutputsEnabled()) return null
  const forms = researchFormOutputsEnabled()
  const jsonSchema = z.toJSONSchema(forms ? documentOrFormReply : documentReply, { target: "draft-7" })
  delete jsonSchema.$schema
  return {
    instructions: "Use the configured result schema. Use message for ordinary answers and clarifications. For an explicit request to draft a new standalone document, use document_draft with a title and a short plain-text body. Use paragraphs and keep the body within 1200 characters. A draft has no authority to save, overwrite, send or publish. Finish any required questions before emitting the final result."
      + (forms ? " For an explicit request for an editable choice form, use plan_form with distinct choices." : ""),
    format: { type: "json_schema", schema: jsonSchema },
  }
}

export function normalizeManagedChatReply(output: string, structured: boolean): string | null {
  if (!structured) return output.trim() && !parseManagedFundingReply(output) && validManagedFormReply(output) ? output : null
  try {
    const parsed = (researchFormOutputsEnabled() ? documentOrFormReply : documentReply).safeParse(JSON.parse(output))
    if (!parsed.success) return null
    const { result } = parsed.data
    if (result.kind === "message") {
      return parseManagedDocumentDraft(result.text) || parseManagedPlanFormPreview(result.text) || parseManagedFundingReply(result.text) ? null : result.text
    }
    return JSON.stringify(result)
  } catch { return null }
}
