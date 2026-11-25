import { beforeEach, describe, expect, it, vi } from "vitest"
import { readManagedPlanForm, saveManagedPlanForm } from "@/features/workspace-ai/managed-plan-form-actions"
import { placeManagedForm } from "@/features/workspace-ai/managed-form-canvas-action"

const boundary = vi.hoisted(() => ({
  actor: vi.fn(), enabled: vi.fn(), readRun: vi.fn(), form: vi.fn(),
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth/request-context", () => ({ resolveAuthenticatedAppContext: boundary.actor }))
vi.mock("@/features/organization-forms/server", () => ({ runFormSource: boundary.form }))
vi.mock("@/features/workspace-ai/server/research-output-config", () => ({ researchFormOutputsEnabled: boundary.enabled }))
vi.mock("@/features/workspace-ai/server/research-run", () => ({ readResearchRun: boundary.readRun }))

const actorId = "a0000000-0000-4000-8000-000000000001"
const address = { runId: "a0000000-0000-4000-8000-000000000002", organizationId: actorId, canvasId: null }
const config = { kind: "plan_form" as const, title: "Workshop", question: "When?", options: ["Morning", "Evening"] }
const input = { ...address, config, expectedRevision: null }
const layout = { position: { x: 18, y: 32 }, locked: false, positionMode: "manual" as const }
const placement = { ...address, config, operationId: "a0000000-0000-4000-8000-000000000003", layout }

beforeEach(() => {
  vi.resetAllMocks()
  boundary.actor.mockResolvedValue({ user: { id: actorId }, activeOrg: { orgId: actorId, role: "owner" } })
  boundary.enabled.mockReturnValue(true)
  boundary.readRun.mockResolvedValue({ status: "succeeded", result: { responseKind: "answer", summary: JSON.stringify(config) } })
})

describe("authorization and revision checks for chat form saves", () => {
  it("checks private chat access before reading, saving or placing an existing native form", async () => {
    boundary.readRun.mockRejectedValue(new Error("Access revoked"))
    for (const result of [await readManagedPlanForm(address), await saveManagedPlanForm(input), await placeManagedForm(placement)]) {
      expect(result).toHaveProperty("error")
    }
    expect(boundary.form).not.toHaveBeenCalled()
  })

  it("rejects a plain chat reply and a different active organization before calling the form writer", async () => {
    boundary.readRun.mockResolvedValueOnce({ status: "succeeded", result: { responseKind: "answer", summary: "Plain reply" } })
    expect(await saveManagedPlanForm(input)).toHaveProperty("error")
    expect(await readManagedPlanForm({ ...address, organizationId: address.runId })).toHaveProperty("error")
    expect(boundary.readRun).toHaveBeenCalledTimes(1)
    expect(boundary.form).not.toHaveBeenCalled()
  })

  it("passes the reviewed revision to the native writer and preserves native-only fields", async () => {
    const oldRevision = "a".repeat(64)
    const currentRevision = "b".repeat(64)
    const native = { title: config.title, description: "Owner instructions", definition: { questions: [] as object[] } }
    boundary.form.mockImplementation(async (_actor, command) => {
      if (command.action === "create_form_source") {
        native.definition.questions = [{ ...command.content.definition.questions[0], required: false }]
        return { revision: currentRevision }
      }
      if (command.action === "read_form_source") return { ...native, formId: command.formId, revision: currentRevision }
      if (command.action === "save_form_source") throw Object.assign(new Error("Stale revision"), { status: 409 })
      throw new Error("Unexpected command")
    })
    expect(await saveManagedPlanForm(input)).toHaveProperty("saved")
    expect(await saveManagedPlanForm({ ...input, config: { ...config, title: "Changed" }, expectedRevision: oldRevision })).toHaveProperty("error")
    expect(boundary.form).toHaveBeenLastCalledWith(actorId, expect.objectContaining({
      expectedRevision: oldRevision,
      content: { title: "Changed", description: "Owner instructions", definition: { questions: [expect.objectContaining({ required: false })] } },
    }))
  })
})
