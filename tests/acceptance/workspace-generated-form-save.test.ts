import { beforeEach, describe, expect, it, vi } from "vitest"
import { readManagedPlanForm, saveManagedPlanForm } from "@/features/workspace-ai/managed-plan-form-actions"
import { placeManagedForm } from "@/features/workspace-ai/managed-form-canvas-action"

import { inspectManagedFormRevision, applyManagedFormRevision } from "@/features/workspace-ai/managed-form-revision-actions"
import { isManagedFormQuestionEdit } from "@/features/workspace-ai/lib/managed-plan-form-preview"
import { stableId } from "@/features/workspace-ai/server/managed-plan-form-source"

const boundary = vi.hoisted(() => ({
  record: vi.fn(), actor: vi.fn(), enabled: vi.fn(), readRun: vi.fn(), form: vi.fn(),
}))
vi.mock("server-only", () => ({}))
vi.mock("@/lib/auth/request-context", () => ({ resolveAuthenticatedAppContext: boundary.actor }))
vi.mock("@/features/organization-forms/server", () => ({ runFormSource: boundary.form }))
vi.mock("@/features/workspace-ai/server/research-output-config", () => ({ researchFormOutputsEnabled: boundary.enabled }))
vi.mock("@/features/ai-credits", () => ({ readAiRun: boundary.record }))
vi.mock("@/features/workspace-ai/server/research-run", () => ({ readResearchRun: boundary.readRun, researchRunSchema: { parse: (row: unknown) => row } }))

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

describe("a question revision from the same managed conversation", () => {
  const parentId = "a0000000-0000-4000-8000-000000000011"
  const proposed = "Which sample shift can you attend?"
  const revision = "a".repeat(64)
  const sourceId = stableId(["plan-form", actorId, actorId, parentId])
  const questionId = stableId(["question", actorId, actorId, parentId])

  it("uses the stored parent, preserves native fields, rejects stale edits and replays without writing", async () => {
    const original = { label: "Which shift?", id: questionId, type: "single_choice", options: ["Night", "Day"], required: false }
    let source = { formId: sourceId, title: "Owner title", description: "Retained", revision, definition: { questions: [original] } }
    const writes: unknown[] = []
    boundary.record.mockResolvedValue({ id: address.runId, target: { conversation: { parentId } }, prompt: "Revise only the question on that form." })
    boundary.readRun.mockImplementation(async (id) => ({ status: "succeeded", result: { responseKind: "answer",
      summary: JSON.stringify(id === parentId ? config : { ...config, question: proposed }) } }))
    boundary.form.mockImplementation(async (_actor, command) => {
      expect(command.formId).toBe(sourceId)
      if (command.action === "read_form_source") return source
      expect(command.action).toBe("save_form_source")
      expect(command.expectedRevision).toBe(revision)
      writes.push(command)
      source = { ...source, ...command.content, revision: "b".repeat(64) }
      return source
    })
    expect(await inspectManagedFormRevision(address)).toEqual({ title: "Owner title", current: original.label, question: proposed, revision })
    expect(await applyManagedFormRevision({ ...address, expectedRevision: "c".repeat(64) })).toHaveProperty("error")
    expect(writes).toHaveLength(0)
    for (let attempt = 0; attempt < 2; attempt++)
      expect(await applyManagedFormRevision({ ...address, expectedRevision: revision })).toEqual({ applied: true })
    expect(writes).toHaveLength(1)
    expect(source).toMatchObject({ title: "Owner title", description: "Retained", definition: { questions: [{ ...original, label: proposed }] } })
    expect(await inspectManagedFormRevision(address)).toMatchObject({ current: proposed, revision: "b".repeat(64) })
  })

  it("requires the saved parent and current authority for it", async () => {
    boundary.record.mockResolvedValue({ id: address.runId, target: { conversation: {} }, prompt: "Change the question" })
    expect(await applyManagedFormRevision({ ...address, expectedRevision: revision })).toHaveProperty("error")
    boundary.record.mockResolvedValue({ id: address.runId, target: { conversation: { parentId } }, prompt: "Change the question" })
    boundary.readRun.mockImplementation(async id => {
      if (id === parentId) throw new Error("Revoked")
      return { status: "succeeded", result: { responseKind: "answer", summary: JSON.stringify(config) } }
    })
    expect(await inspectManagedFormRevision(address)).toHaveProperty("error")
    expect(boundary.form).not.toHaveBeenCalled()
    expect(isManagedFormQuestionEdit("Do not change the question")).toBe(false)
    expect(isManagedFormQuestionEdit("Create a new form and change its question")).toBe(false)
  })
})
