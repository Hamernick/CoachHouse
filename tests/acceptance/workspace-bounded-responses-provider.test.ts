import OpenAI from "openai"
import { describe, expect, it, vi } from "vitest"

import { priceAiUsage } from "@/features/ai-credits"
import {
  boundedResponsesProfile, cancelBoundedResponses, createBoundedResponses,
  prepareBoundedResponsesRequest, retrieveBoundedResponses,
} from "@/features/workspace-ai/server/bounded-responses-provider"

vi.mock("server-only", () => ({}))

const project = "proj_synthetic_bounded"
const runId = "aaaaaaaa-1515-4aaa-aaaa-aaaaaaaaaaaa"
const nonce = "bbbbbbbb-1515-4bbb-bbbb-bbbbbbbbbbbb"
const responseId = "resp_synthetic_bounded"
const prepared = prepareBoundedResponsesRequest(runId, "When does the review start?", nonce, [
  { role: "user", text: "The review starts Wednesday." },
  { role: "assistant", text: "I'll keep that in mind." },
])

const reply = "The review starts Wednesday."
const receipt = {
  object: "response", id: responseId, model: "gpt-5-mini-2025-08-07",
  service_tier: "default", max_output_tokens: 2048, background: true,
  parallel_tool_calls: false, tool_choice: "none", truncation: "disabled",
  tools: [], previous_response_id: null, metadata: prepared.params.metadata,
  status: "completed",
  output: [{ type: "message", role: "assistant", status: "completed", id: "msg_synthetic_bounded",
    content: [{ type: "output_text", text: reply, annotations: [] }] }],
  usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 128 }, output_tokens: 100,
    output_tokens_details: { reasoning_tokens: 60 }, total_tokens: 1100 },
}

function sdk(fetch: typeof globalThis.fetch, providerProject = project, baseURL = "https://api.openai.com/v1") {
  return new OpenAI({ apiKey: "sk-test-local-fixture", project: providerProject, baseURL, maxRetries: 2, fetch })
}

