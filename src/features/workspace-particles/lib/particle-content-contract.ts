import { z } from "zod"
import { formSourceCommandSchema, formSourceLifecycleCommands } from "@/features/organization-forms"
import { dataViewCommandSchema } from "@/features/workspace-data-views"
import type { ParticleGraph, ParticleResult } from "../types"
import type { CanvasParticleKind, ParticleBody } from "./canvas-particle-kinds"
import { noteSourceCommandSchema } from "./note-source"
import { particleContentFields } from "./particle-content-fields"
import { graphContentPreset, readParticleContent } from "./particle-content-operations"

const sourceCommands = {
  form: {
    owner: "workspace_form",
    schemas: formSourceLifecycleCommands.filter(({ shape }) =>
      ["create_form_source", "read_form_source", "save_form_source"].includes(shape.action.value)),
  },
  notes: {
    owner: "organization_note",
    schemas: noteSourceCommandSchema.options.filter(({ shape }) => shape.action.value !== "list"),
  },
  data_view: {
    owner: "workspace_data_view",
    schemas: dataViewCommandSchema.options.filter(({ shape }) =>
      ["create_view", "read", "edit_cell", "save_view", "write_budget_grid"].includes(shape.action.value)),
  },
} as const

const jsonSchemas = new WeakMap<z.ZodType, z.core.JSONSchema.JSONSchema>()
function inputSchema(schema: z.ZodType) {
  const cached = jsonSchemas.get(schema)
  if (cached) return cached
  const json = z.toJSONSchema(schema, { io: "input" })
  jsonSchemas.set(schema, json)
  return json
}

const sourceIdentityFields = ["organizationId", "noteId", "viewId", "formId", "versionId"] as const

function describeSourceOperation(owner: string, action: string, schema: z.ZodType) {
  const writerSchema = inputSchema(schema)
  const create = action === "create" || action === "create_view" || action === "create_form_source"
  if (create) return { action, inputSchema: writerSchema, placementInputSchema: null, boundFields: [], requiresSourceAccess: true }
  const excluded = new Set<string>(sourceIdentityFields)
  const placementInputSchema = {
    ...writerSchema,
    properties: Object.fromEntries(Object.entries(writerSchema.properties ?? {}).filter(([field]) => !excluded.has(field))),
    required: writerSchema.required?.filter(field => !excluded.has(field)),
  }
  const idField = owner === "workspace_form" ? "formId" : owner === "organization_note" ? "noteId" : "viewId"
  return { action, inputSchema: writerSchema, placementInputSchema,
    boundFields: ["organizationId", idField], requiresSourceAccess: true }
}

/** Public commands for independently owned content. A placement only refers to
 * that content. The source writer authorizes the concrete record on every call.
 * Form creation binds the form ID in the authenticated workspace adapter. */
export function describeParticleContent(kind: CanvasParticleKind, body: ParticleBody) {
  if (kind === "email") {
    return { scope: "existing_editor" as const, owner: "roadmap", actions: ["read"], createSchema: null, updateSchema: null, sourceOperations: [] }
  }
  if (body !== "workspace-particle") {
    return { scope: "existing_editor" as const, owner: body, actions: [], createSchema: null, updateSchema: null, sourceOperations: [] }
  }

  const schema = particleContentFields(kind)
  const patch = schema ? inputSchema(schema) : null
  const creatable = Boolean(graphContentPreset(kind))
  const source = Object.hasOwn(sourceCommands, kind) ? sourceCommands[kind as keyof typeof sourceCommands] : null
  return {
    scope: source ? "source" as const : "graph" as const,
    owner: source?.owner ?? body,
    sourceBinding: source ? { owner: source.owner, required: true } : null,
    actions: ["read", ...(patch ? ["update"] : []), ...(creatable ? ["create"] : [])],
    createSchema: creatable ? patch : null,
    updateSchema: patch,
    sourceOperations: source ? source.schemas.map(schema =>
      describeSourceOperation(source.owner, schema.shape.action.value, schema)) : [],
  }
}

type SourceCommand =
  | { owner: "workspace_form"; command: z.infer<typeof formSourceCommandSchema> }
  | { owner: "organization_note"; command: z.infer<typeof noteSourceCommandSchema> }
  | { owner: "workspace_data_view"; command: z.infer<typeof dataViewCommandSchema> }

/** Resolve one existing placement to its source writer's validated command.
 * The current actor's projection supplies identity. The caller supplies its
 * observed source revision for writes, independently of the placement revision. */
export function preparePlacedParticleSourceCommand(
  graph: ParticleGraph, placementId: string, input: unknown,
): ParticleResult<SourceCommand> {
  const placement = readParticleContent(graph, placementId)
  const particle = placement?.particle
  if (!particle) return { ok: false, code: "unavailable", error: "Placement unavailable." }
  const widget = particle.type === "activity" ? particle.data.widget : undefined
  const request = z.record(z.string(), z.unknown()).safeParse(input)
  const invalid = { ok: false, code: "invalid", error: "Invalid source command." } as const
  if (!request.success) return invalid
  const fields = request.data
  // Caller-controlled identity may never select another source or workspace.
  if (sourceIdentityFields.some(key => Object.hasOwn(fields, key))) return invalid
  const organizationId = graph.workspaceId

  if (widget?.kind === "notes" && widget.source.kind === "organization_note" && widget.source.organizationId === organizationId) {
    if (fields.action !== "read" && fields.action !== "save") return invalid
    const parsed = noteSourceCommandSchema.safeParse({ ...fields, organizationId, noteId: widget.source.noteId })
    return parsed.success ? { ok: true, value: { owner: "organization_note", command: parsed.data } } : invalid
  }
  if (widget?.kind === "form" && widget.source?.organizationId === organizationId) {
    if (fields.action !== "read_form_source" && fields.action !== "save_form_source") return invalid
    const parsed = formSourceCommandSchema.safeParse({ ...fields, organizationId, formId: widget.source.id })
    return parsed.success ? { ok: true, value: { owner: "workspace_form", command: parsed.data } } : invalid
  }
  if (widget?.kind === "data_view") {
    const supported = sourceCommands.data_view.schemas.some(schema => schema.shape.action.value === fields.action)
    if (!supported || fields.action === "create_view") return invalid
    const parsed = dataViewCommandSchema.safeParse({ ...fields, organizationId, viewId: widget.viewId })
    return parsed.success ? { ok: true, value: { owner: "workspace_data_view", command: parsed.data } } : invalid
  }
  return { ok: false, code: "unsupported", error: "This placement uses its existing source editor." }
}
