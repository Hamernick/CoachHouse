import "server-only"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { createHash } from "node:crypto"
import { managedCanvasPlanSchema, planBudgetTotal, requestsManagedCanvasPlan } from "@/lib/workspace/managed-canvas-plan"
import { bindResearch } from "../lib/research-contract"
import type { NewObjectiveTarget, ResearchResult } from "../research-types"
import { assertResearchOutputAvailability, researchDataViewOutputsEnabled, researchFormOutputsEnabled } from "./research-output-config"

export function managedCanvasPlansEnabled() {
  return process.env.WORKSPACE_AI_MANAGED_CANVAS_PLANS === "1" && process.env.NEXT_PUBLIC_WORKSPACE_AI_ENABLED === "true"
    && process.env.WORKSPACE_AI_MANAGED_FUNDING_ENABLED !== "1" && process.env.WORKSPACE_AI_MANAGED_NATIVE_CONTEXT_ENABLED !== "1"
    && process.env.WORKSPACE_AI_MANAGED_QUESTIONS_ENABLED !== "1" && researchDataViewOutputsEnabled() && researchFormOutputsEnabled()
}

export function canvasPlanActorAllowed(organizationId: string, actorId: string, canvasId: string | null) {
  return managedCanvasPlansEnabled()
    && process.env.WORKSPACE_AI_MANAGED_CANVAS_PLAN_ORGANIZATION_ID === organizationId
    && process.env.WORKSPACE_AI_MANAGED_CANVAS_PLAN_ACTOR_ID === actorId
    && (process.env.WORKSPACE_AI_MANAGED_CANVAS_PLAN_CANVAS_ID === (canvasId ?? "default")
      || (organizationId === actorId && process.env.WORKSPACE_AI_MANAGED_CANVAS_PLAN_SCOPE === "personal_account"))
}

export async function claimManagedCanvasPlanTrial(runId: string, organizationId: string, actorId: string, canvasId: string | null, configurationHash: string) {
  const { data, error } = await createSupabaseAdminClient({ actorId, requestTimeoutMs: 10000 }).rpc("manage_workspace_ai_canvas_plan", {
    p_action: "claim", p_id: runId, p_org_id: organizationId, p_actor_id: actorId,
    p_payload: { canvasId, configurationHash },
  })
  return !error && data === true
}

function identity(run: string, key: string) {
  const bytes = createHash("sha256").update(JSON.stringify(["managed-canvas-plan-v1", run, key])).digest()
  bytes[6] = (bytes[6] & 15) | 80
  bytes[8] = (bytes[8] & 63) | 128
  const hex = bytes.toString("hex")
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20,32)].join("-")
}

/** Bind only plain first-turn, provider-authored items. All IDs and authority come from the app. */
export function bindManagedCanvasPlan(value: unknown, prompt: string, run: string, target: NewObjectiveTarget, contextFingerprint: string) {
  if (!managedCanvasPlansEnabled() || !requestsManagedCanvasPlan(prompt)) throw Error("Canvas plan unavailable")
  const plan = managedCanvasPlanSchema.parse(value)
  const budgets = plan.items.filter(item => item.kind === "budget")
  const figures = [...new Set(prompt.match(/\$\s*\d[\d,]*(?:\.\d{1,2})?/g)?.map(value => value.replace(/[$,\s]/g, "")))]
  if (/\bbudget\b/i.test(prompt) && !budgets.length) throw Error("Missing requested budget")
  if (/\bform\b/i.test(prompt) && !plan.items.some(item => item.kind === "form")) throw Error("Missing requested form")
  if (/\b(?:brief|document)\b/i.test(prompt) && !plan.items.some(item => item.kind === "note")) throw Error("Missing requested brief")
  const count = /\b(one|two|three|four|five|six|seven|eight|\d+) line items?\b/i.exec(prompt)?.[1].toLowerCase()
  const counts = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight"]
  if (count && budgets.length === 1 && budgets[0].rows.length !== (Number(count) || counts.indexOf(count))) throw Error("Budget line count differs from the request")
  if (budgets.length === 1 && figures.length === 1 && !/\b(?:under|up to|maximum|limit|per person)\b/i.test(prompt)
    && Number(figures[0]).toFixed(2) !== planBudgetTotal(budgets[0].rows)) throw Error("Budget total differs from the request")
  const bindings: NonNullable<ResearchResult["outputBindings"]> = []
  const items = plan.items.map((item, index) => {
    const key = "item_" + (index + 1)
    const common = { key, title: item.title, evidenceIds: [], referenceId: null, dependsOn: [] }
    if (item.kind === "form") return { ...common, kind: "form", description: item.questions.map(q => q.label).join(" · "),
      form: { questions: item.questions.map((field, i) => ({ ...field, id: identity(run, key + "_question_" + i) })) } }
    if (item.kind === "budget") {
      const viewId = identity(run, key + "_view")
      bindings.push({ kind: "data_view", itemKey: key, viewId, requestId: identity(run, key + "_create"), budgetRows: item.rows })
      return { ...common, kind: "data_view", dataView: { kind: "table", sourceViewId: viewId },
        description: [...item.rows.map(row => row.category + " · $" + row.amount), "Total · $" + planBudgetTotal(item.rows)].join("\n") }
    }
    return { ...common, kind: "note", description: item.body }
  })
  const result = bindResearch(JSON.stringify({ responseKind: "proposal", title: plan.title, summary: plan.summary, items,
    decisions: [], questions: [], removeReferences: [], answerEvidenceIds: [] }), [], target, run)
  assertResearchOutputAvailability(result.items)
  return { ...result, dependencies: { version: 1 as const, contextFingerprint, records: [] }, outputBindings: bindings }
}


export async function assertManagedCanvasPlanAccess(runId: string, organizationId: string, actorId: string, canvasId: string | null) {
  const { data, error } = await createSupabaseAdminClient({ actorId, requestTimeoutMs: 10000 }).rpc("manage_workspace_ai_conversation", {
    p_action: "read", p_id: runId, p_org_id: organizationId, p_actor_id: actorId, p_payload: {},
  })
  if (error || !data || typeof data !== "object" || Array.isArray(data) || data.state !== "authorized" || data.canvasId !== canvasId)
    throw Error("Canvas plan unavailable")
}
