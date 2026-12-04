import { worksheetVarianceReportSchema } from "@/lib/workspace/worksheet-variance-report"
import { researchGoogleMailDependencySchema } from "./lib/research-google-mail-contract"
import { researchPublicBriefSchema } from "./lib/research-public-brief"
import { z } from "zod"
import { tableAnalysisRequestSchema, tableAnalysisDependencySchema } from "@/lib/workspace/table-analysis-schema"
import { personalMemoryDependencySchema, organizationMemoryDependencySchema } from "./lib/personal-memory"
import { managedWorksheetSelectionSchema } from "@/lib/workspace/managed-worksheet-selection"
import { composerContextReferencesSchema } from "@/lib/workspace/composer-context"
import { NATIVE_DOCUMENT_READER_CHARACTERS, knowledgeEvidenceSchema, researchSourceSchema } from "@/lib/workspace/research-source-schema"
import { knowledgePersonFieldSchema, knowledgePersonFieldsSchema, type KnowledgePersonData, type KnowledgePersonField } from "./lib/knowledge-person-fields"
import type { KnowledgeAvailability } from "./lib/knowledge-availability"
import { formDefinitionSchema, formSourceContentSchema, formSourceReferenceSchema, formSourceRevisionSchema } from "@/features/organization-forms"
import { providerResearchFormSchema } from "./lib/research-form"
import { researchFormPatchesSchema, researchFormEditsSchema, researchFormContentPatchSchema } from "./lib/research-form-edits"
import { researchDataViewSchema, researchOutputBindingsSchema } from "./lib/research-data-view"

export const knowledgeKindSchema = z.enum(["organization", "person", "document", "calendar", "particle", "opportunity"])
export const existingResearchTargetSchema = z.strictObject({ organizationId: z.uuid(), objectiveId: z.uuid(), revision: z.number().int().nonnegative(),
  plan: z.strictObject({ id: z.uuid(), revision: z.number().int().nonnegative() }).optional(),
  proposalId: z.uuid().optional(),
  mode: z.never().optional(),
})
export const newObjectiveTargetSchema = z.strictObject({
  mode: z.literal("new_objective"), organizationId: z.uuid(), canvasId: z.uuid().nullable(),
  revision: z.number().int().nonnegative(), objectiveId: z.never().optional(), plan: z.never().optional(), proposalId: z.never().optional(),
})
export const researchTargetSchema = z.union([existingResearchTargetSchema, newObjectiveTargetSchema])
export type ExistingResearchTarget = z.infer<typeof existingResearchTargetSchema>
export type NewObjectiveTarget = z.infer<typeof newObjectiveTargetSchema>
const researchRequestBaseSchema = z.strictObject({ worksheetSelection: managedWorksheetSelectionSchema.optional(), id: z.uuid(), target: researchTargetSchema, prompt: z.string().trim().min(1).max(2000), tariffVersion: z.string().min(1).max(80), embeddingApproval: z.string().min(1).max(80).optional(), maximumCredits: z.number().int().positive().max(125), skill: z.enum(["research", "partnerships", "planning"]), publicResearch: researchPublicBriefSchema.optional(), context: composerContextReferencesSchema.optional(), parentRunId: z.uuid().optional() })
/** This discriminator is a quote agreement, never staging authorization.
 * The selected server deployment and SQL policy independently admit every turn. */
export const researchRequestSchema = researchRequestBaseSchema.extend({
  billingMode: z.literal("staging_allowance").optional(),
  maximumCredits: z.number().int().nonnegative().max(125),
}).refine(value => value.billingMode === "staging_allowance"
  ? value.maximumCredits === 0 && value.target.mode === "new_objective" && !value.publicResearch && !value.embeddingApproval
    && (value.context?.length ?? 0) <= 1 && (value.context ?? []).every(reference => reference.id.startsWith("document:"))
  : value.maximumCredits > 0, { path: ["maximumCredits"], message: "Approve the current chat allowance or credit quote." })
  .refine(value => !value.worksheetSelection || (value.billingMode === "staging_allowance" &&
    value.target.mode === "new_objective" && !value.parentRunId && !value.context?.length &&
    !value.publicResearch && !value.embeddingApproval), { message: "A worksheet lookup needs one selected source in a new managed chat." })
