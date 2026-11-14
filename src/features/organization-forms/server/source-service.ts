import "server-only"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { formSourceCommandSchema, parseFormSourceResult } from "../lib/form-source"
import type { FormSourceLifecycleCommand, FormSourceResult } from "../lib/form-source"
import { FormIntakeError } from "./intake-error"

export async function runFormSource<C extends FormSourceLifecycleCommand>(actorId: string | null, command: C): Promise<FormSourceResult<C["action"]>> {
  if (!actorId) throw new FormIntakeError(401, "Sign in to continue.")
  const parsed = formSourceCommandSchema.safeParse(command)
  if (!parsed.success) throw new FormIntakeError(400, "Check this form and try again.")
  const write = "operationId" in parsed.data
  try {
    const admin = createSupabaseAdminClient({ actorId, requestTimeoutMs: 10_000 })
    // The canonical writer owns current authority, CAS and durable replay. Never
    // synthesize another identity or retry here after an unconfirmed response.
    const { data, error } = await admin.rpc("organization_form_source_command", { p_actor_id: actorId, p_command: parsed.data })
    if (error) {
      if (error.code === "42501") throw new FormIntakeError(403, "Form editing is unavailable. Your draft is preserved.")
      if (error.code === "PT409" || error.code === "40001" || error.code === "23505") throw new FormIntakeError(409, "This form changed. Review the saved form before saving.")
      if (error.code === "22023") throw new FormIntakeError(400, "Check this form and try again.")
      throw error
    }
    const result = parseFormSourceResult(command, data)
    if ("versionId" in parsed.data && parsed.data.versionId) {
      // Only after the RPC authorizes this source, resolve its immutable version
      // binding independently. A valid receipt for another form is not success.
      const bindingCommand = { action: "form_source_entry" as const, versionId: parsed.data.versionId }
      const binding = await admin.rpc("organization_form_source_command", { p_actor_id: actorId, p_command: bindingCommand })
      if (binding.error) throw new Error("Unconfirmed version source")
      const entry = parseFormSourceResult(bindingCommand, binding.data)
      if (!("formId" in result) || result.formId !== entry.formId)
        throw new Error("Unconfirmed version source")
    }
    return result
  } catch (error) {
    if (error instanceof FormIntakeError) throw error
    throw new FormIntakeError(503, write ? "Unable to confirm. Retry the same request." : "Unable to load the saved form.", write)
  }
}
