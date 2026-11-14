import { describe, expect, it } from "vitest"
import {
  FORM_SOURCE_CONTRACT_VERSION, FORM_SOURCE_COMMAND_AUTHORITY, formSourceCommands,
  formSourceCommandSchema, formSourceFailureSchema, formSourceReferenceSchema,
  formSourceRevisionSchema, formPlacementSchema, parseFormSourceResult,
} from "../../src/features/organization-forms/lib/form-source"
import { formIntakeCommandSchema } from "../../src/features/organization-forms/lib/form-intake"
import { formContentPatchSchema } from "../../src/features/organization-forms/lib/form-schema"
import { workspaceFormCapability } from "../../src/features/workspace-particles/lib/particle-capability-contract"
import { bindParticleFormSource, bindParticleSource, createParticle, getParticleCapabilityCatalog } from "../../src/features/workspace-particles/lib/particle-registry"
import { organizationFormLifecycleFixture, formFixtureId } from "../fixtures/organization-form-lifecycle"

describe("independent form contract v1 (schema evidence, not persistence)", () => {
  it("keeps legacy source and immutable-version command/receipt shapes intact", () => {
    const f = organizationFormLifecycleFixture()
    for (const target of [{ organizationId: f.actors.organizationId, formId: f.legacy.source.formId }, { versionId: f.legacy.version.id }]) {
      const read = { action: "read_form_source", ...target }
      const save = { action: "save_form_source", ...target, operationId: formFixtureId(90), expectedRevision: f.legacy.source.revision, content: { title: f.legacy.source.title, description: f.legacy.source.description, definition: f.legacy.source.definition } }
      expect(formSourceCommandSchema.parse(read)).toEqual(read)
      expect(formIntakeCommandSchema.parse(read)).toEqual(read)
      expect(formSourceCommandSchema.parse(save)).toEqual(save)
      expect(formIntakeCommandSchema.parse(save)).toEqual(save)
    }
    expect(formSourceCommands).toHaveLength(4)
    expect(FORM_SOURCE_COMMAND_AUTHORITY.read_form_source).toBe("source_edit")
  })

  it("represents standalone creation without an objective, conversation or placement", () => {
    const { standalone } = organizationFormLifecycleFixture()
    expect(FORM_SOURCE_CONTRACT_VERSION).toBe(1)
    expect(formSourceCommandSchema.parse(standalone.create)).toEqual(standalone.create)
    expect(parseFormSourceResult(standalone.create, standalone.created)).toEqual(standalone.created)
    expect(standalone.placements).toEqual([])
    // Defining a contract cannot silently enable writes on the old intake route.
    expect(formIntakeCommandSchema.safeParse(standalone.create).success).toBe(false)
  })

  it("resolves source entry by one authorized address while rejecting ambiguous targets", () => {
    const f = organizationFormLifecycleFixture()
    const direct = { organizationId: f.actors.organizationId, formId: f.legacy.source.formId }
    const version = { versionId: f.legacy.version.id }
    const entry = { formId: direct.formId, title: f.legacy.source.title, canManageInvitations: false }
    for (const target of [direct, version]) {
      const command = { action: "form_source_entry" as const, ...target }
      expect(formSourceCommandSchema.parse(command)).toEqual(command)
      expect(formIntakeCommandSchema.parse(command)).toEqual(command)
      expect(parseFormSourceResult(command, entry).formId).toBe(direct.formId)
      expect(() => parseFormSourceResult(command, { ...entry, canManageInvitations: "yes" })).toThrow()
    }
    expect(() => parseFormSourceResult({ action: "form_source_entry", ...direct }, { ...entry, formId: formFixtureId(99) })).toThrow("Unconfirmed form identity")
    for (const target of [{}, { organizationId: direct.organizationId }, { formId: direct.formId }, { ...direct, ...version },
      { ...version, organizationId: direct.organizationId }, { ...version, formId: direct.formId }, { versionId: "invalid" }, { ...version, actorId: f.actors.creatorId }]) {
      const command = { action: "form_source_entry", ...target }
      expect(formSourceCommandSchema.safeParse(command).success).toBe(false)
      expect(formIntakeCommandSchema.safeParse(command).success).toBe(false)
    }
  })

  it("discovers an authorized directory without a seed form and retains legacy anchors", () => {
    const { directory } = organizationFormLifecycleFixture()
    for (const command of [directory.command, directory.legacyCommand]) {
      expect(formSourceCommandSchema.parse(command)).toEqual(command)
      expect(parseFormSourceResult(command, directory.empty)).toEqual(directory.empty)
      expect(parseFormSourceResult(command, directory.accessible)).toEqual(directory.accessible)
      expect(formSourceCommandSchema.safeParse({ ...command, canEdit: true }).success).toBe(false)
      expect(formSourceCommandSchema.safeParse({ ...command, organizationId: undefined }).success).toBe(false)
    }
  })

  it.each([undefined, null, formFixtureId(20)])("keeps origin %s separate from form grants", (originCanvasId) => {
    const command = organizationFormLifecycleFixture().standalone.create
    expect(formSourceCommandSchema.safeParse({ ...command, ...(originCanvasId !== undefined ? { originCanvasId } : {}) }).success).toBe(true)
    expect(formSourceCommandSchema.safeParse({ ...command, originCanvasId, grants: [{ role: "manage" }] }).success).toBe(false)
  })

  it("rejects client actor/authority injection and cross-domain references", () => {
    const f = organizationFormLifecycleFixture()
    for (const command of [f.standalone.create, f.stale.command, f.shared.place]) {
      for (const extra of [{ actorId: f.actors.creatorId }, { canEdit: true }, { role: "owner" }, { sourceRevision: "trusted" }])
        expect(formSourceCommandSchema.safeParse({ ...command, ...extra }).success).toBe(false)
    }
    expect(formSourceReferenceSchema.safeParse({ ...f.standalone.reference, kind: "workspace_note" }).success).toBe(false)
    expect(formSourceReferenceSchema.safeParse({ ...f.standalone.reference, schemaVersion: 2 }).success).toBe(false)
    expect(formSourceCommandSchema.safeParse({ ...f.standalone.create, schemaVersion: 2 }).success).toBe(false)
  })

  it("keeps source revision and two canvas-local layout revisions separate", () => {
    const f = organizationFormLifecycleFixture(), [first, second] = f.shared.placements
    expect(first.formId).toBe(second.formId)
    expect(first.placementId).not.toBe(second.placementId)
    expect(first.layout).not.toEqual(second.layout)
    expect(first.canvasId).toBeNull()
    expect(second.canvasId).not.toBeNull()
    expect(formSourceRevisionSchema.safeParse(first.revision).success).toBe(false)
    expect(formPlacementSchema.safeParse({ ...first, revision: f.shared.source.revision }).success).toBe(false)
    expect(formSourceCommandSchema.safeParse({ ...f.stale.command, expectedRevision: second.revision }).success).toBe(false)
    const { revision, layout, schemaVersion, ...address } = second
    for (const action of ["save_form_placement", "unplace_form_source"]) {
      const command = { schemaVersion, action, ...address, operationId: formFixtureId(91), expectedPlacementRevision: revision, ...(action === "save_form_placement" ? { layout } : {}) }
      expect(formSourceCommandSchema.safeParse(command).success).toBe(true)
      expect(formSourceCommandSchema.safeParse({ ...command, expectedPlacementRevision: f.shared.source.revision }).success).toBe(false)
      expect(formSourceCommandSchema.safeParse({ ...command, content: f.shared.source }).success).toBe(false)
    }
  })

  it("preserves legacy source, placement, published version, answers and grants as distinct identities", () => {
    const { legacy, actors } = organizationFormLifecycleFixture()
    const restored = JSON.parse(JSON.stringify(legacy)) as typeof legacy
    expect(restored).toEqual(legacy)
    expect(restored.placement.placementId).toBe(legacy.source.formId)
    expect(restored.version.formId).toBe(legacy.source.formId)
    expect(restored.response.versionId).toBe(legacy.version.id)
    expect(restored.publication.versionId).toBe(legacy.version.id)
    expect(restored.publicationBinding.formId).toBe(legacy.version.formId)
    expect(restored.publicationBinding.placementId).toBe(legacy.placement.placementId)
    expect(restored.response.answers.map((answer) => answer.questionId)).toEqual(legacy.source.definition.questions.map((question) => question.id))
    expect(restored.grants[0].memberId).toBe(actors.editorId)
    expect(restored.primary.managerId).toBe(actors.creatorId)
  })

  it("rejects a well-shaped receipt for the wrong operation or source after a lost reply", () => {
    const { retry } = organizationFormLifecycleFixture()
    expect(retry.repeatedCommand).toEqual(retry.command)
    expect(parseFormSourceResult(retry.repeatedCommand, retry.confirmedReceipt)).toEqual(retry.confirmedReceipt)
    for (const receipt of [
      { ...retry.confirmedReceipt, operationId: formFixtureId(99) },
      { ...retry.confirmedReceipt, formId: formFixtureId(99) },
      { ...retry.confirmedReceipt, revision: 1 },
    ]) expect(() => parseFormSourceResult(retry.command, receipt)).toThrow()
  })

  it("rejects a placement receipt for another source, canvas, organization or placement", () => {
    const { shared } = organizationFormLifecycleFixture()
    expect(parseFormSourceResult(shared.place, shared.placed)).toEqual(shared.placed)
    for (const key of ["organizationId", "canvasId", "placementId", "formId"])
      expect(() => parseFormSourceResult(shared.place, { ...shared.placed, [key]: formFixtureId(99) })).toThrow(/Unconfirmed/)
    expect(() => parseFormSourceResult(shared.place, { ...shared.placed, canvasId: null })).toThrow(/Unconfirmed/)
  })

  it("requires review on a stale edit and exact-operation reconciliation on uncertainty", () => {
    const { stale, retry, revoked, foreign } = organizationFormLifecycleFixture()
    expect(stale.command.action).toBe("save_form_source")
    if (stale.command.action !== "save_form_source") throw new Error("Invalid fixture")
    expect(stale.command.expectedRevision).not.toBe(stale.currentSource.revision)
    expect(stale.failure.recovery).toBe("review_saved")
    expect(retry.failure).toEqual({ status: "unknown", recovery: "retry_same_operation", uncertain: true })
    for (const failure of [revoked.failure, foreign.failure]) {
      expect(failure.status).toBe("denied")
      expect(formSourceFailureSchema.safeParse({ ...failure, source: stale.currentSource }).success).toBe(false)
      expect(formSourceFailureSchema.safeParse({ ...failure, receipt: retry.confirmedReceipt }).success).toBe(false)
    }
    expect(formSourceFailureSchema.safeParse({ ...retry.failure, uncertain: false }).success).toBe(false)
    expect(formSourceFailureSchema.safeParse({ ...stale.failure, recovery: "retry_same_operation" }).success).toBe(false)
  })

  it("registers actual domain schemas once and keeps geometry out of model input", () => {
    const contract = workspaceFormCapability.sourceContract, f = organizationFormLifecycleFixture()
    expect(contract.activation).toBe("requires_domain_adapter")
    expect(contract.schemaVersion).toBe(FORM_SOURCE_CONTRACT_VERSION)
    for (const command of [f.standalone.create, f.stale.command, f.shared.place]) {
      const capability = contract.commands.find((item) => item.action === command.action)!
      expect(capability.inputSchema.parse(command)).toEqual(command)
      expect(capability.description.length).toBeGreaterThan(0)
      expect(capability.authority).toBe(FORM_SOURCE_COMMAND_AUTHORITY[command.action])
    }
    const modelCommands = contract.commands.filter((command) => command.modelInputSchema)
    expect(modelCommands.map((command) => command.action).sort()).toEqual(["create_form_source", "read_form_source", "save_form_source"])
    for (const command of modelCommands) {
      expect(command.requiresServerBinding).toBe(true)
      expect(command.modelInputSchema!.safeParse({ actorId: f.actors.creatorId }).success).toBe(false)
      expect(command.modelInputSchema!.safeParse(f.standalone.create).success).toBe(false)
    }
    const edit = modelCommands.find(command => command.action === "save_form_source")!
    expect(edit.modelInputSchema!.parse({ patch: f.partialEdit.patch })).toEqual({ patch: f.partialEdit.patch })
    expect(edit.modelInputSchema!.safeParse({ content: f.partialEdit.before }).success).toBe(false)
    expect(formContentPatchSchema.safeParse({ ...f.partialEdit.patch, expectedRevision: f.standalone.source.revision }).success).toBe(false)
    expect(formContentPatchSchema.safeParse({ ...f.partialEdit.patch, additions: [{ id: formFixtureId(99), type: "single_choice", label: "Choice", required: false, options: ["A", "B"] }] }).success).toBe(false)
    expect(formContentPatchSchema.safeParse({ ...f.partialEdit.patch, additions: [{ id: formFixtureId(99), type: "single_choice", label: "Choice", required: false, options: ["A", "B"], allowOther: false }] }).success).toBe(true)
  })
})


