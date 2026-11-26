import "server-only"

import { createHash } from "node:crypto"
import type OpenAI from "openai"
import type { ResponseCreateParamsNonStreaming } from "openai/resources/responses/responses"
import { z } from "zod"
import { priceAiUsage } from "@/features/ai-credits"
import type { AiRateCard } from "@/features/ai-credits"
import { modelBudgetRevisionEnvelope } from "../lib/managed-budget-table-revision"
import { parseManagedBudgetTable } from "../lib/managed-budget-table"
import { parseManagedDocumentDraft } from "../lib/managed-document-draft"
import { parseManagedFundingReply } from "../lib/managed-funding-reply"
import { parseManagedPlanFormPreview } from "../lib/managed-plan-form-preview"

const apiBase = "https://api.openai.com/v1"
const profileId = "responses-plain-gpt5mini-v1"
const model = "gpt-5-mini-2025-08-07"
const serviceTier = "default"
const maxInputTokens = 272_000
const maxOutputTokens = 2_048
const maxPromptCharacters = 2_000
const maxReplyCharacters = 1_500
const tariff = Object.freeze({
  version: profileId,
  model,
  inputMicrodollarsPerMillion: 250_000,
  cachedMicrodollarsPerMillion: 25_000,
  outputMicrodollarsPerMillion: 2_000_000,
  microdollarsPerCredit: 5_000,
} satisfies AiRateCard)

// Price the whole published input-token ceiling, including provider framing.
// The pinned model has no extra cache-write charge. Uncached input is the
// highest-priced input category for the pinned Standard global endpoint.
const exposure = priceAiUsage({ input: maxInputTokens, cachedInput: 0, output: maxOutputTokens }, tariff)

export const boundedResponsesProfile = Object.freeze({
  id: profileId,
  model,
  serviceTier,
  maxInputTokens,
  maxOutputTokens,
  maximumProviderExposureMicrodollars: exposure.microdollars,
  maxCredits: exposure.credits,
  tariff,
})

type PlainMessage = { role: "user" | "assistant"; text: string }

const plainHistory = z.array(z.discriminatedUnion("role", [
  z.strictObject({ role: z.literal("user"), text: z.string().min(1).max(maxPromptCharacters) }),
  z.strictObject({ role: z.literal("assistant"), text: z.string().min(1).max(maxReplyCharacters) }),
])).max(8)
const correlationSchema = z.strictObject({
  coach_house_run_id: z.uuid(),
  coach_house_request_hash: z.string().regex(/^[a-f0-9]{64}$/),
  coach_house_nonce: z.uuid(),
})
const responseIdSchema = z.string().regex(/^resp_[a-zA-Z0-9_-]{1,160}$/)
const reviewedRequestOptions = Object.freeze({ maxRetries: 0, timeout: 15_000 })

export function prepareBoundedResponsesRequest(
  runId: string,
  prompt: string,
  correlationNonce: string,
  history: readonly PlainMessage[] = [],
) {
  const input = plainHistory.parse(history).map(({ role, text }) => ({ role, content: text }))
  input.push({ role: "user", content: z.string().trim().min(1).max(maxPromptCharacters).parse(prompt) })
  const request = {
    model,
    service_tier: serviceTier,
    instructions: "Answer in plain text in at most 1500 characters. Do not call tools.",
    input,
    max_output_tokens: maxOutputTokens,
    reasoning: { effort: "minimal" },
    tools: [],
    tool_choice: "none",
    parallel_tool_calls: false,
    truncation: "disabled",
    background: true,
    store: true,
    stream: false,
  } satisfies ResponseCreateParamsNonStreaming
  const requestHash = createHash("sha256").update(JSON.stringify({ runId, ...request })).digest("hex")
  const metadata = correlationSchema.parse({
    coach_house_run_id: runId,
    coach_house_request_hash: requestHash,
    coach_house_nonce: correlationNonce,
  })
  return { runId, requestHash, correlationNonce, params: { ...request, metadata } }
}

