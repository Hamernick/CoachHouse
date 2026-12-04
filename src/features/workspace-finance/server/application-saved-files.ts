import "server-only"
import { z } from "zod"
import { resolveDocumentCapabilities } from "@/lib/organization/document-capabilities"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { resourceMatchTargetSchema } from "../matching-types"
import { resourceMatchContext } from "./resource-matches"

const destination = z.strictObject({ target: resourceMatchTargetSchema, matchId: z.uuid() })
const page = destination.extend({ after: z.uuid().nullable().optional() })
const selected = destination.extend({ fileId: z.uuid(), versionId: z.uuid() })
const file = z.strictObject({
  fileId: z.uuid(), versionId: z.uuid(), format: z.enum(["pdf", "pptx"]),
  sequence: z.int().nonnegative(), title: z.string().min(1), sha256: z.string().regex(/^[a-f0-9]{64}$/),
})
type Command = "choices" | "list" | "open" | "attach" | "remove"
const unavailable = () => new Error("The application file is unavailable. Reopen the saved application and check your access.")

async function command(input: z.infer<typeof destination>, action: Command, ref?: { fileId: string; versionId: string }, after?: string | null) {
  const writing = action === "attach" || action === "choices" || action === "remove"
  const ctx = await resourceMatchContext(input.target, writing)
  const { organizationId, resourceId, resourceRevision } = input.target
  const access = await resolveDocumentCapabilities(ctx.supabase, ctx.user.id, organizationId)
  if ("error" in access || (writing && !access.capabilities.canEdit)) throw unavailable()
  const { data, error } = await createSupabaseAdminClient({ actorId: ctx.user.id, requestTimeoutMs: 10000 }).rpc(
    "manage_funding_application_saved_file", {
      p_action: action, p_org: organizationId, p_actor: ctx.user.id, p_resource: resourceId, p_revision: resourceRevision,
      p_canvas: ctx.canvasId, p_match: input.matchId, p_file: ref?.fileId ?? null, p_version: ref?.versionId ?? null, p_after: after ?? null,
    })
  if (error) throw unavailable()
  return data
}

export async function listApplicationFiles(value: unknown, action: "list" | "choices") {
  const input = page.parse(value)
  return z.strictObject({ files: z.array(file).max(10), after: z.uuid().nullable() })
    .parse(await command(input, action, undefined, input.after))
}

export async function changeApplicationFile(value: unknown, action: "attach" | "remove") {
  const input = selected.parse(value)
  const result = await command(input, action, input)
  if (action === "remove") return z.strictObject({ removed: z.literal(true) }).parse(result)
  return file.extend({ fileId: z.literal(input.fileId), versionId: z.literal(input.versionId) }).parse(result)
}

export async function downloadApplicationFile(value: unknown) {
  const input = selected.parse(value)
  const check = async () => file.extend({ fileId: z.literal(input.fileId), versionId: z.literal(input.versionId) })
    .parse(await command(input, "open", input))
  const pinned = await check()
  const { openSavedDocumentPdfVersion, openSavedDocumentPptxVersion } = await import("@/features/workspace-ai/managed-document-actions")
  const open = pinned.format === "pdf" ? openSavedDocumentPdfVersion : openSavedDocumentPptxVersion
  const result = await open({ organizationId: input.target.organizationId, fileId: input.fileId, versionId: input.versionId })
  if ("error" in result || result.version.sha256 !== pinned.sha256 || (await check()).sha256 !== pinned.sha256) throw unavailable()
  return { bytes: result.bytes, filename: result.filename, contentType: result.version.contentType }
}
