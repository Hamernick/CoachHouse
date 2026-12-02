"use server"

import { resolveOptionalAuthenticatedAppContext } from "@/lib/auth/request-context"
import { loadDocumentNotes } from "@/lib/modules/document-notes"
import { resolveOrganizationLearningContext } from "@/lib/accelerator/organization-context"

import { createSupabaseServerClient } from "@/lib/supabase/server"
import { isSupabaseAuthSessionMissingError } from "@/lib/supabase/auth-errors"
import type { Json } from "@/lib/supabase/schema/json"
import { trackUserJourneyMilestone } from "@/lib/user-journey"

export async function listDocumentNotesAction(expectedUserId: string, expectedOrgId: string) {
  const context = await resolveOptionalAuthenticatedAppContext()
  if (!context || context.user.id !== expectedUserId || context.activeOrg.orgId !== expectedOrgId) {
    throw new Error("The active account or organization changed.")
  }
  const { moduleNotes } = await loadDocumentNotes(context.supabase, context.user.id, context.activeOrg)
  return moduleNotes
}

export type ModuleNotesPayload = {
  content: string
  format: "markdown"
}

type ModuleNotesResult = { ok: true; notes: ModuleNotesPayload | null; revision: Json | null } | { error: string; conflict?: boolean }
type ModuleNotesSaveResult = { ok: true; notes: ModuleNotesPayload | null; revision: Json | null } | { error: string; conflict?: boolean }

function parseNotes(value: Json | null | undefined): ModuleNotesPayload | null {
  if (!value) return null
  if (typeof value === "string") {
    return { content: value, format: "markdown" }
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>
    const content = typeof record.content === "string" ? record.content : ""
    if (!content.trim()) return null
    return { content, format: "markdown" }
  }
  return null
}

export async function getModuleNotesAction(moduleId: string, expectedOrgId?: string): Promise<ModuleNotesResult> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()

  if (error && !isSupabaseAuthSessionMissingError(error)) {
    return { error: "Unable to load user." }
  }
  if (!user) return { error: "Not authenticated." }

  let learningUserId: string
  try {
    ;({ learningUserId } = await resolveOrganizationLearningContext(supabase, user.id, expectedOrgId))
  } catch {
    return { error: "Organization access changed. Reopen this lesson and try again." }
  }

  const { data, error: selectError } = await supabase
    .from("module_progress")
    .select("notes")
    .eq("user_id", learningUserId)
    .eq("module_id", moduleId)
    .maybeSingle<{ notes: Json | null }>()

  if (selectError) return { error: "Unable to load notes." }

  return { ok: true, notes: parseNotes(data?.notes ?? null), revision: data?.notes ?? null }
}

export async function saveModuleNotesAction(
  moduleId: string,
  content: string,
  expectedOrgId?: string,
  expectedNotes?: Json | null,
): Promise<ModuleNotesSaveResult> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser()

  if (error && !isSupabaseAuthSessionMissingError(error)) {
    return { error: "Unable to load user." }
  }
  if (!user) return { error: "Not authenticated." }

  let learningUserId: string
  try {
    ;({ learningUserId } = await resolveOrganizationLearningContext(supabase, user.id, expectedOrgId))
  } catch {
    return { error: "Organization access changed. Reopen this lesson and try again." }
  }

  const trimmed = content.trim()
  const notesPayload: ModuleNotesPayload | null = trimmed.length > 0 ? { content: trimmed, format: "markdown" } : null

  // Older open clients can still save; new clients always send their read baseline.
  if (expectedNotes !== undefined) {
    const { data, error: saveError } = await supabase.rpc("save_module_notes_if_current", {
      p_user_id: learningUserId, p_module_id: moduleId,
      p_notes: notesPayload as Json | null, p_expected_notes: expectedNotes,
    })
    if (saveError) return { error: "Unable to save notes. Your draft is kept on this device." }
    if (!data || typeof data !== "object" || Array.isArray(data) || data.ok !== true) {
      return { error: "Notes changed elsewhere. Review the saved notes before retrying.", conflict: true }
    }
  } else {
    const { error: upsertError } = await supabase.from("module_progress").upsert({
      user_id: learningUserId, module_id: moduleId, notes: notesPayload as Json | null,
    }, { onConflict: "user_id,module_id" })
    if (upsertError) return { error: "Unable to save notes." }
  }

  if (notesPayload) {
    await trackUserJourneyMilestone({
      userId: user.id,
      orgId: learningUserId,
      eventName: "module_note_saved",
      journey: "workspace_activation",
      source: "module_notes_action",
      surface: "module_notes",
      checkpoint: "first_module_note_saved",
      metadata: {
        moduleId,
        contentLength: notesPayload.content.length,
      },
    })
  }

  return { ok: true, notes: notesPayload, revision: notesPayload as Json | null }
}
