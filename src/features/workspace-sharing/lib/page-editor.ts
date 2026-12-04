import { z } from "zod"
import { projectParticlePublicContent, type Particle } from "@/features/workspace-particles"
import { workspacePageSchema } from "./page-schema"
import { WORKSPACE_PAGE_PARTICLE_LIMIT } from "./page-draft"

export const pageEditorRequestSchema = z.strictObject({
  canvasId: z.uuid().nullable().optional(),
  workspaceId: z.uuid(), particleId: z.uuid(), pageId: z.uuid().optional(),
  initialParticleIds: z.array(z.uuid()).min(1).max(WORKSPACE_PAGE_PARTICLE_LIMIT).optional(),
})
export const pageSummarySchema = z.strictObject({
  id: z.uuid(), title: z.string().max(240), visibility: z.enum(["private", "public"]),
  particleIds: z.array(z.uuid()),
})
export const pageChoiceSchema = z.strictObject({ id: z.uuid(), title: z.string(), reason: z.string().nullable(), isForm: z.boolean().optional(), kind: z.string().optional(), summary: z.string().max(160).optional() })
export const pageEditorDataSchema = z.strictObject({
  canvasId: z.uuid().nullable().optional(),
  workspaceId: z.uuid(), publishingEnabled: z.boolean(), expirySupported: z.boolean().optional(), suggestedPageId: z.uuid(),
  organization: z.object({ name: z.string().min(1).max(240), primaryColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional(), logoFileId: z.uuid().optional() }).optional(),
  page: workspacePageSchema.nullable(), pages: z.array(pageSummarySchema), choices: z.array(pageChoiceSchema),
  initialParticleIds: z.array(z.uuid()).min(1).max(WORKSPACE_PAGE_PARTICLE_LIMIT),
})
export type PageEditorData = z.infer<typeof pageEditorDataSchema>
export type PageChoice = z.infer<typeof pageChoiceSchema>

/** Capability hints only. Review/commit still resolve saved canonical sources. */
export function pageChoice(particle: Particle): PageChoice {
  let reason: string | null = null
  const widget = particle.type === "activity" && !particle.data.source ? particle.data.widget : null
  const drive = widget?.kind === "document" && (widget.source?.kind === "drive" || widget.source?.kind === "roadmap_drive")
  const textDocument = widget?.kind === "document" && !widget.source && !!widget.fileId && ["txt", "md", "csv"].includes(widget.format ?? "")
  // A linked form is reviewed from its authorized source. Its board copy may
  // predate the current questions and cannot decide whether it can publish.
  const linkedForm = widget?.kind === "form" && widget.source?.organizationId === particle.workspaceId
  const projection = projectParticlePublicContent(particle)
  if (widget?.kind === "form" && widget.source && !linkedForm) {
    reason = "This form belongs to a different organization."
  } else if (!linkedForm && !drive && !textDocument && widget?.kind !== "image" && !projection.ok) {
    if (widget?.kind === "form") reason = projection.error
    else if (widget?.kind === "document") reason = "Share text, Markdown or CSV. Other files can be linked from Google Drive."
    else if (widget?.kind === "notes" && widget.source.kind === "module") reason = "Lesson notes are private. Use a standalone note to share selected text."
    else reason = "This Particle cannot be shared yet."
  }
  const summary = projection.ok ? projection.value.description?.trim().slice(0, 160) : undefined
  return { id: particle.id, title: particle.title, reason, kind: widget?.kind ?? particle.type,
    ...(summary && { summary }), ...(widget?.kind === "form" && { isForm: true }) }
}