/** Structured questions carry presentation and answers, never action approval. */
const managedQuestionKeySchema = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/)
export const managedQuestionnaireSchema = z.strictObject({
  title: z.string().trim().min(1).max(240),
  items: z.array(z.strictObject({
    name: managedQuestionKeySchema, prompt: z.string().trim().min(1).max(300), description: z.string().max(300).nullable(),
    required: z.boolean(), multiple: z.boolean(),
    choices: z.array(z.strictObject({ value: managedQuestionKeySchema, label: z.string().trim().min(1).max(120), description: z.string().max(300).nullable() })).max(6),
    input: z.strictObject({ label: z.string().trim().min(1).max(120), placeholder: z.string().max(200) }).nullable(),
  }).superRefine((item, context) => {
    if ((!item.choices.length && !item.input) || new Set(item.choices.map(choice => choice.value)).size !== item.choices.length)
      context.addIssue({ code: "custom", message: "Questions need distinct choices or a freeform input." })
  })).min(1).max(5),
}).superRefine((value, context) => {
  if (new Set(value.items.map(item => item.name)).size !== value.items.length || new TextEncoder().encode(JSON.stringify(value)).byteLength > 16000)
    context.addIssue({ code: "custom", message: "Question identifiers or size are invalid." })
})
export const managedQuestionDraftSchema = z.array(z.strictObject({
  name: managedQuestionKeySchema, values: z.array(managedQuestionKeySchema).max(6), text: z.string().max(2000).nullable(), skipped: z.boolean(),
})).max(5).superRefine((draft, context) => {
  if (new Set(draft.map(answer => answer.name)).size !== draft.length || draft.reduce((total, answer) => total + (answer.text?.length ?? 0), 0) > 2000
    || draft.some(answer => new Set(answer.values).size !== answer.values.length))
    context.addIssue({ code: "custom", message: "Answers need distinct identifiers and at most 2000 text characters." })
})
/** Canonical order is stable across UI order, reload and JSONB key ordering.
 * Partial drafts may be incomplete; submitting requires an explicit disposition
 * for every item. Skipping is allowed only for optional questions. */
export function validateManagedQuestionDraft(questionnaire: unknown, draft: unknown, complete = false) {
  const definition = managedQuestionnaireSchema.parse(questionnaire), answers = managedQuestionDraftSchema.parse(draft)
  const items = new Map(definition.items.map(item => [item.name, item]))
  for (const answer of answers) {
    const item = items.get(answer.name)
    if (!item || answer.values.some(value => !item.choices.some(choice => choice.value === value))
      || (answer.text !== null && !item.input) || (!item.multiple && (answer.values.length > 1 || (answer.values.length > 0 && Boolean(answer.text))))
      || (answer.skipped && (item.required || answer.values.length > 0 || answer.text !== null)))
      throw new Error("The answer does not match the current question.")
  }
  return definition.items.flatMap(item => {
    const answer = answers.find(value => value.name === item.name)
    if (complete && (!answer || (!answer.skipped && !answer.values.length && !answer.text?.trim())))
      throw new Error("Answer each question or explicitly skip optional questions.")
    return answer ? [{ ...answer, values: item.choices.filter(choice => answer.values.includes(choice.value)).map(choice => choice.value) }] : []
  })
}

