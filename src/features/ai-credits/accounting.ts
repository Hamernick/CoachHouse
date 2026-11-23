import "server-only"
export { processAiCreditPurchase } from "./server/purchase-webhook"
export { handleAiRecovery } from "./server/recovery"

// Public server-only boundary. These are trusted server helpers, never callable
// client actions with caller-supplied actor identities.
export { correlateAiResearchResponse, correlateAiResponse, reserveAiRun, claimAiRun, settleAiRun, reconcileAiRun, cancelAiRun, readAiRun, readAiAccount } from "./server/accounting"

export { processAiAllowanceInvoice } from "./server/allowance-webhook"

export { AiAdmissionDenied } from "./server/admission-error"
export { listAiResearchRuns } from "./server/accounting"

export { evaluateManagedAdmission, evaluateManagedExceptionAdmission, MANAGED_EVALUATION_CONTAINMENT, createManagedUsageProjection, reconcileManagedUsage, managedUsageRetrievalDue } from "./server/managed-accounting"
export type { ManagedEvaluationPolicy, ManagedExposureSnapshot, ManagedAdmissionDecision, ManagedUsageObservation, ManagedUsageProjection } from "./managed-types"
export { managedAiAccounting } from "./server/accounting"
export type { ManagedAccountingCommand } from "./managed-types"
export type { ManagedEvaluationException, ManagedExceptionBinding, ManagedExceptionDecision } from "./managed-types"

export { evaluateDocumentedCreateAdmission } from "./server/managed-accounting"
export type { ManagedDocumentedCreateAuthorization, ManagedDocumentedCreateBinding, ManagedDocumentedCreateExposure } from "./managed-types"

export { evaluateDocumentedQualificationAdmission } from "./server/managed-accounting"
export { MANAGED_DOCUMENTED_QUALIFICATION_LIMITS } from "./managed-types"
export type { ManagedDocumentedQualificationAuthorization, ManagedDocumentedQualificationBinding, ManagedDocumentedQualificationExposure } from "./managed-types"

export { evaluateCancellationRequalificationAdmission } from "./server/managed-accounting"
export { MANAGED_CANCELLATION_REQUALIFICATION_LIMITS } from "./managed-types"
export type { ManagedCancellationRequalificationAuthorization, ManagedCancellationRequalificationBinding, ManagedCancellationRequalificationExposure } from "./managed-types"

export type {
  ManagedChatIdentity, ManagedChatScope, ManagedChatUsage, ManagedChatAdmissionDenial,
  ManagedChatAccountingUnknown, ManagedChatExisting, ManagedChatReserveInput, ManagedChatAdmission,
  ManagedChatClaimInput, ManagedChatClaim, ManagedChatCorrelationInput, ManagedChatRecorded,
  ManagedChatMemberBilling, ManagedChatResultInput, ManagedChatResult, ManagedChatFinancialState,
  ManagedChatCancel, ManagedChatAccountingPorts,
} from "./types"
export { reserveManagedChatTurn, claimManagedChatTurn, correlateManagedChatTurn, recordManagedChatResult, readManagedChatFinancialState, cancelManagedChatTurn } from "./server/accounting"

export { MANAGED_CHAT_RUNTIME } from "./types"

export { MANAGED_CHAT_STAGING_LIMITS, CHATKIT_TRIAL_POLICY_ID, CHATKIT_RECOVERY_POLICY_ID, stagingSubmissionLimit } from "./types"
export type { ManagedChatStagingBinding, ManagedChatExternalLiabilityReference, ManagedChatStagingPolicy,
  ManagedChatStagingReadinessInput, ManagedChatStagingDenial, ManagedChatStagingReadiness } from "./types"

export { readManagedChatStagingPolicy } from "./server/accounting"
export { managedChatNativeContextSchema } from "./server/accounting"

export { managedCommercialQuote } from "./server/managed-commercial"
