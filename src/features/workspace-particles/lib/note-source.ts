import { z } from "zod"

/** Independent rich-text source. Legacy workspace_note still identifies a particle. */
export const noteSourceBodySchema = z.strictObject({
  content: z.string().max(20_000), html: z.string().max(120_000).optional(),
})
export const noteSourceRevisionSchema = z.string().regex(/^[a-f0-9]{64}$/)
const address = { organizationId: z.uuid(), noteId: z.uuid() }
export const noteSourceSchema = z.strictObject({
  ...address, body: noteSourceBodySchema, revision: noteSourceRevisionSchema,
  updatedAt: z.iso.datetime(), canEdit: z.boolean(),
})
export const noteSourceReceiptSchema = z.strictObject({
  ...address, operationId: z.uuid(), revision: noteSourceRevisionSchema,
})
export const noteSourceEntrySchema = z.strictObject({
  ...address, title: z.string().min(1).max(240), summary: z.string().max(500),
  revision: noteSourceRevisionSchema, updatedAt: z.iso.datetime(), canEdit: z.boolean(),
})
export const noteSourceDirectorySchema = z.strictObject({
  notes: z.array(noteSourceEntrySchema).max(50), next: z.uuid().nullable(),
})
export const noteSourceWriteResultSchema = z.strictObject({
  source: noteSourceSchema, receipt: noteSourceReceiptSchema, replayed: z.boolean(),
}).refine(({ source, receipt }) => source.organizationId === receipt.organizationId &&
  source.noteId === receipt.noteId && source.revision === receipt.revision, "Unconfirmed note receipt")
export const noteCreateRecoverySchema = z.strictObject({
  kind: z.literal("created_note"), ...address, operationId: z.uuid(), originalRevision: noteSourceRevisionSchema,
})
export type NoteCreateRecovery = z.infer<typeof noteCreateRecoverySchema>
const versionNumber = z.int().min(1).max(9007199254740990)
const noteVersionsSchema = z.strictObject({
  ...address, versions: z.array(z.strictObject({
    version: versionNumber, revision: noteSourceRevisionSchema, updatedAt: z.iso.datetime(),
  })).max(50), next: versionNumber.nullable(),
})
const historicalNoteSchema = z.strictObject({ ...address, revision: noteSourceRevisionSchema, body: noteSourceBodySchema })

export const noteSourceCommandSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("create"), organizationId: z.uuid(), operationId: z.uuid(), body: noteSourceBodySchema }),
  z.strictObject({ action: z.literal("read"), ...address }),
  z.strictObject({ action: z.literal("versions"), ...address, beforeVersion: versionNumber.optional() }),
  z.strictObject({ action: z.literal("version"), ...address, revision: noteSourceRevisionSchema }),
  z.strictObject({ action: z.literal("save"), ...address, operationId: z.uuid(), expectedRevision: noteSourceRevisionSchema, body: noteSourceBodySchema }),
  z.strictObject({ action: z.literal("list"), organizationId: z.uuid(), after: z.uuid().optional(), query: z.string().max(240).optional() }),
])
export type NoteSourceCommand = z.infer<typeof noteSourceCommandSchema>
export type NoteSource = z.infer<typeof noteSourceSchema>
export type NoteSourceBody = z.infer<typeof noteSourceBodySchema>
export type NoteSourceWriteResult = z.infer<typeof noteSourceWriteResultSchema>
export type NoteSourceDirectory = z.infer<typeof noteSourceDirectorySchema>
export type NoteSourceResult<A extends NoteSourceCommand["action"]> =
  A extends "list" ? NoteSourceDirectory : A extends "read" ? NoteSource :
  A extends "versions" ? z.infer<typeof noteVersionsSchema> :
  A extends "version" ? z.infer<typeof historicalNoteSchema> : NoteSourceWriteResult
export type NoteSourceActionReply<A extends NoteSourceCommand["action"]> =
  { ok: true; value: NoteSourceResult<A> } |
  { ok: false; error: string; code: "invalid" | "scope" | "conflict" | "unavailable"; retryable: boolean; recovery?: NoteCreateRecovery }

/** Recovery confirms the original creation identity, never a current body. */
export function parseNoteCreateRecovery(command: NoteSourceCommand, input: unknown): NoteCreateRecovery {
  const recovery = noteCreateRecoverySchema.parse(input)
  if (command.action !== "create" || recovery.organizationId !== command.organizationId || recovery.operationId !== command.operationId)
    throw new Error("Unconfirmed note creation recovery")
  return recovery
}

/** Validate both shape and requested identity before any consumer accepts a save. */
export function parseNoteSourceResult<C extends NoteSourceCommand>(command: C, input: unknown): NoteSourceResult<C["action"]> {
  if (command.action === "versions") {
    const page = noteVersionsSchema.parse(input)
    let last = command.beforeVersion ?? Number.MAX_SAFE_INTEGER
    for (const entry of page.versions) {
      if (entry.version >= last) throw new Error("Note history order changed")
      last = entry.version
    }
    if (page.organizationId !== command.organizationId || page.noteId !== command.noteId ||
      (page.next !== null && (page.versions.length !== 50 || page.next !== last))) throw new Error("Unconfirmed note history")
    return page as NoteSourceResult<C["action"]>
  }
  if (command.action === "version") {
    const version = historicalNoteSchema.parse(input)
    if (version.organizationId !== command.organizationId || version.noteId !== command.noteId || version.revision !== command.revision)
      throw new Error("Unconfirmed note version")
    return version as NoteSourceResult<C["action"]>
  }
  if (command.action === "list") {
    const value = noteSourceDirectorySchema.parse(input)
    if (value.notes.some(note => note.organizationId !== command.organizationId)) throw new Error("Note organization changed")
    return value as NoteSourceResult<C["action"]>
  }
  const value = command.action === "read" ? noteSourceSchema.parse(input) : noteSourceWriteResultSchema.parse(input)
  const source = "source" in value ? value.source : value
  if (source.organizationId !== command.organizationId || ("noteId" in command && source.noteId !== command.noteId) ||
    ("receipt" in value && "operationId" in command && value.receipt.operationId !== command.operationId))
    throw new Error("Unconfirmed note identity")
  return value as NoteSourceResult<C["action"]>
}