export const managedQuestionRevisionSchema = z.strictObject({
  questionId: z.uuid(), revision: z.number().int().positive().max(2147483647),
  draftRevision: z.number().int().nonnegative().max(2147483647), operationId: z.uuid(),
})
export const managedQuestionReadRequestSchema = z.strictObject({ id: z.uuid(), target: newObjectiveTargetSchema })
export const managedQuestionDraftRequestSchema = managedQuestionReadRequestSchema.extend({
  ...managedQuestionRevisionSchema.shape, draft: managedQuestionDraftSchema,
})
export const managedQuestionCancelRequestSchema = managedQuestionReadRequestSchema.extend(managedQuestionRevisionSchema.shape)
/** An answer resumes this admitted run. It never quotes/reserves a new turn. */
export const managedQuestionResponseRequestSchema = managedQuestionCancelRequestSchema.extend({
  kind: z.literal("managed_question_response"), mode: z.enum(["answer", "skip"]),
})
export type ManagedQuestionReadRequest = z.infer<typeof managedQuestionReadRequestSchema>
export type ManagedQuestionDraftRequest = z.infer<typeof managedQuestionDraftRequestSchema>
export type ManagedQuestionCancelRequest = z.infer<typeof managedQuestionCancelRequestSchema>
export type ManagedQuestionResponseRequest = z.infer<typeof managedQuestionResponseRequestSchema>
export type ResearchChatRequest = ResearchRequest | ManagedQuestionResponseRequest
export const managedQuestionProjectionSchema = z.strictObject({
  id: z.uuid(), revision: managedQuestionRevisionSchema.shape.revision, draftRevision: managedQuestionRevisionSchema.shape.draftRevision,
  state: z.enum(["pending", "submitting", "unknown", "answered", "skipped", "canceled"]),
  questionnaire: managedQuestionnaireSchema, draft: managedQuestionDraftSchema, canSubmit: z.boolean(), lastDraftOperationId: z.uuid().nullable(),
  receipt: z.strictObject({ operationId: z.uuid(), kind: z.enum(["answer", "skip"]), state: z.enum(["claimed", "accepted", "unknown"]) }).nullable(),
  cancellation: z.strictObject({ operationId: z.uuid(), state: z.literal("recorded") }).nullable(),
}).superRefine((question, context) => {
  try { validateManagedQuestionDraft(question.questionnaire, question.draft) }
  catch { context.addIssue({ code: "custom", message: "Question draft does not match its definition." }) }
  if (question.canSubmit && (question.state !== "pending" || question.receipt !== null || question.cancellation !== null))
    context.addIssue({ code: "custom", message: "The question cannot accept another response." })
})

export const knowledgePdfWindowSchema = z.strictObject({ id: z.string().regex(/^file:.+/).max(200), startPage: z.number().int().positive().max(2147483647) })
export const knowledgeSearchSchema = z.strictObject({ query: z.string().trim().min(1).max(160), kinds: z.array(knowledgeKindSchema).min(1).max(6),
  documentMode: z.enum(["keyword", "hybrid"]).nullable().optional(), uploadCursor: z.uuid().nullable().optional(), pdfWindow: knowledgePdfWindowSchema.nullable().optional() })
export const knowledgeProviderSearchSchema = knowledgeSearchSchema.extend({ documentMode: z.enum(["keyword", "hybrid"]).nullable(), uploadCursor: z.uuid().nullable(), pdfWindow: knowledgePdfWindowSchema.nullable() })
export const knowledgeDocumentRangeSchema = z.strictObject({ id: z.string().regex(/^(?:document|file):.+/).max(200),
  pdfStartPage: z.number().int().positive().max(2147483647).nullable().optional(),
  start: z.number().int().nonnegative().max(NATIVE_DOCUMENT_READER_CHARACTERS), end: z.number().int().positive().max(NATIVE_DOCUMENT_READER_CHARACTERS) })
  .refine(value => (!value.pdfStartPage || value.id.startsWith("file:")) && value.end > value.start && value.end - value.start <= 6000, "Choose a forward range of at most 6000 UTF-16 characters")
