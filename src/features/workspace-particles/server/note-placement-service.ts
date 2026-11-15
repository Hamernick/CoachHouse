import "server-only"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { notePlacementCommandSchema, parseNotePlacementResult, type NotePlacementCommand, type NotePlacementResult } from "../lib/note-placement"
import { NoteSourceError } from "./note-source-service"

/** The canonical RPC owns current source/canvas authority, CAS and exact replay. */
export async function runNotePlacement<C extends NotePlacementCommand>(actorId: string, command: C): Promise<NotePlacementResult<C["action"]>> {
  if (!actorId) throw new NoteSourceError("scope", "Sign in to continue.")
  const parsed = notePlacementCommandSchema.safeParse(command)
  if (!parsed.success) throw new NoteSourceError("invalid", "Check this note placement and try again.")
  try {
    const { data, error } = await createSupabaseAdminClient({ actorId, requestTimeoutMs: 10_000 })
      .rpc("organization_note_placement_command", { p_actor_id: actorId, p_command: parsed.data })
    if (error) {
      if (error.code === "42501") throw new NoteSourceError("scope", "This note or canvas is unavailable, or your access changed.")
      if (["40001", "23505", "PT409", "55P03"].includes(error.code))
        throw new NoteSourceError("conflict", "This note placement changed. Review the saved canvas.")
      if (error.code === "22023") throw new NoteSourceError("invalid", "Check this note placement and try again.")
      throw error
    }
    return parseNotePlacementResult(command, data)
  } catch (error) {
    if (error instanceof NoteSourceError) throw error
    throw new NoteSourceError("unavailable", "Unable to confirm this placement. Retry the same request.", "operationId" in parsed.data)
  }
}
