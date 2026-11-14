import { describe, expect, it } from "vitest"
import { organizationFormLifecycleFixture, formFixtureId as id } from "../fixtures/organization-form-lifecycle"
import { formVersionSchema } from "@/features/organization-forms/lib/form-version"
import { workspacePageSnapshotSchema } from "@/features/workspace-sharing/lib/page-schema"
import { bindPageForms } from "@/features/workspace-sharing/server/page-form-publication"

const f = organizationFormLifecycleFixture()
const snapshot = (placements = [f.shared.placements[0]]) => workspacePageSnapshotSchema.parse({
  version: 1, brand: { name: "Synthetic organization", organizationSlug: "synthetic-organization" },
  title: "Volunteer", description: "Choose your availability",
  items: placements.map(placement => ({ id: placement.placementId, title: f.shared.source.title,
    description: f.shared.source.description, content: { kind: "form", definition: structuredClone(f.shared.source.definition) } })),
})
const bindings = (sourceRevision = f.shared.source.revision) => new Map(f.shared.placements.map(placement => [placement.placementId,
  { placementId: placement.placementId, formId: placement.formId, sourceRevision }]))

// Pure projection proof. Canonical source authorization, locked revision checks,
// persistence and historical intake continuity require integrated P01 SQL.
describe("independent form publication identity", () => {
  it("retains the legacy identity/hash path when no migrated binding is supplied", () => {
    const legacy = snapshot([f.legacy.placement])
    const repeated = structuredClone(legacy)
    const result = bindPageForms(legacy, id(90), 2)
    expect(result).toEqual(bindPageForms(repeated, id(90), 2, new Map()))
    expect(result[0].formId).toBe(f.legacy.source.formId)
    expect(result[0]).not.toHaveProperty("sourceBinding")
    expect(formVersionSchema.safeParse(result[0]).success).toBe(true)
  })

  it("publishes two placements of one form with separate version identities", () => {
    const page = snapshot(f.shared.placements)
    const result = bindPageForms(page, id(90), 2, bindings())
    expect(result.map(version => version.formId)).toEqual([f.shared.source.formId, f.shared.source.formId])
    expect(new Set(result.map(version => version.id)).size).toBe(2)
    for (const [index, version] of result.entries()) {
      expect(version.sourceBinding).toEqual(bindings().get(page.items[index].id))
      expect(page.items[index].content).toMatchObject({ intakeVersionId: version.id })
      expect(version.definition.questions.map(question => question.id)).toEqual(f.shared.source.definition.questions.map(question => question.id))
      const { sourceBinding, ...publicVersion } = version
      expect(sourceBinding).toBeDefined()
      expect(formVersionSchema.safeParse(publicVersion).success).toBe(true)
    }
    expect(workspacePageSnapshotSchema.safeParse(page).success).toBe(true)
    expect(JSON.stringify(page)).not.toContain("sourceBinding")
    expect(JSON.stringify(page)).not.toContain("sourceRevision")
  })

  it("invalidates review/version identity when the source token changes with identical content", () => {
    const original = bindPageForms(snapshot(), id(90), 2, bindings())[0]
    const changed = bindPageForms(snapshot(), id(90), 2, bindings("b".repeat(64)))[0]
    expect(changed.id).not.toBe(original.id)
    expect(changed.definition).toEqual(original.definition)
    expect(changed.formId).toBe(original.formId)
  })

  it("rejects foreign placement bindings and malformed source revisions", () => {
    const placement = f.shared.placements[0]
    const wrongPlacement = new Map([[placement.placementId, { placementId: id(999), formId: placement.formId, sourceRevision: f.shared.source.revision }]])
    expect(() => bindPageForms(snapshot(), id(90), 2, wrongPlacement)).toThrow(/placement changed/)
    expect(() => bindPageForms(snapshot(), id(90), 2, bindings("invalid"))).toThrow()
  })

  it("keeps prepared immutable questions independent of later source draft edits", () => {
    const page = snapshot()
    const prepared = bindPageForms(page, id(90), 2, bindings())[0]
    const retained = structuredClone(prepared)
    if (page.items[0].content.kind !== "form") throw new Error("Expected form fixture")
    page.items[0].content.definition.questions[0].label = "Later private edit"
    expect(prepared).toEqual(retained)
    expect(prepared.definition.questions[0].label).toBe("Your name")
  })
})
