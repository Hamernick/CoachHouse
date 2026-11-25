import "server-only"
import { parseManagedPlanFormPreview } from "../lib/managed-plan-form-preview"
import { researchFormOutputsEnabled } from "./research-output-config"

export function managedAttachmentsEnabled() {
  return process.env.WORKSPACE_AI_MANAGED_CHAT_ATTACHMENTS === "1"
}

// Widget Builder's Card / Form / named Select map to one native form. The
// model provides labels and choices only. The user chooses source placement
// and existing plan edges through authorized application actions.
export function managedFormAuthoringInstructions(format: "plain" | "structured" = "plain") {
  if (!researchFormOutputsEnabled()) return null
  const formOutput = format === "structured" ? "use plan_form in the configured result with" : 'return only a compact JSON object with kind="plan_form",'
  return `When the user requests an editable choice form for a plan, ${formOutput} title (1–40 characters), question (1–100) and options (2–6 distinct strings of 1–60 characters each). Use one clear question and concise choices in the user's language. For a follow-up requesting revised question wording, return the updated plan_form with the same title and options. The native card renders and submits the form. Produce no markup, code, action targets, IDs or extra fields. Ask for missing details as plain text. A preview does not save, attach or publish a form.`
}

export function validManagedFormReply(text: string) {
  if (!researchFormOutputsEnabled() || !/^\s*\{/.test(text) || !/"kind"\s*:\s*"plan_form"/.test(text)) return true
  return parseManagedPlanFormPreview(text) !== null
}
