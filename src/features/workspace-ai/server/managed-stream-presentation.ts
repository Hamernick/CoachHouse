import type { ManagedNormalChatInput } from "../managed-types"
import type { ManagedChatAuthority } from "../managed-conversation-types"
import type { AgentSessionTurnItemAddedEvent, AgentSessionTurnItemDoneEvent } from "openai/resources/beta/agents/agents"
import { type ManagedOutputText, conciseManagedSummary, hasAttachedText, managedProsePrefix } from "./managed-chat-stream-text"
import { researchDataViewOutputsEnabled } from "./research-output-config"
import { couldStartEmailDraft } from "../lib/managed-communication-draft"
import { communicationDraftsEnabled, requestsGenericEmailTemplate } from "./managed-chat-output"
import { managedAttachmentsEnabled } from "./managed-form-authoring"

export function managedStreamPresentation(input: ManagedNormalChatInput, structured: boolean, prefix: string, signal: AbortSignal,
  read: () => Promise<Extract<ManagedChatAuthority, { state: "authorized" }>>) {
  const contentEligible = !input.nativeDisclosure && !input.port.nativeContext && !input.budgetReply && !input.funding && !hasAttachedText(input.port.prompt)
  const awaitsEmail = !input.port.identity.parentRunId && contentEligible && structured && communicationDraftsEnabled() && requestsGenericEmailTemplate(input.port.prompt)
  let history: Promise<boolean> | undefined
  let published = prefix, lastTime = 0, checkedLength = prefix.length
  let pendingSummary: string | null = null, lastActivity = ""
  async function mayPublish() {
    if (!contentEligible || signal.aborted) return false
    if (input.port.identity.parentRunId && managedAttachmentsEnabled()) {
      history ??= input.port.verifyFileFreeHistory?.().catch(() => false) ?? Promise.resolve(false)
      if (!await history) return false
    }
    const current = await read()
    return !current.nativeContext && !signal.aborted
  }
  async function activity(label: string) {
    if (!input.onActivity || lastActivity === label || signal.aborted) return
    await read()
    if (!signal.aborted) { lastActivity = label; input.onActivity(label) }
  }
  async function output(text: string, force: boolean) {
    if ((!input.onAnswerDelta && !input.onActivity) || !contentEligible || awaitsEmail) return
    if (!force && lastTime && Date.now() - lastTime < 70 && text.length - checkedLength < 64) return
    const candidate = managedProsePrefix(text, structured)
    if (!candidate || !candidate.startsWith(published) || candidate === published) return
    if (structured && communicationDraftsEnabled() && couldStartEmailDraft(candidate)) return
    // Old profiles may serialize a native table through the message branch.
    // Leave the table body to the final authoritative renderer.
    if (researchDataViewOutputsEnabled() && /(?:^|\n)[^\n]*\|/.test(candidate)) return
    if (pendingSummary && input.onActivity && await mayPublish()) { input.onActivity(pendingSummary); lastActivity = pendingSummary; pendingSummary = null }
    if (input.onAnswerDelta && await mayPublish()) {
      input.onAnswerDelta(candidate.slice(published.length))
      published = candidate
      checkedLength = text.length
      lastTime = Date.now()
    }
  }
  return { activity, output, summary(text: string) {
    // Provider-authored summaries are eligible only alongside identified prose.
    // Artifact and source-bearing turns retain only fixed, non-content progress.
    if (input.onActivity && contentEligible) pendingSummary = conciseManagedSummary(text)
  } }
}


export async function observeManagedMessage(event: AgentSessionTurnItemAddedEvent | AgentSessionTurnItemDoneEvent,
  rootTurnId: string, text: ManagedOutputText, presentation: ReturnType<typeof managedStreamPresentation>) {
  const item = event.item
  if (item.type !== "message" || item.turn_id !== rootTurnId || !item.id) return
  const asAnswer = item.role === "assistant" && (item.phase == null || item.phase === "final_answer")
  text.observeMessage(item.id, asAnswer)
  if (item.phase === "commentary") await presentation.activity("Thinking…")
  if (asAnswer) await presentation.output(text.value(true), true)
}
