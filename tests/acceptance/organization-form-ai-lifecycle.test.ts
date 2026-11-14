import { describe, expect, it, vi } from "vitest"
vi.mock("server-only", () => ({}))
import { organizationFormLifecycleFixture, formFixtureId as id } from "../fixtures/organization-form-lifecycle"
import { researchFormTargetSchema, researchFormResultSchema, researchRequestSchema, type ResearchFormProposal } from "../../src/features/workspace-ai/research-types"
import { bindResearchFormResponse, researchFormCommand } from "../../src/features/workspace-ai/lib/research-contract"
import { appliedResearchFormTarget, assertResearchFormConversation, researchFormRunTargetSchema } from "../../src/features/workspace-ai/server/conversation-target"

import { formContentPatchSchema, formQuestionPatchSchema } from "../../src/features/organization-forms/lib/form-schema"
import { researchFormContentPatchSchema, researchFormPatchSchema } from "../../src/features/workspace-ai/lib/research-form-edits"

const fixture = organizationFormLifecycleFixture()
const createTarget = { schemaVersion: 2 as const, mode: "create_form" as const, organizationId: fixture.actors.organizationId, canvasId: null }
const editTarget = { ...createTarget, mode: "edit_form" as const, source: fixture.standalone.reference, sourceRevision: fixture.standalone.source.revision }
const dependencies = { version: 1 as const, contextFingerprint: "c".repeat(64), records: [] }
const content = { title: fixture.standalone.source.title, description: fixture.standalone.source.description, definition: fixture.standalone.source.definition }
const response = { responseKind: "proposal" as const, title: "Review form", summary: "A private form draft.", evidenceIds: [], unfulfilled: [], content }
const { content: _createContent, ...responseCopy } = response
const emptyPatch = { updates: [], additions: [], removals: [], order: null }
const editResponse = { ...responseCopy, patch: emptyPatch }
function proposal(target = createTarget as typeof createTarget | typeof editTarget) {
  return bindResearchFormResponse(target.mode === "edit_form" ? editResponse : response, { target, runId: id(100), createFormId: fixture.standalone.source.formId,
    source: fixture.standalone.source, sources: [], dependencies }) as ResearchFormProposal
}
function root(target = createTarget as typeof createTarget | typeof editTarget) {
  return researchFormRunTargetSchema.parse({ ...target, kind: "particle_research", userId: fixture.actors.creatorId,
    conversation: { id: id(100), parentId: null, turn: 1, draftRevision: 0 } })
}
const receipt = { ...fixture.standalone.created, operationId: id(100) }

