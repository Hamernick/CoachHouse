import { z } from "zod"
import { formTargetFields, validFormTarget } from "./form-review-access"
import { formDefinitionSchema, formTitleSchema, formDescriptionSchema } from "./form-schema"
export const formSourceContentSchema = z.strictObject({
  title: formTitleSchema, description: formDescriptionSchema, definition: formDefinitionSchema,
})
/** Opaque writer token. Never compute it from client content or compare its order.
 * The migrated writer includes its monotonic draft revision to prevent ABA. */
export const formSourceRevisionSchema = z.string().regex(/^[a-f0-9]{64}$/)
const revision = formSourceRevisionSchema
export const formSourceSchema = formSourceContentSchema.extend({ formId: z.uuid(), revision })
export const formSourceReceiptSchema = z.strictObject({ formId: z.uuid(), operationId: z.uuid(), revision })
export const formSourceEntrySchema = z.strictObject({ formId: z.uuid(), title: z.string().max(240), canManageInvitations: z.boolean() })
export const formSourceDirectorySchema = z.strictObject({ forms: z.array(z.strictObject({ formId: z.uuid(), title: z.string().max(240) })).max(50), next: z.uuid().nullable() })
export const formSourceCommands = [
  z.strictObject({ action: z.literal("form_source_entry"), ...formTargetFields }).refine(validFormTarget, "Choose one form target"),
  z.strictObject({ action: z.literal("form_source_directory"), organizationId: z.uuid(), formId: z.uuid().optional(), after: z.uuid().optional() }),
  z.strictObject({ action: z.literal("read_form_source"), ...formTargetFields }).refine(validFormTarget, "Choose one form target"),
  z.strictObject({ action: z.literal("save_form_source"), ...formTargetFields, operationId: z.uuid(), expectedRevision: revision, content: formSourceContentSchema }).refine(validFormTarget, "Choose one form target"),
] as const
export type FormSource = z.infer<typeof formSourceSchema>
export type FormSourceContent = z.infer<typeof formSourceContentSchema>
export type FormSourceCommand = z.infer<typeof formSourceCommands[number]>

/** Version of these command signatures, including the retained legacy commands.
 * New writes remain unadvertised until their canonical server adapter is wired. */
export const FORM_SOURCE_CONTRACT_VERSION = 1 as const
/** Compatible signature amendment: entry accepts the existing immutable-version
 * address, exclusively from the direct organization/form address. Both require
 * current source access in the canonical writer. */
export const FORM_SOURCE_CONTRACT_REVISION = 4 as const
const schemaVersion = z.literal(FORM_SOURCE_CONTRACT_VERSION)
export const formSourceReferenceSchema = z.strictObject({
  schemaVersion, kind: z.literal("workspace_form"), organizationId: z.uuid(), id: z.uuid(),
})
export const formPlacementRevisionSchema = z.int().min(0).max(Number.MAX_SAFE_INTEGER - 1)
/** Same bounded geometry as existing Particle cards; no source content or rights. */
export const formPlacementLayoutSchema = z.strictObject({
  position: z.strictObject({
    x: z.number().finite().min(-1_000_000).max(1_000_000),
    y: z.number().finite().min(-1_000_000).max(1_000_000),
  }),
  positionMode: z.enum(["managed", "manual"]), locked: z.boolean(),
  width: z.number().finite().min(240).max(960).optional(),
  size: z.enum(["small", "medium", "large", "extra_large"]).optional(),
})
const placementAddress = {
  organizationId: z.uuid(), canvasId: z.uuid().nullable(), placementId: z.uuid(), formId: z.uuid(),
}
/** null canvasId is the existing default canvas, never a wildcard. */
export const formPlacementSchema = z.strictObject({
  schemaVersion, ...placementAddress, revision: formPlacementRevisionSchema, layout: formPlacementLayoutSchema,
})
export const formPlacementReceiptSchema = z.strictObject({
  schemaVersion, ...placementAddress, operationId: z.uuid(), revision: formPlacementRevisionSchema,
})
export const formUnplacementReceiptSchema = formPlacementReceiptSchema.extend({ removed: z.literal(true) })
export const formCreateCommandSchema = z.strictObject({
  schemaVersion, action: z.literal("create_form_source"), organizationId: z.uuid(),
  // Trusted application code allocates this once before dispatch, bound to operationId.
  formId: z.uuid(), operationId: z.uuid(), content: formSourceContentSchema,
  // Omitted = standalone; null = default canvas; UUID = named canvas. Admission
  // checks canvas edit when supplied. Never copy its audience into form grants.
  originCanvasId: z.uuid().nullable().optional(),
})
export const formPlaceCommandSchema = z.strictObject({
  schemaVersion, action: z.literal("place_form_source"), ...placementAddress,
  operationId: z.uuid(), expectedSourceRevision: revision, layout: formPlacementLayoutSchema,
})
export const formReadPlacementCommandSchema = z.strictObject({
  schemaVersion, action: z.literal("read_form_placement"), ...placementAddress,
})
export const formSavePlacementCommandSchema = z.strictObject({
  schemaVersion, action: z.literal("save_form_placement"), ...placementAddress,
  operationId: z.uuid(), expectedPlacementRevision: formPlacementRevisionSchema, layout: formPlacementLayoutSchema,
})
export const formUnplaceCommandSchema = z.strictObject({
  schemaVersion, action: z.literal("unplace_form_source"), ...placementAddress,
  operationId: z.uuid(), expectedPlacementRevision: formPlacementRevisionSchema,
})
/** Extend the same domain commands. The old intake admission list above stays
 * unchanged until the domain adapter implements these new actions. */
