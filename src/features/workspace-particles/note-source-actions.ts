"use server"

import { createSupabaseServerClient } from "@/lib/supabase/server"
import type { NoteSourceActionReply, NoteSourceCommand } from "./lib/note-source"
import { NoteSourceError, runNoteSource } from "./server/note-source-service"

export async function executeNoteSourceAction<C extends NoteSourceCommand>(command: C, expectedUserId?: string): Promise<NoteSourceActionReply<C["action"]>> {
  try {
    const client = await createSupabaseServerClient()
    const { data: { user }, error } = await client.auth.getUser()
    if (error) throw new NoteSourceError("unavailable", "Unable to verify your session. Try again.")
    if (!user) throw new NoteSourceError("scope", "Sign in to continue.")
    if (expectedUserId !== undefined && user.id !== expectedUserId) {
      throw new NoteSourceError("scope", "Your account changed. Reopen Documents.")
    }
    return { ok: true, value: await runNoteSource(user.id, command) }
  } catch (error) {
    if (error instanceof NoteSourceError) return { ok: false, error: error.message, code: error.code, retryable: error.retryable, ...(error.recovery ? { recovery: error.recovery } : {}) }
    return { ok: false, error: "Unable to confirm this note. Retry the same request.", code: "unavailable", retryable: true }
  }
}
