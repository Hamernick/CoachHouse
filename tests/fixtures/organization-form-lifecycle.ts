import {
  formSourceSchema, formSourceCommandSchema, formSourceReceiptSchema,
  formPlacementSchema, formPlacementReceiptSchema, formSourceFailureSchema,
  formSourceReferenceSchema, formPublicationSourceSchema, formPublicationBindingSchema,
} from "../../src/features/organization-forms/lib/form-source"
import { formVersionSchema, createFormSnapshot } from "../../src/features/organization-forms/lib/form-version"
import { formResponseSchema } from "../../src/features/organization-forms/lib/form-intake"
import { formContentPatchSchema } from "../../src/features/organization-forms/lib/form-schema"

/** Shared synthetic input/expectations, not a mock persistence implementation.
 * SQL, service, proposal and UI consumers seed these same identities/definitions.
 * No fixture result is evidence that authority or persistence was enforced. */
export const FORM_LIFECYCLE_FIXTURE_REVISION = 3 as const
export const formFixtureId = (value: number) => `a5000000-0000-4000-8000-${String(value).padStart(12, "0")}`
export function organizationFormLifecycleFixture() {
  const organizationId = formFixtureId(1), creatorId = formFixtureId(2), editorId = formFixtureId(3)
  const revokedId = formFixtureId(4), foreignActorId = formFixtureId(5), foreignOrganizationId = formFixtureId(6)
  const formId = formFixtureId(10), legacyFormId = formFixtureId(11), canvasId = formFixtureId(20)
  const content = {
    title: "Volunteer availability", description: "Choose a day to volunteer.",
    definition: { questions: [
      { id: formFixtureId(30), type: "text" as const, label: "Your name", required: true },
      { id: formFixtureId(31), type: "single_choice" as const, label: "Day", required: true, options: ["Monday", "Friday"] },
    ] },
  }
  const source = formSourceSchema.parse({ ...content, formId, revision: "a".repeat(64) })
  const reference = formSourceReferenceSchema.parse({ schemaVersion: 1, kind: "workspace_form", organizationId, id: formId })
  const create = formSourceCommandSchema.parse({ schemaVersion: 1, action: "create_form_source", organizationId, formId, operationId: formFixtureId(40), content })
  const created = formSourceReceiptSchema.parse({ formId, operationId: formFixtureId(40), revision: source.revision })
  const layout = { position: { x: 0, y: 0 }, positionMode: "manual" as const, locked: false, size: "medium" as const }
  const first = formPlacementSchema.parse({ schemaVersion: 1, organizationId, formId, placementId: formFixtureId(50), canvasId: null, revision: 0, layout })
  const second = formPlacementSchema.parse({ ...first, placementId: formFixtureId(51), canvasId, revision: 3, layout: { ...layout, position: { x: 400, y: 250 } } })
  const place = formSourceCommandSchema.parse({ schemaVersion: 1, action: "place_form_source", organizationId, formId, canvasId, placementId: second.placementId, operationId: formFixtureId(41), expectedSourceRevision: source.revision, layout: second.layout })
  const placed = formPlacementReceiptSchema.parse({ schemaVersion: 1, organizationId, formId, canvasId, placementId: second.placementId, operationId: formFixtureId(41), revision: 0 })
  const save = formSourceCommandSchema.parse({ action: "save_form_source", organizationId, formId, operationId: formFixtureId(42), expectedRevision: source.revision, content: { ...content, title: "Updated availability" } })
  const legacySource = formSourceSchema.parse({ ...source, formId: legacyFormId })
  const version = formVersionSchema.parse({ schemaVersion: 1, id: formFixtureId(60), formId: legacyFormId, revision: 2, ...content, definition: createFormSnapshot(content.definition) })
  const response = formResponseSchema.parse({ id: formFixtureId(61), versionId: version.id, revision: 1, submittedAt: "2026-11-01T12:00:00Z", updatedAt: "2026-11-01T12:00:00Z", answers: [
    { questionId: formFixtureId(30), value: "Synthetic volunteer" }, { questionId: formFixtureId(31), value: "option-2" },
  ] })
  const denied = formSourceFailureSchema.parse({ status: "denied", recovery: "restore_access", uncertain: false })
  return {
    fixtureRevision: FORM_LIFECYCLE_FIXTURE_REVISION, schemaVersion: 1 as const,
    actors: { organizationId, creatorId, editorId, revokedId, foreignActorId, foreignOrganizationId },
    standalone: { source, reference, create, created, placements: [] },
    partialEdit: { before: content, patch: formContentPatchSchema.parse({ updates: [{ id: formFixtureId(30), label: "Full name" }], additions: [], removals: [], order: null }) },
    directory: {
      command: formSourceCommandSchema.parse({ action: "form_source_directory", organizationId }),
      legacyCommand: formSourceCommandSchema.parse({ action: "form_source_directory", organizationId, formId: legacyFormId }),
      empty: { forms: [], next: null },
      accessible: { forms: [{ formId, title: content.title }], next: null },
    },
    legacy: {
      source: legacySource, placement: formPlacementSchema.parse({ ...first, formId: legacyFormId, placementId: legacyFormId }),
      version, response, grants: [{ memberId: editorId, role: "edit" as const, generation: 1 }],
      primary: { creatorId, managerId: creatorId, generation: 1 },
      publication: formPublicationSourceSchema.parse({ source: { ...reference, id: legacyFormId }, sourceRevision: source.revision, versionId: version.id }),
      publicationBinding: formPublicationBindingSchema.parse({ placementId: legacyFormId, formId: legacyFormId, sourceRevision: source.revision }),
    },
    shared: { source, placements: [first, second], place, placed },
    stale: { command: save, currentSource: formSourceSchema.parse({ ...source, title: "Another editor's save", revision: "b".repeat(64) }), failure: formSourceFailureSchema.parse({ status: "conflict", recovery: "review_saved", uncertain: false }) },
    retry: { command: create, repeatedCommand: structuredClone(create), confirmedReceipt: created, failure: formSourceFailureSchema.parse({ status: "unknown", recovery: "retry_same_operation", uncertain: true }) },
    revoked: { actorId: revokedId, command: save, failure: denied },
    foreign: { actorId: foreignActorId, organizationId: foreignOrganizationId, command: save, failure: denied },
  }
}