export const formSourceLifecycleCommands = [
  ...formSourceCommands, formCreateCommandSchema, formPlaceCommandSchema,
  formReadPlacementCommandSchema, formSavePlacementCommandSchema, formUnplaceCommandSchema,
] as const
export const formSourceCommandSchema = z.discriminatedUnion("action", formSourceLifecycleCommands)
export type FormSourceLifecycleCommand = z.infer<typeof formSourceCommandSchema>
export type FormPlacement = z.infer<typeof formPlacementSchema>
export type FormSourceReference = z.infer<typeof formSourceReferenceSchema>

/** Existing immutable publication/intake identities are independent of placement.
 * A publication records the reviewed source token; versionId still owns answers. */
export const formPublicationSourceSchema = z.strictObject({
  source: formSourceReferenceSchema, sourceRevision: revision, versionId: z.uuid(),
})
/** Trusted publication transaction input only. Bind into the reviewed digest;
 * strip from public version JSON. Historical versionId/URLs do not change. */
export const formPublicationBindingSchema = z.strictObject({
  placementId: z.uuid(), formId: z.uuid(), sourceRevision: revision,
})

/** Metadata is descriptive, never an authorization decision. Every writer and
 * receipt read derives actor/current rights on the server before resolving data.
 * After authorization, reconcile a durable operation before CAS/new-ID allocation:
 * same org/actor/action/full payload returns its original receipt; mismatches
 * conflict. Source and placement receipt writes commit atomically with effects. */
export const formSourceCommandResults = {
  form_source_entry: formSourceEntrySchema,
  form_source_directory: formSourceDirectorySchema,
  read_form_source: formSourceSchema,
  save_form_source: formSourceReceiptSchema,
  create_form_source: formSourceReceiptSchema,
  read_form_placement: formPlacementSchema,
  place_form_source: formPlacementReceiptSchema,
  save_form_placement: formPlacementReceiptSchema,
  unplace_form_source: formUnplacementReceiptSchema,
} as const satisfies Record<FormSourceLifecycleCommand["action"], z.ZodType>
export type FormSourceResult<A extends FormSourceLifecycleCommand["action"]> = z.infer<(typeof formSourceCommandResults)[A]>
export type FormSourceDispatcher = <C extends FormSourceLifecycleCommand>(command: C) => Promise<FormSourceResult<C["action"]>>

/** A syntactically valid response for another command is still unconfirmed.
 * Version-target reads/saves additionally require server-resolved form identity. */
export function parseFormSourceResult<C extends FormSourceLifecycleCommand>(command: C, value: unknown): FormSourceResult<C["action"]> {
  const result = formSourceCommandResults[command.action].parse(value)
  if ("operationId" in command && (!("operationId" in result) || result.operationId !== command.operationId))
    throw new Error("Unconfirmed form operation")
  if ("formId" in command && command.formId && "formId" in result && result.formId !== command.formId)
    throw new Error("Unconfirmed form identity")
  if ("placementId" in command) {
    if (!("placementId" in result) || result.placementId !== command.placementId ||
      result.organizationId !== command.organizationId || result.canvasId !== command.canvasId)
      throw new Error("Unconfirmed form placement")
  }
  return result as FormSourceResult<C["action"]>
}

/** Domain/HTTP adapters map existing errors to these recovery states. No denied
 * or conflicting result includes source bytes, current revision or old receipt.
 * Unknown means retain the exact request (including IDs/payload), reconcile using
 * its durable operation, and never allocate a replacement form/placement. */
export const formSourceFailureSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("denied"), recovery: z.literal("restore_access"), uncertain: z.literal(false) }),
  z.strictObject({ status: z.literal("conflict"), recovery: z.literal("review_saved"), uncertain: z.literal(false) }),
  z.strictObject({ status: z.literal("invalid"), recovery: z.literal("correct_input"), uncertain: z.literal(false) }),
  z.strictObject({ status: z.literal("unknown"), recovery: z.literal("retry_same_operation"), uncertain: z.literal(true) }),
])
export type FormSourceFailure = z.infer<typeof formSourceFailureSchema>

export const FORM_SOURCE_COMMAND_AUTHORITY = {
  create_form_source: "organization_create_form",
  read_form_source: "source_edit",
  save_form_source: "source_edit",
  form_source_entry: "source_edit",
  form_source_directory: "filter_each_editable_source",
  // First form milestone preserves existing edit/manage/primary/invited-edit
  // source authority. Response-only view/correct rights never imply source reuse.
  read_form_placement: "canvas_read_and_source_edit",
  place_form_source: "canvas_edit_and_source_edit",
  save_form_placement: "canvas_edit_and_source_edit",
  unplace_form_source: "canvas_edit_and_source_edit",
} as const satisfies Record<FormSourceLifecycleCommand["action"], string>
