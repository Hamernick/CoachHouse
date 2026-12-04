import { varianceText } from "./managed-worksheet-variance"
import "server-only"
import { managedWorksheetSelectionSchema } from "@/lib/workspace/managed-worksheet-selection"
import { composerContextReferencesSchema } from "@/lib/workspace/composer-context"
import { z } from "zod"
import { getWorkspaceConversation, prepareWorkspaceConversationTurn } from "../conversation-actions"
import { newObjectiveTargetSchema, type ResearchTarget } from "../research-types"
import { researchSnapshotSchema } from "../lib/research-snapshot"
import { loadResearchContext } from "./research-context"
import type { AddChatFundingToWork } from "./managed-funding-operation"
import { executeWorkspaceResearch } from "./research-run"
import { chatAnnotations } from "./chatkit-history"
import { researchPhaseLabels } from "../lib/research-phase"
import { verifyBridge } from "./chatkit-bridge"
import { readAiRequestBody } from "./request-body"
import { boundedResponsesSelected } from "./bounded-responses-chat"
import { uploadedBudgetSourceSchema } from "./private-chat-attachment"
import { managedChatRequestDeployment } from "./managed-chat-session"
import { worksheetProfileAdmitted } from "./managed-worksheet-tool"

export const chatQuote = z.object({ maximumCredits: z.number().int().nonnegative(), tariffVersion: z.string().min(1).max(80),
  embeddingApproval: z.string().min(1).max(80).optional(), approvalParent: z.uuid().nullable().optional(),
  billingMode: z.literal("staging_allowance").optional() })
const execution = z.object({ actor: z.uuid(), scope: newObjectiveTargetSchema, root: z.uuid().nullable(), run: z.uuid(),
  worksheetSelection: managedWorksheetSelectionSchema.optional(), managedOnly: z.literal(true).optional(), prompt: z.string().trim().min(1).max(2000), quote: chatQuote, context: composerContextReferencesSchema.optional(), uploadedBudget: uploadedBudgetSourceSchema.optional() })

// The app gateway and the independently signed callback both resolve the
// trusted deployment. A request cannot opt itself into worksheet execution.
export async function chatKitWorksheetAdmitted(request: Request, quote: z.infer<typeof chatQuote>) {
  const deployment = await managedChatRequestDeployment(request,false,true)
  return deployment.selected && deployment.worksheet === true
    && !deployment.questionsEnabled && !deployment.nativeContextEnabled && !deployment.fundingEnabled
    && worksheetProfileAdmitted(deployment.configuration, deployment.providerProjectId)
    && quote.maximumCredits === deployment.configuration.maxCredits && quote.tariffVersion === deployment.configuration.tariff.version
    && quote.billingMode === "staging_allowance" && !quote.embeddingApproval && !quote.approvalParent
}

function conversationChanged() {
  return new Response(JSON.stringify({ admissionDenied: "conversation_changed" }) + "\n", { headers: streamHeaders })
}

const admissionRefusals = new Set([
  "credits_unavailable", "usage_limit", "staging_capacity_busy", "sources_changed",
  "conversation_changed", "pricing_changed", "ai_disabled", "staging_not_authorized", "managed_profile_changed",
])

const streamHeaders = { "Cache-Control": "no-store", "Content-Type": "application/x-ndjson" }

export async function executeChatKitTurn(request: Request, addFundingToWork?: AddChatFundingToWork) {
  try {
    const raw = await readAiRequestBody(request, true)
    if (!await verifyBridge(request, raw)) return new Response(null, { status: 403 })
    const turn = execution.parse(JSON.parse(raw))
    const bounded = boundedResponsesSelected()
    if (turn.worksheetSelection && (bounded || !turn.managedOnly || turn.root || turn.context?.length || turn.uploadedBudget
      || !await chatKitWorksheetAdmitted(request, turn.quote))) {
      return new Response(JSON.stringify({ admissionDenied: "sources_changed" }) + "\n", { headers: streamHeaders })
    }
    const context = bounded || turn.worksheetSelection
      ? await loadResearchContext(turn.scope, false, { includeDataViewSources: false })
      : await loadResearchContext(turn.scope, !(turn.managedOnly && turn.root))
    if (context.user.id !== turn.actor) return new Response(null, { status: 403 })
    const history = turn.root ? await getWorkspaceConversation(turn.scope, turn.root) : null
    const parent = history?.turns?.at(-1)
    if (turn.root && (!parent || parent.unavailable))
      return conversationChanged()
    const { approvalParent, ...quote } = turn.quote
    if (quote.embeddingApproval && (quote.embeddingApproval !== quote.tariffVersion || approvalParent !== (parent?.id ?? null))) return conversationChanged()
    // The managed reservation binds to the saved turn's revision. A new chat message
    // doesn't write the canvas. Its execution rechecks current actor and source access.
    let target: ResearchTarget = turn.scope
    if (parent && !bounded) {
      if (turn.managedOnly && parent.managedChat && !parent.applied) {
        if (parent.target?.mode !== "new_objective" || parent.target.organizationId !== turn.scope.organizationId ||
            parent.target.canvasId !== turn.scope.canvasId || parent.rootId !== turn.root) return conversationChanged()
        target = parent.target
      } else {
        const next = await prepareWorkspaceConversationTurn(turn.scope, parent.id)
        if (!next.target) return conversationChanged()
        if (turn.managedOnly && parent.managedChat && next.target.mode !== "new_objective")
          return new Response(JSON.stringify({ admissionDenied: "managed_profile_changed" }) + "\n", { headers: streamHeaders })
        target = next.target
      }
    }
    const headers = new Headers({ origin: new URL(request.url).origin, host: request.headers.get("host") ?? "",
      cookie: request.headers.get("cookie") ?? "", "content-type": "application/json" })
    if (turn.managedOnly) headers.set("x-managed-only", "1")
    const research = new Request(request.url, { method: "POST", headers, signal: request.signal,
      body: JSON.stringify({ id: turn.run, target, parentRunId: parent?.id, prompt: turn.prompt, context: turn.context, skill: "planning",
        ...(turn.worksheetSelection ? { worksheetSelection: turn.worksheetSelection } : {}), ...quote }) })
    const encoder = new TextEncoder()
    let connected = true
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (event: object) => { if (connected) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n")) }
        try {
          const response = await executeWorkspaceResearch(research, phase => emit({ activity: researchPhaseLabels[phase] }), delta => emit({ delta }), addFundingToWork,
            turn.uploadedBudget && { ...turn.uploadedBudget, root: turn.root, actorId: turn.actor }, text => emit({ activity: text }))
          const result = await response.json()
          if (!response.ok && result.reserved === false) {
            const code = result.failure?.code
            emit({ admissionDenied: admissionRefusals.has(code) ? code : "message_not_sent" })
            return
          }
          if (!response.ok || result.run?.id !== turn.run) throw new Error()
          const run = researchSnapshotSchema.parse(result.run)
          if (run.result?.varianceReport) emit({ answer: varianceText(run.result.varianceReport), annotations: [] })
          else if (run.pendingQuestion) emit({ questionnaire: true })
          else if (run.result?.summary) emit({ answer: run.result.summary, annotations: chatAnnotations(run.result.sources, new URL(request.url).origin) })
          else throw new Error()
        } catch { emit({ error: true }) }
        finally { if (connected) controller.close() }
      },
      cancel() { connected = false },
    })
    return new Response(stream, { headers: streamHeaders })
  } catch { return new Response(null, { status: 400 }) }
}
