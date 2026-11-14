import "server-only"
import { createHash } from "node:crypto"
import type { ManagedEvaluationPolicy } from "@/features/ai-credits/accounting"
import type { SessionCreateParamsNonStreaming } from "openai/resources/beta/agents/sessions/sessions"
import { MANAGED_SYNTHETIC_BOUNDARY_VERSION, MANAGED_SYNTHETIC_FUNCTION_NAME, prepareManagedSyntheticTurn, type ManagedDataAuthority, type ManagedDataBinding } from "./managed-data-boundary"

/** Proposed configuration only. This module performs no provider or database I/O. */
export const managedEvaluation = {
  version: "m1a-synthetic-v1",
  model: "gpt-6-astra",
  apiContract: "agents=v1",
  maximumSessions: 1,
  maximumAdmittedTurns: 3,
  maximumConcurrentEvaluations: 1,
  maximumFunctionCalls: 3,
  sdkRetries: 0,
  requestTimeoutMs: 15_000,
  turnDeadlineMs: 120_000,
  proposedSessionLimitCents: 100,
  authorizedMicrodollars: 0,
  maximumExposureMicrodollars: null,
  dispatchAllowed: false,
  customerBillingEnabled: false,
  cancellation: "request_then_retrieve" as const,
  usageObservationSeconds: [0, 1, 2, 4, 8, 16],
} as const

/** P10-reviewed standard pricing. Cache-write charges are not separately observable
 * in this projection; this remains an incomplete provisional estimate. */
export const managedEvaluationTariff = {
  version: "openai-gpt-6-astra-standard-2026-11-14", model: "gpt-6-astra",
  inputMicrodollarsPerMillion: 10_000_000, cachedMicrodollarsPerMillion: 1_000_000, outputMicrodollarsPerMillion: 50_000_000,
  // Existing schema denomination only. M1a never charges or quotes credits.
  microdollarsPerCredit: 2_000,
  sources: ["https://developers.openai.com/api/docs/pricing", "https://developers.openai.com/api/docs/models/gpt-6-astra"],
} as const

export function managedEvaluationInput(binding: ManagedDataBinding, authority: ManagedDataAuthority,
  fixtureId: "function-roundtrip" | "same-session-follow-up" | "cancellation") {
  return prepareManagedSyntheticTurn({ binding, fixtureId, configuration: {
    boundaryVersion: MANAGED_SYNTHETIC_BOUNDARY_VERSION, dataClass: "synthetic", environment: "none", functionNames: [MANAGED_SYNTHETIC_FUNCTION_NAME],
  } }, authority).input
}

export function managedEvaluationRequest(binding: ManagedDataBinding, authority: ManagedDataAuthority): SessionCreateParamsNonStreaming {
  return {
    agent: {
      model: managedEvaluation.model,
      instructions: "This is a synthetic integration test. Use only the supplied harmless function. No customer data, files, external research, or application changes.",
      service_tier: "default",
      reasoning: { effort: "low" },
      text: { verbosity: "low" },
      multi_agent: { enabled: false },
      compaction: { async: false },
      tools: [{ type: "function", name: MANAGED_SYNTHETIC_FUNCTION_NAME, description: "Return the fixed synthetic test value.",
        parameters: { type: "object", properties: { fixture: { type: "string", enum: ["m1a-fixed-probe-v1"] } }, required: ["fixture"], additionalProperties: false } }],
    },
    environment: { type: "none" },
    input: managedEvaluationInput(binding, authority, "function-roundtrip"),
    review: "none",
    vault_ids: [],
    spend_control: { limit: managedEvaluation.proposedSessionLimitCents },
    stream: false,
  }
}

/** P09 consumes this policy through evaluateManagedAdmission, then the existing
 * atomic ledger. A pure preflight is never dispatch authorization. */
export function managedEvaluationPolicy(binding: ManagedDataBinding, authority: ManagedDataAuthority, now: number): ManagedEvaluationPolicy {
  return {
    configurationHash: createHash("sha256").update(JSON.stringify(managedEvaluationRequest(binding, authority))).digest("hex"),
    model: managedEvaluation.model, authorizedMicrodollars: 0, maximumExposureMicrodollars: null,
    boundEvidence: null, accountQualified: false, processingQualified: false, deadlineAt: now + 360_000,
  }
}

/** Exact proposed sequence; dispatch remains blocked pending P01/P09 and explicit authorization. */
export const managedEvaluationSequence = [
  "Default OFF. Require separate paid approval and one-shot unknown-expense authorization; reserve atomically in the pinned isolated local ledger before credential use. Verify actual project binding. Maximum exposure remains unknown.",
  "Create one session with the exact request; save provider request/session ID. An uncertain create is not retried.",
  "Subscribe and retrieve session/turns/items. Handle only the current coach_house_synthetic_probe required_action; save result under session/turn/call before submission.",
  "Verify first root turn completion and saved function result; observe provisional usage without treating null as zero.",
  "Subscribe before submitting the continuation with its saved idempotency key. Observe its terminal outcome, then disconnect the local stream.",
  "Resubscribe and retrieve the same saved session/root/history; recover synthetic-ok without new input or session. Retain pagination cursors. This proves completed-turn recovery only, not active-stream cursor/replay.",
  "Deny an application-access attempt and prove no handler/data disclosure. Revalidate the existing session before any further submission.",
  "Admit the third fixed counting message, subscribe first, then submit cancel during its active turn. Retrieve terminal outcome; HTTP202 alone is not cancellation proof. Completion before cancellation is inconclusive, not a pass.",
  "Observe usage with bounded retrieval only; record unknown/revised snapshots and keep unresolved liability. No inference replay for accounting. After evidence capture and separate cleanup authorization, delete the disposable session and verify retrieval denial; deletion acknowledgment is not immediate backup erasure. Cleanup remains pending.",
] as const
