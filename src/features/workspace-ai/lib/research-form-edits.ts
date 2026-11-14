import { z } from "zod"
import { formDefinitionSchema, formQuestionSchema, formSourceContentSchema, type FormDefinition } from "@/features/organization-forms"
import { providerResearchFormSchema } from "./research-form"

const referenceId = z.string().regex(/^particle:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
const expectedRevision = z.number().int().nonnegative()
const axis = z.strictObject({ id: z.uuid(), label: z.string().max(240) })
// Null and omitted fields retain their current values; neither means deletion.
const update = z.strictObject({
  id: z.uuid(), label: z.string().max(240).nullable().optional(), required: z.boolean().nullable().optional(),
  options: z.array(z.string().max(240)).max(50).nullable().optional(), allowOther: z.boolean().nullable().optional(),
  rows: z.array(axis).max(20).nullable().optional(), columns: z.array(axis).max(10).nullable().optional(),
  min: z.number().int().min(0).max(1).nullable().optional(), max: z.number().int().min(2).max(10).nullable().optional(),
  lowerLabel: z.string().max(120).nullable().optional(), upperLabel: z.string().max(120).nullable().optional(),
})
export const researchFormPatchSchema = z.strictObject({
  referenceId, expectedRevision, updates: z.array(update).max(50),
  additions: providerResearchFormSchema.shape.questions,
  removals: z.array(z.uuid()).max(50), order: z.array(z.uuid()).max(50).nullable(),
})
export const researchFormPatchesSchema = z.array(researchFormPatchSchema).max(1)
/** Standalone edits reuse the same explicit patch operations. Model output has
 * no source identity/revision. Omitted/null metadata and fields are preserved. */
export const researchFormContentPatchSchema = researchFormPatchSchema.omit({ referenceId: true, expectedRevision: true }).extend({
  title: formSourceContentSchema.shape.title.nullable().optional(),
  description: formSourceContentSchema.shape.description.nullable().optional(),
})
export const researchFormEditSchema = z.strictObject({
  referenceId, expectedRevision, before: formDefinitionSchema, definition: formDefinitionSchema,
})
export const researchFormEditsSchema = z.array(researchFormEditSchema).max(1)
export type ResearchFormEdit = z.infer<typeof researchFormEditSchema>
export type ResearchFormSource = { expectedRevision: number; definition: FormDefinition; before?: FormDefinition }
const unique = (ids: readonly string[]) => new Set(ids).size === ids.length

/** The server supplies the full source. Model output never supplies the before snapshot. */
export function materializeFormPatch(input: z.infer<typeof researchFormPatchSchema>, source: ResearchFormSource): ResearchFormEdit {
  const patch = researchFormPatchSchema.parse(input)
  const current = formDefinitionSchema.parse(source.definition)
  const before = formDefinitionSchema.parse(source.before ?? source.definition)
  if (patch.expectedRevision !== source.expectedRevision) throw new Error("This form changed. Reopen its current draft.")
  const definition = applyQuestionPatch(patch, current)
  const edit = researchFormEditSchema.parse({ referenceId: patch.referenceId, expectedRevision: patch.expectedRevision, before, definition })
  validateReviewedForm(edit)
  return edit
}

function applyQuestionPatch(patch: Pick<z.infer<typeof researchFormPatchSchema>, "updates" | "additions" | "removals" | "order">, current: FormDefinition): FormDefinition {
  const ids = new Set(current.questions.map(question => question.id))
  const updates = new Map(patch.updates.map(value => [value.id, value]))
  const removals = new Set(patch.removals)
  if (!unique(patch.updates.map(value => value.id)) || !unique(patch.removals) ||
      patch.updates.some(value => !ids.has(value.id) || removals.has(value.id)) || patch.removals.some(id => !ids.has(id)) ||
      patch.additions.some(value => ids.has(value.id)) || !unique(patch.additions.map(value => value.id)))
    throw new Error("Form changes must use distinct, existing question IDs and new IDs for additions.")
  let questions = [...current.questions.filter(question => !removals.has(question.id)).map(question => {
    const fields = updates.get(question.id)
    if (!fields) return question
    return formQuestionSchema.parse({ ...question, ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value != null)) })
  }), ...patch.additions]
  if (patch.order) {
    if (!unique(patch.order) || patch.order.length !== questions.length || patch.order.some(id => !questions.some(question => question.id === id)))
      throw new Error("Question order must contain every remaining question exactly once.")
    const byId = new Map(questions.map(question => [question.id, question]))
    questions = patch.order.map(id => byId.get(id)!)
  }
  return formDefinitionSchema.parse({ questions })
}

/** Full canonical save content is server-materialized, never model-replaced. */
export function materializeFormContentPatch(input: unknown, before: unknown) {
  const patch = researchFormContentPatchSchema.parse(input), source = formSourceContentSchema.parse(before)
  return formSourceContentSchema.parse({ title: patch.title ?? source.title, description: patch.description ?? source.description,
    definition: applyQuestionPatch(patch, source.definition) })
}

/** Rebase a saved, authorized human draft onto the current full source, never transcript guesses. */
export function rebaseResearchFormDraft(sources: Map<string, ResearchFormSource>, edits: ResearchFormEdit[]) {
  for (const edit of edits) {
    const source = sources.get(edit.referenceId)
    if (!source || source.expectedRevision !== edit.expectedRevision ||
        JSON.stringify(formDefinitionSchema.parse(source.before ?? source.definition)) !== JSON.stringify(edit.before))
      throw new Error("The form changed or is unavailable. Reopen its current draft.")
    validateReviewedForm(edit)
    sources.set(edit.referenceId, { expectedRevision: edit.expectedRevision, before: edit.before, definition: edit.definition })
  }
}

/** Existing identities retain their type. Type conversions belong in the source editor. */
export function validateReviewedForm(edit: ResearchFormEdit): void {
  researchFormEditSchema.parse(edit)
  if (edit.definition.questions.some(question => {
    const original = edit.before.questions.find(value => value.id === question.id)
    return original && original.type !== question.type
  })) throw new Error("Keep existing question types. Use the form editor for type conversions.")
}

export function mergeReviewedForms(original: ResearchFormEdit[] | null | undefined, edits: ResearchFormEdit[] | null | undefined) {
  if (edits == null) return original
  if (edits.length !== (original?.length ?? 0) || !unique(edits.map(edit => edit.referenceId)))
    throw new Error("Keep the proposed form identities and revisions.")
  return (original ?? []).map(source => {
    const edit = edits.find(value => value.referenceId === source.referenceId)
    if (!edit || edit.expectedRevision !== source.expectedRevision || JSON.stringify(edit.before) !== JSON.stringify(source.before))
      throw new Error("The original form snapshot cannot be changed. Reopen research.")
    validateReviewedForm(edit)
    return { ...source, definition: edit.definition }
  })
}