export const knowledgeReadSchema = z.strictObject({ ids: z.array(z.string().min(1).max(200)).min(1).max(4), personFields: knowledgePersonFieldsSchema.nullable().optional(), documentRanges: z.array(knowledgeDocumentRangeSchema).max(4).nullable().optional(), tableAnalysis: tableAnalysisRequestSchema.nullable().optional() })
// The model-facing strict tool declares every property; older callers may omit it safely.
export const knowledgeProviderReadSchema = knowledgeReadSchema.extend({ personFields: knowledgePersonFieldsSchema.nullable(), documentRanges: z.array(knowledgeDocumentRangeSchema.safeExtend({pdfStartPage:z.number().int().positive().max(2147483647).nullable()})).max(4).nullable(), tableAnalysis: tableAnalysisRequestSchema.safeExtend({compareToPeriod: tableAnalysisRequestSchema.shape.compareToPeriod.unwrap(), groupByColumn: tableAnalysisRequestSchema.shape.groupByColumn.unwrap()}).nullable() })
export { knowledgeEvidenceSchema, researchSourceSchema } from "@/lib/workspace/research-source-schema"
export type KnowledgeEvidence = z.infer<typeof knowledgeEvidenceSchema>
const researchKey = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/)
const removeReferencesSchema = z.array(z.string().regex(/^particle:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)).max(40)
const researchDecisionsSchema = z.array(z.strictObject({
  itemKey: researchKey,
  outcomes: z.array(z.strictObject({ key: z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/), label: z.string().trim().min(1).max(240), next: z.array(researchKey).max(12) })).min(2).max(12),
})).max(6)
const unfulfilledOutputsSchema = z.array(z.string().trim().min(1).max(300)).max(8)

export const researchNoteEditsSchema = z.array(z.strictObject({
  referenceId: z.string().regex(/^particle:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
  expectedRevision: z.number().int().nonnegative(), content: z.string().max(6000),
})).max(4)

export const generatedResearchSchema = z.strictObject({
  responseKind: z.enum(["proposal", "answer", "clarify"]).optional(),
  answerEvidenceIds: z.array(z.string().min(1).max(200)).max(8).optional(),
  title: z.string().min(1).max(240), summary: z.string().max(1500),
  questions: z.array(z.string().max(300)).max(5),
  // Optional only for historical results; new provider responses must declare this.
  unfulfilled: unfulfilledOutputsSchema.optional(),
  noteEdits: researchNoteEditsSchema.nullable().optional(),
  formEdits: researchFormPatchesSchema.nullable().optional(),
  decisions: researchDecisionsSchema,
  removeReferences: removeReferencesSchema,
  items: z.array(z.strictObject({ key: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/), title: z.string().min(1).max(240),
    kind: z.enum(["resource", "note", "event", "decision", "reference", "form", "data_view"]), description: z.string().max(1800),
    form: formDefinitionSchema.nullable().optional(),
    dataView: researchDataViewSchema.nullable().optional(),
    referenceId: z.string().max(200).nullable(), evidenceIds: z.array(z.string().max(200)).max(8),
    dependsOn: z.array(z.string().max(40)).max(8),
  })).max(12),
})
// The provider must report omitted outputs; an empty list is not proof of completeness.
export const providerResearchSchema = generatedResearchSchema.extend({ unfulfilled: unfulfilledOutputsSchema,
  items: z.array(generatedResearchSchema.shape.items.element.omit({ form: true, dataView: true }).extend({
    kind: z.enum(["resource", "note", "event", "decision", "reference"]),
  })).max(12),
})
export const providerFormResearchSchema = generatedResearchSchema.extend({ unfulfilled: unfulfilledOutputsSchema,
  items: z.array(generatedResearchSchema.shape.items.element.omit({ dataView: true }).extend({ form: providerResearchFormSchema.nullable(),
    kind: z.enum(["resource", "note", "event", "decision", "reference", "form"]),
  })).max(12),
})
export const providerDataViewResearchSchema = generatedResearchSchema.extend({ unfulfilled: unfulfilledOutputsSchema,
  items: z.array(generatedResearchSchema.shape.items.element.omit({ form: true }).extend({ dataView: researchDataViewSchema.nullable(),
    kind: z.enum(["resource", "note", "event", "decision", "reference", "data_view"]),
  })).max(12),
})
export const providerWorkingResearchSchema = generatedResearchSchema.extend({ unfulfilled: unfulfilledOutputsSchema,
  items: z.array(generatedResearchSchema.shape.items.element.extend({ form: providerResearchFormSchema.nullable(), dataView: researchDataViewSchema.nullable() })).max(12),
})

