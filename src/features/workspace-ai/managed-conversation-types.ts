import type { z } from "zod"
import type {
  ManagedChatAccountingUnknown, ManagedChatAdmission, ManagedChatCancel, ManagedChatClaim,
  ManagedChatExisting, ManagedChatFinancialState, ManagedChatIdentity, ManagedChatMemberBilling,
  ManagedChatRecorded, ManagedChatReserveInput, ManagedChatUsage,
} from "@/features/ai-credits/accounting"
import type { researchSnapshotSchema } from "./lib/research-snapshot"

/** Deployment-owned configuration; never accepted from a browser request. */
export type ManagedConversationConfiguration = Pick<ManagedChatReserveInput,
  "generationEnabled" | "maximumProviderExposureMicrodollars" | "boundEvidence" |
  "maxCredits" | "tariff" | "memberBillingEnabled" | "staging"> & { configurationHash: string }

export type ManagedChatAuthority = {
  state: "authorized"
  identity: ManagedChatIdentity
  canvasId: string | null
  providerSessionId: string | null
  rootTurnId: string | null
  previousRootTurnId: string | null
  knownRootTurnIds: readonly string[]
} | {
  state: "unavailable"
  runId: string
  reason: "access_denied" | "conversation_changed" | "sources_changed"
} | ManagedChatAccountingUnknown

type ManagedChatObservation = {
  providerSessionId: string
  rootTurnId: string
  usage: ManagedChatUsage | null
  observationSequence: number
}

/** Only a durable answer/clarification may contain assistant text. */
export type ManagedChatCompleteInput = ManagedChatObservation & ({
  outcome: "succeeded"
  replyKind: "answer" | "clarify"
  summary: string
} | {
  outcome: "failed" | "canceled"
  replyKind: null
  summary: null
})

export type ManagedChatCompletion = {
  state: "recorded"
  runId: string
  memberBilling: ManagedChatMemberBilling
  providerCostState: "unconfirmed"
  snapshot: z.infer<typeof researchSnapshotSchema>
} | ManagedChatExisting | ManagedChatAccountingUnknown

export type ManagedChatUsageObservation = ManagedChatObservation

export type ManagedChatStopReceiptInput = {
  operationId: string
  providerSessionId: string
  providerRequestId: string | null
  transport: "accepted" | "unknown"
}

/** Ownership-only expense stop; this capability never returns conversation text. */
export type ManagedChatStopPort = {
  state: "managed"
  runId: string
  cancel(input: { operationId: string }): Promise<ManagedChatCancel>
  bindStopReceipt(input: ManagedChatStopReceiptInput): Promise<ManagedChatRecorded>
} | { state: "not_managed" } | ManagedChatAccountingUnknown

/** One server-owned conversation boundary. Every authority read is fresh;
 * only a durable claim with dispatch:true permits a provider submission.
 * An existing or unknown receipt never authorizes another submission.
 */
export type ManagedChatPort = {
  readonly identity: Readonly<ManagedChatIdentity>
  readonly prompt: string
  reserve(configuration: ManagedConversationConfiguration): Promise<ManagedChatAdmission>
  readAuthority(): Promise<ManagedChatAuthority>
  claim(input: { kind: "start" | "continue" }): Promise<ManagedChatClaim>
  bind(input: {
    providerSessionId: string | null
    rootTurnId: string | null
    providerRequestId: string | null
    transport: "accepted" | "unknown"
  }): Promise<ManagedChatRecorded>
  complete(input: ManagedChatCompleteInput): Promise<ManagedChatCompletion>
  cancel(input: { operationId: string }): Promise<ManagedChatCancel>
  bindStopReceipt(input: ManagedChatStopReceiptInput): Promise<ManagedChatRecorded>
  observeUsage(input: ManagedChatUsageObservation): Promise<ManagedChatFinancialState>
}