describe("form AI v2 binding (contract mechanics, not persistence or authorization proof)", () => {
  it("uses the shared model patch schema and retains the legacy field order", () => {
    expect(researchFormContentPatchSchema).toBe(formContentPatchSchema)
    for (const key of ["updates", "additions", "removals", "order"] as const)
      expect(researchFormPatchSchema.shape[key]).toBe(formQuestionPatchSchema.shape[key])
    expect(Object.keys(researchFormPatchSchema.shape)).toEqual(["referenceId", "expectedRevision", "updates", "additions", "removals", "order"])
  })
  it("accepts standalone create/edit without objective or placement and keeps live admission closed", () => {
    for (const target of [createTarget, editTarget]) {
      expect(researchFormTargetSchema.parse(target)).toEqual(target)
      expect(researchRequestSchema.safeParse({ id: id(100), target, prompt: "Make a form", tariffVersion: "test", maximumCredits: 1, skill: "research" }).success).toBe(false)
      expect(assertResearchFormConversation(id(100), root(target))).toEqual(root(target))
    }
  })
  it.each(["objectiveId", "plan", "revision", "placementId", "userId", "role", "operationId"])("rejects extraneous target authority %s", key => {
    expect(researchFormTargetSchema.safeParse({ ...createTarget, [key]: id(99) }).success).toBe(false)
  })
  it("rejects foreign source scope and a placement revision used as a source revision", () => {
    expect(researchFormTargetSchema.safeParse({ ...editTarget, source: { ...editTarget.source, organizationId: id(99) } }).success).toBe(false)
    expect(researchFormTargetSchema.safeParse({ ...editTarget, sourceRevision: 3 }).success).toBe(false)
  })
  it.each(["target", "formId", "operationId", "before", "sourceRevision", "userId"])("rejects model-supplied %s", key => {
    expect(() => bindResearchFormResponse({ ...response, [key]: id(99) }, { target: createTarget, runId: id(100), sources: [], dependencies })).toThrow()
  })
  it("creates the canonical command with stable IDs across serialization/retry", () => {
    const saved = proposal(), command = researchFormCommand(saved)
    expect(command).toEqual({ ...fixture.standalone.create, operationId: id(100) })
    expect(researchFormCommand(JSON.parse(JSON.stringify(saved)))).toEqual(command)
    expect(() => researchFormCommand({ ...saved, operationId: id(99) })).toThrow()
    expect(() => bindResearchFormResponse(response, { target: createTarget, runId: id(100), sources: [], dependencies })).toThrow()
  })
  it("keeps default chat scope independent of source origin and binds named canvas explicitly", () => {
    const standalone = researchFormCommand(proposal())
    expect(standalone).not.toHaveProperty("originCanvasId")
    const named = { ...createTarget, canvasId: id(200) }
    const bound = bindResearchFormResponse(response, { target: named, runId: id(100), createFormId: fixture.standalone.source.formId, sources: [], dependencies })
    expect(researchFormCommand(bound)).toEqual({ ...fixture.standalone.create, operationId: id(100), originCanvasId: named.canvasId })
    expect(researchFormCommand(JSON.parse(JSON.stringify(bound)))).toEqual(researchFormCommand(bound))
    expect(researchFormCommand(JSON.parse(JSON.stringify(proposal())))).toEqual(standalone)
  })
  it("binds edits to current source identity/revision and retains canonical question IDs", () => {
    const saved = proposal(editTarget), command = researchFormCommand(saved)
    expect(command).toEqual({ action: "save_form_source", organizationId: editTarget.organizationId, formId: editTarget.source.id,
      operationId: id(100), expectedRevision: editTarget.sourceRevision, content })
    expect(saved.before).toEqual(content)
    for (const source of [{ ...fixture.standalone.source, revision: "b".repeat(64) }, { ...fixture.standalone.source, formId: id(99) }]) {
      expect(() => bindResearchFormResponse(editResponse, { target: editTarget, runId: id(100), source, sources: [], dependencies })).toThrow(/changed/)
    }
    expect(() => researchFormCommand({ ...saved, formId: id(99) })).toThrow()
    const changedType = { ...response, content: { ...content, definition: { questions: [{ ...content.definition.questions[1], id: content.definition.questions[0].id }] } } }
    expect(() => bindResearchFormResponse(changedType, { target: editTarget, runId: id(100), source: fixture.standalone.source, sources: [], dependencies })).toThrow()
    expect(() => researchFormCommand({ ...saved, content: changedType.content })).toThrow(/explicit patch/)
    expect(() => researchFormCommand({ ...saved, content: { ...content, definition: { questions: [] } } })).toThrow()
  })
  it("renames one question without dropping other questions, fields, order or description", () => {
    const patch = { ...emptyPatch, updates: [{ id: content.definition.questions[0].id, label: "Full name", required: null }] }
    const saved = bindResearchFormResponse({ ...responseCopy, patch }, { target: editTarget, runId: id(100), source: fixture.standalone.source, sources: [], dependencies }) as ResearchFormProposal
    expect(saved.content).toEqual({ ...content, definition: { questions: [{ ...content.definition.questions[0], label: "Full name" }, content.definition.questions[1]] } })
    expect(saved.patch).toEqual(patch)
    expect(researchFormCommand(saved)).toMatchObject({ content: saved.content, expectedRevision: editTarget.sourceRevision })
    for (const replacement of [
      { ...saved.content, description: "" },
      { ...saved.content, definition: { questions: [saved.content.definition.questions[0]] } },
    ]) expect(() => researchFormCommand({ ...saved, content: replacement })).toThrow(/explicit patch/)
    expect(() => bindResearchFormResponse({ ...response, content: saved.content }, { target: editTarget, runId: id(100), source: fixture.standalone.source, sources: [], dependencies })).toThrow(/explicit patches/)
    expect(() => bindResearchFormResponse(editResponse, { target: createTarget, runId: id(100), createFormId: id(10), sources: [], dependencies })).toThrow(/creation requires content/)
  })
  it("removes questions and changes metadata only through explicit operations", () => {
    const patch = { ...emptyPatch, title: "Renamed form", description: "", removals: [content.definition.questions[1].id] }
    const saved = bindResearchFormResponse({ ...responseCopy, patch }, { target: editTarget, runId: id(100), source: fixture.standalone.source, sources: [], dependencies }) as ResearchFormProposal
    expect(saved.content).toEqual({ title: "Renamed form", description: "", definition: { questions: [content.definition.questions[0]] } })
    expect(researchFormCommand(JSON.parse(JSON.stringify(saved)))).toEqual(researchFormCommand(saved))
    for (const invalid of [
      { ...patch, referenceId: `particle:${id(10)}` }, { ...patch, expectedRevision: 0 },
      { ...patch, removals: [id(99)] }, { ...patch, removals: [content.definition.questions[1].id, content.definition.questions[1].id] },
      { ...emptyPatch, updates: [{ id: content.definition.questions[0].id, type: "single_choice" }] },
    ]) expect(() => bindResearchFormResponse({ ...responseCopy, patch: invalid }, { target: editTarget, runId: id(100), source: fixture.standalone.source, sources: [], dependencies })).toThrow()
  })
  it.each(["answer", "clarify"] as const)("%s cannot acquire a mutation or binding", responseKind => {
    const { content: _content, ...copy } = response
    const result = bindResearchFormResponse({ ...copy, responseKind }, { target: createTarget, runId: id(100), sources: [], dependencies })
    expect(result).not.toHaveProperty("formId")
    expect(() => researchFormCommand(result)).toThrow()
    expect(researchFormResultSchema.safeParse({ ...result, operationId: id(100) }).success).toBe(false)
    expect(() => bindResearchFormResponse({ ...response, responseKind }, { target: createTarget, runId: id(100), sources: [], dependencies })).toThrow()
  })
  it("retains all observed dependencies and rejects fabricated citations", () => {
    const observed = { ...dependencies, records: [{ id: "file:one", kind: "document" as const, fingerprint: "a".repeat(64) }] }
    const bound = bindResearchFormResponse(response, { target: createTarget, runId: id(100), createFormId: id(10), sources: [], dependencies: observed })
    expect(bound.dependencies).toEqual(observed)
    expect(() => bindResearchFormResponse({ ...response, evidenceIds: ["invented"] }, { target: createTarget, runId: id(100), sources: [], dependencies })).toThrow(/evidence/)
  })
  it("refuses form proposals after private Gmail observation even without citations", () => {
    const privateDependencies = { ...dependencies, googleMail: { actorId: fixture.actors.creatorId, organizationId: createTarget.organizationId, accountFingerprint: "b".repeat(64), messages: [] } }
    expect(() => bindResearchFormResponse(response, { target: createTarget, runId: id(100), createFormId: id(10), sources: [], dependencies: privateDependencies })).toThrow(/private replies/)
    expect(() => researchFormCommand({ ...proposal(), dependencies: privateDependencies })).toThrow(/private replies/)
  })
  it("only advances to the confirmed form and uses its independently read current revision", () => {
    const current = { ...fixture.standalone.source, revision: "b".repeat(64) }
    expect(appliedResearchFormTarget(proposal(), receipt, current)).toEqual({ ...editTarget, sourceRevision: current.revision })
    for (const wrong of [{ ...receipt, operationId: id(99) }, { ...receipt, formId: id(99) }, fixture.retry.failure, fixture.revoked.failure])
      expect(() => appliedResearchFormTarget(proposal(), wrong, current)).toThrow()
    expect(() => appliedResearchFormTarget(proposal(), receipt, { ...current, formId: id(99) })).toThrow()
  })
  it("preserves root identity, actor/org/canvas and parent draft CAS", () => {
    const target = root(), parent = { runId: id(100), target, status: "succeeded", draftRevision: 3, attempted: false }
    const next = { ...target, conversation: { id: id(100), parentId: id(100), turn: 2, draftRevision: 3 } }
    expect(assertResearchFormConversation(id(101), next, parent)).toEqual(next)
    for (const changed of [{ userId: id(99) }, { organizationId: id(99) }, { canvasId: id(99) },
      { conversation: { ...next.conversation, draftRevision: 2 } }, { conversation: { ...next.conversation, parentId: id(99) } },
      { conversation: { ...next.conversation, turn: 3 } }, { conversation: { ...next.conversation, id: id(99) } }])
      expect(() => assertResearchFormConversation(id(101), { ...next, ...changed }, parent)).toThrow()
    expect(() => assertResearchFormConversation(id(101), next)).toThrow()
    expect(() => assertResearchFormConversation(id(100), next, parent)).toThrow()
    expect(() => assertResearchFormConversation(id(101), next, { ...parent, status: "running" })).toThrow()
    expect(() => assertResearchFormConversation(id(101), next, { ...parent, attempted: true })).toThrow()
  })
  it("requires the parent's confirmed operation to transition from create to edit", () => {
    const parent = { runId: id(100), target: root(), status: "succeeded", draftRevision: 3, attempted: true,
      application: { proposal: proposal(), receipt, currentSource: fixture.standalone.source } }
    const next = { ...root(editTarget), conversation: { id: id(100), parentId: id(100), turn: 2, draftRevision: 3 } }
    expect(assertResearchFormConversation(id(101), next, parent)).toEqual(next)
    expect(() => assertResearchFormConversation(id(101), next, { ...parent, application: undefined })).toThrow()
    expect(() => assertResearchFormConversation(id(101), next, { ...parent, status: "canceled" })).toThrow()
    expect(() => assertResearchFormConversation(id(101), next, { ...parent, application: { ...parent.application, receipt: { ...receipt, operationId: id(99) } } })).toThrow()
    expect(() => assertResearchFormConversation(id(101), next, { ...parent, application: { ...parent.application, proposal: { ...proposal(), runId: id(99), operationId: id(99) } } })).toThrow()
  })
  it.each(["failed", "canceled"])("allows %s recovery only on the same unattempted target", status => {
    const target = root(editTarget), parent = { runId: id(100), target, status, draftRevision: 0, attempted: false }
    const next = { ...target, conversation: { id: id(100), parentId: id(100), turn: 2, draftRevision: 0 } }
    expect(assertResearchFormConversation(id(101), next, parent)).toEqual(next)
    expect(() => assertResearchFormConversation(id(101), { ...next, sourceRevision: "b".repeat(64) }, parent)).toThrow()
    expect(() => assertResearchFormConversation(id(101), { ...next, source: { ...editTarget.source, id: id(99) } }, parent)).toThrow()
  })
})