// Server-authored dependency metadata; never part of the model output schema.
export const researchDependenciesSchema = z.strictObject({
  version: z.literal(1),
  googleMail: researchGoogleMailDependencySchema.optional(),
  personalMemory: personalMemoryDependencySchema.optional(),
  organizationMemory: organizationMemoryDependencySchema.optional(),
  contextFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  contextParticleIds: z.array(z.string().min(10).max(125).startsWith("particle:")).max(256).refine(ids => new Set(ids).size === ids.length).optional(),
  nativeFileIds: z.array(z.uuid()).max(256).refine(ids => new Set(ids).size === ids.length).optional(),
  dataViews:z.array(z.strictObject({viewId:z.uuid(),fingerprint:z.string().regex(/^[a-f0-9]{64}$/)})).max(8).optional(),
  tableAnalyses: z.array(tableAnalysisDependencySchema).max(8).optional(),
  records: z.array(z.strictObject({
    id: z.string().min(1).max(200), kind: knowledgeKindSchema,
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    detailFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    pdfStartPage: z.number().int().positive().optional(),
    contactFields: z.array(z.strictObject({ field: knowledgePersonFieldSchema, fingerprint: z.string().regex(/^[a-f0-9]{64}$/) })).min(1).max(10).optional(),
  }).refine(record => !record.pdfStartPage || (record.id.startsWith("file:") && Boolean(record.detailFingerprint))).refine(record => !record.contactFields || (record.kind === "person" && new Set(record.contactFields.map(item => item.field)).size === record.contactFields.length))).max(256),
})
export type ResearchDependencies = z.infer<typeof researchDependenciesSchema>

/** Form-only v2 contract. Admission stays on researchTargetSchema until the
 * canonical source writer, SQL admission and application consumers are wired.
 * canvasId scopes the private chat; it is neither placement nor source authority. */
export const RESEARCH_FORM_CONTRACT_REVISION = 2 as const // Explicit edit patches; candidate 1 was never admitted.
const formResearchScope = { schemaVersion: z.literal(2), organizationId: z.uuid(), canvasId: z.uuid().nullable() }
export const researchFormCreateTargetSchema = z.strictObject({ ...formResearchScope, mode: z.literal("create_form") })
export const researchFormEditTargetSchema = z.strictObject({
  ...formResearchScope, mode: z.literal("edit_form"), source: formSourceReferenceSchema, sourceRevision: formSourceRevisionSchema,
}).refine(value => value.source.organizationId === value.organizationId, "Form scope mismatch")
export const researchFormTargetSchema = z.discriminatedUnion("mode", [researchFormCreateTargetSchema, researchFormEditTargetSchema])
export type ResearchFormTarget = z.infer<typeof researchFormTargetSchema>

