import "server-only"
import { ZodError } from "zod"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { sanitizeNoteContent } from "@/lib/modules/note-content-server"
import { noteSourceCommandSchema, parseNoteSourceResult, parseNoteCreateRecovery, type NoteCreateRecovery, type NoteSourceCommand, type NoteSourceResult } from "../lib/note-source"

export class NoteSourceError extends Error {
  constructor(public code: "invalid" | "scope" | "conflict" | "unavailable", message: string, public retryable = false, public recovery?: NoteCreateRecovery) { super(message) }
}

/** Actor comes only from a verified session; the RPC binds it to trusted headers. */
export async function runNoteSource<C extends NoteSourceCommand>(actorId: string, command: C): Promise<NoteSourceResult<C["action"]>> {
  if (!actorId) throw new NoteSourceError("scope", "Sign in to continue.")
  let parsed: NoteSourceCommand
  try {
    parsed = noteSourceCommandSchema.parse(command)
    if ("body" in parsed) parsed = { ...parsed, body: sanitizeNoteContent(parsed.body) }
  } catch (error) {
    if (error instanceof ZodError) throw new NoteSourceError("invalid", "Check this note and try again.")
    throw new NoteSourceError("invalid", "Unable to prepare this note.")
  }
  try {
    const client = createSupabaseAdminClient({ actorId, requestTimeoutMs: 10_000 })
    const rpc = parsed.action === "versions" || parsed.action === "version"
      ? "read_organization_note_history" : "organization_note_source_command"
    const { data, error } = await client.rpc(rpc, { p_actor_id: actorId, p_command: parsed })
    if (error) {
      if (error.code === "42501") throw new NoteSourceError("scope", "This note is unavailable or your access changed.")
      if (error.code === "40001" && parsed.action === "create" && error.details) {
        let recovery: NoteCreateRecovery | undefined
        try { recovery = parseNoteCreateRecovery(parsed, JSON.parse(error.details)) } catch { /* Never expose unverified database details. */ }
        if (recovery) throw new NoteSourceError("conflict", "This note was created and later changed. Open the saved note.", false, recovery)
      }
      if (["40001", "23505", "PT409", "55P03"].includes(error.code))
        throw new NoteSourceError("conflict", "This note changed. Review the saved note before trying again.")
      if (error.code === "22023") throw new NoteSourceError("invalid", "Check this note and try again.")
      throw error
    }
    const value = parseNoteSourceResult(parsed, data)
    const source = "source" in value ? value.source : "body" in value ? value : null
    if (source) {
      const clean = sanitizeNoteContent(source.body)
      if (clean.content !== source.body.content || clean.html !== source.body.html) throw new Error("Noncanonical note content")
    }
    return value as NoteSourceResult<C["action"]>
  } catch (error) {
    if (error instanceof NoteSourceError) throw error
    throw new NoteSourceError("unavailable", "Unable to confirm this note. Retry the same request.", "operationId" in parsed)
  }
}

/** The mixed legacy directory paginates after collecting every native page. */
export async function listNoteSources(actorId: string, organizationId: string, query = "") {
  const notes = []
  let after: string | undefined
  do {
    const page = await runNoteSource(actorId, { action: "list", organizationId, query, ...(after ? { after } : {}) })
    if (page.notes.some((note, index) => (after && note.noteId <= after) || (index > 0 && note.noteId <= page.notes[index - 1].noteId)) ||
      (page.next !== null && (page.notes.length !== 50 || page.next !== page.notes.at(-1)?.noteId)))
      throw new NoteSourceError("unavailable", "Unable to confirm the complete notes directory.")
    notes.push(...page.notes)
    after = page.next ?? undefined
  } while (after)
  return notes
}
