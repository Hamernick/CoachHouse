import { beforeEach, describe, expect, it, vi } from "vitest"
import { createFormVersion } from "@/features/organization-forms"
import { runFormIntake } from "@/features/organization-forms/server/intake-service"
import { handleFormIntake } from "@/features/organization-forms/server/intake-route"

// Native continuity at the future destination boundary. These controlled RPC
// cases prove receipt handling, not Google delivery or database atomicity.
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: mocks.rpc }) }))
vi.mock("@/lib/feature-flags", () => ({ publicSharingEnabled: true }))
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const version = createFormVersion({ id: id(1), formId: id(2), revision: 1, title: "Contact", description: "",
  definition: { questions: [{ id: id(3), type: "text", label: "Name", required: true }] } })
const command = { action: "submit" as const, audience: "public" as const,
  submission: { id: id(4), formId: version.formId, versionId: version.id, answers: [{ questionId: id(3), value: "Joan" }] } }
const receipt = { id: id(4), versionId: version.id, submittedAt: "2026-11-12T12:00:00Z" }
const request = () => new Request("https://example.org/api/public/forms/intake", { method: "POST",
  headers: { origin: "https://example.org", "content-type": "application/json" }, body: JSON.stringify(command) })
beforeEach(() => vi.resetAllMocks())

describe("form submission receipt identity before destination expansion", () => {
  it.each([
    { ...receipt, id: id(5) },
    { ...receipt, versionId: id(6) },
    { ...receipt, id: id(5), versionId: id(6) },
    { success: true },
    { ...receipt, answers: command.submission.answers },
    null,
  ])("keeps mismatched or malformed post-write receipts uncertain", async (data) => {
    mocks.rpc.mockResolvedValueOnce({ data: version }).mockResolvedValueOnce({ data })
    await expect(runFormIntake(null, command)).rejects.toMatchObject({ status: 503, uncertain: true,
      message: "Unable to confirm. Retry the same request." })
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
  })

  it("returns an exact canonical receipt without an extra dispatch", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: version }).mockResolvedValueOnce({ data: receipt })
    expect(await runFormIntake(null, command)).toEqual(receipt)
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
  })

  it("returns a safe unknown HTTP result without the foreign receipt or answers", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: version }).mockResolvedValueOnce({ data: { ...receipt, id: id(5) } })
    const response = await handleFormIntake(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: "Unable to confirm. Retry the same request.", uncertain: true })
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(mocks.rpc).toHaveBeenCalledTimes(2)
  })

  it("preserves original native identity and answer hash after a lost response", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: version }).mockResolvedValueOnce({ error: { code: "network" } })
      .mockResolvedValueOnce({ data: version }).mockResolvedValueOnce({ data: receipt })
    await expect(runFormIntake(null, command)).rejects.toMatchObject({ uncertain: true })
    const firstWrite = mocks.rpc.mock.calls[1][1]
    expect(await runFormIntake(null, command)).toEqual(receipt)
    expect(mocks.rpc.mock.calls[3][1]).toEqual(firstWrite)
    expect(firstWrite.p_command).toMatchObject({ id: command.submission.id, versionId: version.id,
      answers: command.submission.answers })
  })

  it("isolates concurrent submission receipts and original hashes", async () => {
    mocks.rpc.mockImplementation(async (_name, { p_command: input }) => input.action === "version"
      ? { data: version } : { data: { ...receipt, id: input.id } })
    const other = { ...command, submission: { ...command.submission, id: id(7), answers: [{ questionId: id(3), value: "Sam" }] } }
    const results = await Promise.all([runFormIntake(null, command), runFormIntake(null, other)])
    expect(results).toEqual([receipt, { ...receipt, id: id(7) }])
    const writes = mocks.rpc.mock.calls.map((call) => call[1].p_command).filter((input) => input.action === "submit")
    expect(writes).toHaveLength(2)
    expect(new Set(writes.map((input) => input.hash)).size).toBe(2)
    expect(writes.map((input) => input.id).sort()).toEqual([id(4), id(7)])
  })

  it("refuses a revoked form before dispatch rather than switching destinations", async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { code: "42501" } })
    await expect(runFormIntake(null, command)).rejects.toMatchObject({ status: 403, uncertain: false })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })
})