const formResponseCopy = {
  title: z.string().trim().min(1).max(240), summary: z.string().trim().min(1).max(1500),
  evidenceIds: z.array(z.string().min(1).max(200)).max(8), unfulfilled: unfulfilledOutputsSchema,
}
/** Model output cannot supply scope, source/operation IDs, CAS or before data. */
export const generatedResearchFormResponseSchema = z.union([
  z.strictObject({ ...formResponseCopy, responseKind: z.literal("proposal"), content: formSourceContentSchema }),
  z.strictObject({ ...formResponseCopy, responseKind: z.literal("proposal"), patch: researchFormContentPatchSchema }),
  z.strictObject({ ...formResponseCopy, responseKind: z.literal("answer") }),
  z.strictObject({ ...formResponseCopy, responseKind: z.literal("clarify") }),
])
const formResultBinding = {
  schemaVersion: z.literal(2), runId: z.uuid(), target: researchFormTargetSchema,
  sources: z.array(researchSourceSchema).max(40), dependencies: researchDependenciesSchema,
}
/** Persist this binding in the existing run proposal before any Apply. One form
 * command per run: operationId is runId; a create formId is allocated once by the
 * server and retained here. Reload/retry must never regenerate that identity. */
export const researchFormProposalSchema = generatedResearchFormResponseSchema.options[0].extend({
  ...formResultBinding,
  operationId: z.uuid(), formId: z.uuid(), before: formSourceContentSchema.nullable(), patch: researchFormContentPatchSchema.nullable(),
}).refine(value => value.operationId === value.runId && (value.target.mode === "create_form"
  ? value.before === null && value.patch === null
  : value.formId === value.target.source.id && value.before !== null && value.patch !== null), "Invalid form proposal binding")
export const researchFormResultSchema = z.union([
  researchFormProposalSchema,
  generatedResearchFormResponseSchema.options[2].extend(formResultBinding),
  generatedResearchFormResponseSchema.options[3].extend(formResultBinding),
])
export type ResearchFormProposal = z.infer<typeof researchFormProposalSchema>
export type ResearchFormResult = z.infer<typeof researchFormResultSchema>
export const researchResultSchema = z.strictObject({ ...generatedResearchSchema.shape, formEdits: researchFormEditsSchema.nullable().optional(), decisions: researchDecisionsSchema.optional(), removeReferences: removeReferencesSchema.optional(), sources: z.array(researchSourceSchema).max(40), dependencies: researchDependenciesSchema.optional(), outputBindings: researchOutputBindingsSchema.optional(), target: researchTargetSchema, runId: z.uuid() })
export type ResearchTarget = z.infer<typeof researchTargetSchema>
export const researchHistorySchema = z.array(z.strictObject({
  id: z.uuid(), created_at: z.iso.datetime({ offset: true }),
  status: z.enum(["reserved", "running", "reconciling", "succeeded", "failed", "canceled"]),
})).max(12)
export type ResearchHistory = z.infer<typeof researchHistorySchema>
// Only the authenticated reader can attach a report to a stored result.
export const researchReadResultSchema = researchResultSchema.extend({ varianceReport: worksheetVarianceReportSchema.optional() })
export type ResearchResult = z.infer<typeof researchReadResultSchema>
export type ResearchRequest = z.infer<typeof researchRequestSchema>
export type KnowledgeKind = z.infer<typeof knowledgeKindSchema>
export type KnowledgeRecord = { sourceKind?: "native_document"; pdfText?: { startPage?: number; totalPages: number; pages: { page: number; start: number; end: number }[] }; fileText?: { byteHash: string; byteLength: number; textHash: string; totalCharacters: number }; nativeParagraphs?: { start: number; end: number }[]; excerptSourceLength?: number; nativeTextLength?: number; nativeTextHash?: string; excerptLocation?: { kind: "reader_text"; start: number; end: number }; nativeFileIds?: string[]; avatarSource?: string; personData?: KnowledgePersonData; contactFields?: KnowledgePersonField[]; availability?: KnowledgeAvailability; id: string; kind: KnowledgeKind; title: string; content: string; href: string; revision: string | null; contentAvailable: boolean; searchContent?: string; rankingTerms?: string; contentTruncated?: boolean; contentScope?: "document_body" | "text"; file?: ResearchSource["file"] }
export type ResearchSource = z.infer<typeof researchSourceSchema>