describe("registered canonical form binding and model descriptions", () => {
  it("binds the shared source independently of placement identity and numeric revision", () => {
    const f = organizationFormLifecycleFixture()
    const placement = createParticle("activity", { id: f.shared.placements[0].placementId, workspaceId: f.actors.organizationId, now: "2026-11-13T00:00:00Z" })
    if (placement.type !== "activity") throw new Error("Fixture")
    placement.data.widget = { kind: "form", definition: f.standalone.source.definition, source: f.standalone.reference, sourceRevision: f.standalone.source.revision }
    placement.revision = 73
    expect(bindParticleFormSource(placement)).toEqual({ source: f.standalone.reference, sourceRevision: f.standalone.source.revision })
    expect(bindParticleSource(placement)).toBeNull()
    expect(bindParticleFormSource({ ...placement, workspaceId: f.actors.foreignOrganizationId })).toBeNull()
    placement.data.widget = { kind: "form", definition: f.standalone.source.definition }
    expect(bindParticleFormSource(placement)).toBeNull()
    expect(bindParticleSource(placement)).toEqual({ kind: "workspace_form", organizationId: f.actors.organizationId, id: placement.id, revision: 73 })
  })

  it("derives optional model descriptions from the same registration without changing compact consumers", () => {
    const compact = getParticleCapabilityCatalog()
    expect(compact.version).toBe(1)
    expect(compact.sourceContracts).toBeUndefined()
    expect(JSON.stringify(compact).length).toBeLessThan(2000)
    const catalog = getParticleCapabilityCatalog({ includeSourceContracts: true })
    expect(catalog.entries).toEqual(compact.entries)
    expect(catalog.schemas).toBeUndefined()
    expect(catalog.sourceContracts).toHaveLength(1)
    const contract = catalog.sourceContracts![0]
    expect(contract).toMatchObject({ capabilityId: "workspace_form", schemaVersion: 1, activation: "requires_domain_adapter" })
    for (const [index, command] of contract.commands.entries()) {
      const registered = workspaceFormCapability.sourceContract.commands[index]
      expect(command).toMatchObject({ action: registered.action, description: registered.description, authority: registered.authority, requiresServerBinding: true })
      expect(command.modelInputSchema === null).toBe(registered.modelInputSchema === null)
      expect(command).not.toHaveProperty("inputSchema")
      expect(command).not.toHaveProperty("resultSchema")
    }
    expect(contract.commands.filter(command => command.modelInputSchema).map(command => command.action).sort()).toEqual(["create_form_source", "read_form_source", "save_form_source"])
    expect(JSON.parse(JSON.stringify(catalog))).toEqual(catalog)
    expect(JSON.stringify(catalog)).not.toContain("Volunteer availability")
    expect(JSON.stringify(catalog)).not.toContain("matches")
  })
})