const responseReceiptSchema = z.object({
  object: z.literal("response"),
  id: responseIdSchema,
  model: z.literal(model),
  service_tier: z.literal(serviceTier),
  max_output_tokens: z.literal(maxOutputTokens),
  tools: z.tuple([]),
  tool_choice: z.literal("none"),
  parallel_tool_calls: z.literal(false),
  truncation: z.literal("disabled"),
  background: z.literal(true),
  store: z.literal(true).optional(),
  conversation: z.null().optional(),
  previous_response_id: z.null().optional(),
  metadata: correlationSchema,
  status: z.enum(["queued", "in_progress", "completed", "failed", "cancelled", "incomplete"]),
  output: z.array(z.object({ type: z.enum(["reasoning", "message"]) })),
})

// Forward complete observations even when the reported usage breaches the
// request profile. SQL records the overrun and closes further admission.
const reportedTokens = z.number().int().min(0).max(999_999_999)
const tokenUsage = z.object({
  input_tokens: reportedTokens,
  output_tokens: reportedTokens,
  input_tokens_details: z.object({
    cached_tokens: reportedTokens,
  }),
  total_tokens: z.number().int().nonnegative(),
}).refine(usage => usage.input_tokens_details.cached_tokens <= usage.input_tokens
  && usage.total_tokens === usage.input_tokens + usage.output_tokens)

function assertProviderProject(client: OpenAI, providerProjectId: string) {
  if (!/^proj_[A-Za-z0-9_-]{1,128}$/.test(providerProjectId)
    || client.project !== providerProjectId || client.baseURL !== apiBase) {
    throw new Error("Bounded Responses provider configuration mismatch")
  }
}

export async function createBoundedResponses(
  client: OpenAI,
  providerProjectId: string,
  prepared: ReturnType<typeof prepareBoundedResponsesRequest>,
) {
  assertProviderProject(client, providerProjectId)
  const response = await client.responses.create(prepared.params, {
    ...reviewedRequestOptions,
    headers: { "X-Client-Request-Id": prepared.runId },
  })
  const receipt = responseReceiptSchema.parse(response)
  if (receipt.metadata.coach_house_run_id !== prepared.runId
    || receipt.metadata.coach_house_request_hash !== prepared.requestHash
    || receipt.metadata.coach_house_nonce !== prepared.correlationNonce) {
    throw new Error("Bounded Responses create receipt mismatch")
  }
  return receipt.id
}

function recoverBoundedResponses(response: OpenAI.Responses.Response, responseId: string) {
  const receipt = responseReceiptSchema.parse(response)
  if (receipt.id !== responseId) throw new Error("Bounded Responses receipt ID mismatch")

  const identity = {
    runId: receipt.metadata.coach_house_run_id,
    requestHash: receipt.metadata.coach_house_request_hash,
    correlationNonce: receipt.metadata.coach_house_nonce,
    responseId,
  }
  const providerStatus = receipt.status
  if (providerStatus === "queued" || providerStatus === "in_progress") {
    return { ...identity, state: "pending" as const, providerStatus, replyText: null, usage: null }
  }
  const usage = tokenUsage.safeParse(response.usage)
  const reply = providerStatus === "completed" ? response.output_text.trim().slice(0, maxReplyCharacters).trim() : ""
  return {
    ...identity,
    state: "terminal" as const,
    providerStatus,
    replyText: reply && !modelBudgetRevisionEnvelope(reply) && !parseManagedBudgetTable(reply) && !parseManagedDocumentDraft(reply) && !parseManagedFundingReply(reply)
      && !parseManagedPlanFormPreview(reply) ? reply : null,
    usage: usage.success ? {
      inputTokens: usage.data.input_tokens,
      cachedInputTokens: usage.data.input_tokens_details.cached_tokens,
      outputTokens: usage.data.output_tokens,
    } : null,
  }
}

export async function retrieveBoundedResponses(client: OpenAI, providerProjectId: string, responseId: string) {
  assertProviderProject(client, providerProjectId)
  const id = responseIdSchema.parse(responseId)
  const response = await client.responses.retrieve(id, { stream: false }, reviewedRequestOptions)
  return recoverBoundedResponses(response, id)
}

export async function cancelBoundedResponses(client: OpenAI, providerProjectId: string, responseId: string) {
  assertProviderProject(client, providerProjectId)
  const id = responseIdSchema.parse(responseId)
  const response = await client.responses.cancel(id, reviewedRequestOptions)
  return recoverBoundedResponses(response, id)
}
