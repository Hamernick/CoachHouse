import { z } from "zod"
import { noteSourceRevisionSchema } from "./note-source"

/** Existing saved notes only. A placement never owns note content or grants. */
export const NOTE_PLACEMENT_CONTRACT_VERSION = 1 as const
export const noteSourceReferenceSchema = z.strictObject({
  schemaVersion: z.literal(1), kind: z.literal("organization_note"),
  organizationId: z.uuid(), noteId: z.uuid(),
})
export const notePlacementRevisionSchema = z.int().min(0).max(Number.MAX_SAFE_INTEGER - 1)
export const notePlacementLayoutSchema = z.strictObject({
  position: z.strictObject({
    x: z.number().finite().min(-1_000_000).max(1_000_000),
    y: z.number().finite().min(-1_000_000).max(1_000_000),
  }),
  positionMode: z.enum(["managed", "manual"]), locked: z.boolean(),
  width: z.number().finite().min(240).max(960).optional(),
  size: z.enum(["small", "medium", "large", "extra_large"]).optional(),
})
const address = {
  schemaVersion: z.literal(1), organizationId: z.uuid(), canvasId: z.uuid().nullable(),
  placementId: z.uuid(), noteId: z.uuid(),
}
/** null canvasId means the default canvas, never all canvases. */
export const notePlaceCommandSchema = z.strictObject({
  ...address, action: z.literal("place_note_source"), operationId: z.uuid(),
  expectedSourceRevision: noteSourceRevisionSchema, layout: notePlacementLayoutSchema,
})
export const noteReadPlacementCommandSchema = z.strictObject({
  ...address, action: z.literal("read_note_placement"),
})
export const noteSavePlacementCommandSchema = z.strictObject({
  ...address, action: z.literal("save_note_placement"), operationId: z.uuid(),
  expectedPlacementRevision: notePlacementRevisionSchema, layout: notePlacementLayoutSchema,
})
export const noteUnplaceCommandSchema = z.strictObject({
  ...address, action: z.literal("unplace_note_source"), operationId: z.uuid(),
  expectedPlacementRevision: notePlacementRevisionSchema,
})
export const notePlacementCommandSchema = z.discriminatedUnion("action", [
  notePlaceCommandSchema, noteReadPlacementCommandSchema, noteSavePlacementCommandSchema, noteUnplaceCommandSchema,
]).refine(command => command.placementId !== command.noteId, "Source and placement identities must differ")
export const notePlacementSchema = z.strictObject({
  ...address, revision: notePlacementRevisionSchema, layout: notePlacementLayoutSchema,
  sourceRevision: noteSourceRevisionSchema,
})
/** Historical confirmation only; never substitute this for the fresh projection. */
export const notePlacementReceiptSchema = z.strictObject({
  ...address, operationId: z.uuid(), revision: notePlacementRevisionSchema,
})
export const noteUnplacementReceiptSchema = notePlacementReceiptSchema.extend({ removed: z.literal(true) })
export type NoteSourceReference = z.infer<typeof noteSourceReferenceSchema>
export type NotePlacement = z.infer<typeof notePlacementSchema>
export type NotePlacementCommand = z.infer<typeof notePlacementCommandSchema>
export type NotePlacementResult<A extends NotePlacementCommand["action"]> =
  A extends "read_note_placement" ? NotePlacement : A extends "unplace_note_source"
    ? z.infer<typeof noteUnplacementReceiptSchema> : z.infer<typeof notePlacementReceiptSchema>

/** Same actor/action/full payload replays only after current authority succeeds.
 * Unknown responses retain the exact operation, IDs and payload. Unplace only
 * removes the placement; its source and receipts survive. No source deletion,
 * copied body, audience or publication command is supported. */
export function parseNotePlacementResult<C extends NotePlacementCommand>(command: C, input: unknown): NotePlacementResult<C["action"]> {
  const value = command.action === "read_note_placement"
    ? notePlacementSchema.parse(input) : command.action === "unplace_note_source"
      ? noteUnplacementReceiptSchema.parse(input) : notePlacementReceiptSchema.parse(input)
  if (value.organizationId !== command.organizationId || value.canvasId !== command.canvasId ||
    value.placementId !== command.placementId || value.noteId !== command.noteId ||
    ("operationId" in command && (!("operationId" in value) || value.operationId !== command.operationId)))
    throw new Error("Unconfirmed note placement")
  return value as NotePlacementResult<C["action"]>
}