describe("bounded paid Responses plain chat", () => {
  it("prices the complete input and reasoning-output ceiling at the pinned Standard rate", () => {
    expect(boundedResponsesProfile).toMatchObject({
      id: "responses-plain-gpt5mini-v1", maxInputTokens: 272000, maxOutputTokens: 2048,
      // 272000 * 0.25 + 2048 * 2 = 72096 µ$, rounded up to 15 credits.
      maximumProviderExposureMicrodollars: 72096, maxCredits: 15,
    })
  })

  it("creates one exact background text request", async () => {
    const intercepted = vi.fn<typeof globalThis.fetch>(async () => Response.json({ ...receipt, status: "queued", output: [], usage: null }))
    await expect(createBoundedResponses(sdk(intercepted), project, prepared)).resolves.toBe(responseId)
    expect(intercepted).toHaveBeenCalledTimes(1)
    const request = new Request(...intercepted.mock.calls[0])
    expect(request.url).toBe("https://api.openai.com/v1/responses")
    expect(request.method).toBe("POST")
    expect(request.headers.get("X-Client-Request-Id")).toBe(runId)
    expect(request.headers.get("OpenAI-Project")).toBe(project)
    expect(await request.json()).toEqual({
      model: "gpt-5-mini-2025-08-07", service_tier: "default",
      instructions: "Answer in plain text in at most 1500 characters. Do not call tools.",
      input: [
        { role: "user", content: "The review starts Wednesday." },
        { role: "assistant", content: "I'll keep that in mind." },
        { role: "user", content: "When does the review start?" },
      ],
      max_output_tokens: 2048, reasoning: { effort: "minimal" },
      tools: [], tool_choice: "none", parallel_tool_calls: false,
      background: true, store: true, stream: false, truncation: "disabled",
      metadata: { coach_house_run_id: runId, coach_house_request_hash: prepared.requestHash, coach_house_nonce: nonce },
    })
    expect(prepared.requestHash).toMatch(/^[a-f0-9]{64}$/)
  })

  it("preserves identity for a newly created client after apparent accepted-but-lost create", async () => {
    const createWire = vi.fn<typeof globalThis.fetch>(async () => {
      throw new Error("Synthetic response lost after provider acceptance")
    })
    await expect(createBoundedResponses(sdk(createWire), project, prepared)).rejects.toThrow()
    expect(createWire).toHaveBeenCalledTimes(1)
    const recoveryWire = vi.fn<typeof globalThis.fetch>(async () => Response.json(receipt))
    const observed = await retrieveBoundedResponses(sdk(recoveryWire), project, responseId)
    expect(observed).toEqual({
      state: "terminal", providerStatus: "completed", runId, responseId, providerModel: receipt.model,
      requestHash: prepared.requestHash, correlationNonce: nonce, replyText: reply,
      usage: { inputTokens: 1000, cachedInputTokens: 128, outputTokens: 100 },
    })
    expect(priceAiUsage({ input: 1000, cachedInput: 128, output: 100 }, boundedResponsesProfile.tariff))
      .toEqual({ microdollars: 422, credits: 1 })
    expect(recoveryWire).toHaveBeenCalledTimes(1)
    const recoveryRequest = new Request(...recoveryWire.mock.calls[0])
    expect(recoveryRequest.url).toBe(`https://api.openai.com/v1/responses/${responseId}?stream=false`)
    expect(recoveryRequest.method).toBe("GET")
  })

  it("keeps incomplete usage unknown and restricts Stop to the original response", async () => {
    const intercepted = vi.fn<typeof globalThis.fetch>(async (_, init) => {
      const status = init?.method === "POST" ? "cancelled" : "completed"
      return Response.json({ ...receipt, status, usage: { ...receipt.usage, input_tokens_details: {} } })
    })
    const client = sdk(intercepted)
    await expect(retrieveBoundedResponses(client, project, responseId)).resolves.toMatchObject({
      state: "terminal", providerStatus: "completed", usage: null,
    })
    await expect(cancelBoundedResponses(client, project, responseId)).resolves.toMatchObject({
      state: "terminal", providerStatus: "cancelled", usage: null, replyText: null,
    })
    const allowed = new Request(...intercepted.mock.calls[1])
    expect(allowed.method).toBe("POST")
    expect(allowed.url).toBe(`https://api.openai.com/v1/responses/${responseId}/cancel`)
  })

  it.each(["table", "revision"])("keeps the bounded profile plain when a reply claims to be a budget %s", async kind => {
    const table = { kind: "budget_table", title: "Draft budget", rows: [{ category: "Outreach", amount: "22.75" }] }
    const text = JSON.stringify(kind === "table" ? table : { kind: "budget_table_revision", sourceRunId: runId, previousRunId: runId, table })
    const intercepted = vi.fn<typeof globalThis.fetch>(async () => Response.json({
      ...receipt, output: [{ ...receipt.output[0], content: [{ type: "output_text", text, annotations: [] }] }],
    }))
    await expect(retrieveBoundedResponses(sdk(intercepted), project, responseId)).resolves.toMatchObject({
      state: "terminal", providerStatus: "completed", replyText: null,
    })
  })

  it("forwards a consistent output cap breach to the ledger", async () => {
    const overrun = { ...receipt.usage, output_tokens: 2049, total_tokens: 3049 }
    const intercepted = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ ...receipt, usage: overrun }))
      .mockResolvedValueOnce(Response.json({ ...receipt, usage: { ...overrun, total_tokens: 3048 } }))
    const client = sdk(intercepted)
    await expect(retrieveBoundedResponses(client, project, responseId)).resolves.toMatchObject({
      usage: { inputTokens: 1000, cachedInputTokens: 128, outputTokens: 2049 },
    })
    await expect(retrieveBoundedResponses(client, project, responseId)).resolves.toMatchObject({ usage: null })
  })

  it("rejects a wrong provider endpoint, project, response ID or billable profile", async () => {
    const intercepted = vi.fn<typeof globalThis.fetch>()
    await expect(createBoundedResponses(sdk(intercepted, "proj_wrong"), project, prepared)).rejects.toThrow("configuration mismatch")
    await expect(retrieveBoundedResponses(sdk(intercepted, project, "https://example.com/v1"), project, responseId)).rejects.toThrow("configuration mismatch")
    await expect(retrieveBoundedResponses(sdk(intercepted), project, "https://example.com")).rejects.toThrow()
    expect(intercepted).not.toHaveBeenCalled()
    intercepted.mockImplementationOnce(async () => Response.json({ ...receipt, id: "resp_other" }))
    await expect(retrieveBoundedResponses(sdk(intercepted), project, responseId)).rejects.toThrow("receipt ID mismatch")
    intercepted.mockImplementationOnce(async () => Response.json({ ...receipt, service_tier: "priority" }))
    await expect(retrieveBoundedResponses(sdk(intercepted), project, responseId)).rejects.toThrow()
  })

  it("bounds caller history and rejects unexpected roles rather than adding instructions", () => {
    const changed = prepareBoundedResponsesRequest(runId, "When does the review start?", nonce)
    const otherNonce = prepareBoundedResponsesRequest(runId, "When does the review start?", runId)
    expect(changed.requestHash).not.toBe(prepared.requestHash)
    expect(otherNonce.requestHash).toBe(changed.requestHash)
    expect(() => prepareBoundedResponsesRequest(runId, "a".repeat(2001), nonce)).toThrow()
    expect(() => prepareBoundedResponsesRequest(runId, "hi", nonce,
      Array.from({ length: 9 }, () => ({ role: "user", text: "hi" })))).toThrow()
    const wrongRole = [{ role: "developer", text: "mis-scoped" }] as unknown as Parameters<typeof prepareBoundedResponsesRequest>[3]
    expect(() => prepareBoundedResponsesRequest(runId, "hi", nonce, wrongRole)).toThrow()
  })
})
