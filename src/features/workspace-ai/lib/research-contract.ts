import { validateResearchRelationships } from "./research-relationships"
import { validateResearchForms } from "./research-form"
import { validateResearchDataViews } from "./research-data-view"
import { validateResearchResponse } from "./research-response"
import { materializeFormPatch, materializeFormContentPatch, type ResearchFormSource } from "./research-form-edits"
import { generatedResearchSchema, researchResultSchema, type KnowledgeRecord, type ResearchResult, type ResearchSource, type ResearchTarget } from "../research-types"
import { formSourceSchema, formSourceContentSchema, formSourceCommandSchema } from "@/features/organization-forms"
import { generatedResearchFormResponseSchema, researchFormResultSchema, researchFormProposalSchema, researchFormTargetSchema, researchDependenciesSchema, researchSourceSchema, type ResearchFormTarget, type ResearchDependencies, type ResearchFormResult } from "../research-types"

export function searchKnowledge(records: KnowledgeRecord[], query: string, limit = 8) {
  const terms = [...new Set(query.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean))].slice(0, 12)
  return records.map(record => {
    const title = record.title.toLocaleLowerCase(), text = (record.searchContent ?? record.content).toLocaleLowerCase()
    const rankingTerms = record.rankingTerms?.toLocaleLowerCase()
    const score = terms.reduce((sum, term) => sum + (title.includes(term) ? 8 : 0)
      + (text.includes(term) || rankingTerms?.includes(term) ? 1 : 0), 0)
    const offset = Math.max(0, Math.min(...terms.map(term => text.indexOf(term)).filter(index => index >= 0)) - 80)
    return { ...record, content: (record.searchContent ?? record.content).slice(Number.isFinite(offset) ? offset : 0, (Number.isFinite(offset) ? offset : 0) + 480), score }
  }).filter(record => record.score > 0).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, limit)
}
export function bindResearch(text: string, sources: ResearchSource[], target: ResearchTarget, runId: string, referenceDecisions: ReadonlyMap<string, ReadonlyArray<{ id: string; label: string }>> = new Map(), referenceForms: ReadonlyMap<string, ResearchFormSource> = new Map()): ResearchResult {
  const result = generatedResearchSchema.parse(JSON.parse(text))
  validateResearchResponse(result)
  // Unadded continuation drafts retain reviewed edits even when this turn changes another item.
  if (result.responseKind !== "answer" && result.responseKind !== "clarify" && target.plan) {
    for (const [id, form] of referenceForms) {
      if (!form.before || JSON.stringify(form.before) === JSON.stringify(form.definition) ||
          result.formEdits?.some(edit => edit.referenceId === id) || result.removeReferences.includes(id)) continue
      if (!result.items.some(item => item.kind === "reference" && item.referenceId === id)) {
        let key = "retained_form"
        while (result.items.some(item => item.key === key)) key += "_"
        result.items.push({ key, kind: "reference", referenceId: id, title: sources.find(source => source.id === id)?.title ?? "Form", description: "", evidenceIds: [id], dependsOn: [] })
      }
      result.formEdits = [...(result.formEdits ?? []), { referenceId: id, expectedRevision: form.expectedRevision, updates: [], additions: [], removals: [], order: null }]
    }
  }
  const noteEdits = result.noteEdits ?? []
  const formEdits = (result.formEdits ?? []).map(edit => {
    const source = referenceForms.get(edit.referenceId)
    const item = result.items.find(item => item.kind === "reference" && item.referenceId === edit.referenceId)
    if (!target.plan || result.responseKind === "answer" || result.responseKind === "clarify" || !source || !item ||
        !sources.some(value => value.kind === "workspace" && value.id === edit.referenceId && value.revision === String(edit.expectedRevision)))
      throw new Error("Form edits require a complete, editable member of the selected plan.")
    if (item.dependsOn.length || result.decisions.some(decision => decision.itemKey === item.key))
      throw new Error("Review form questions separately from relationship changes.")
    return materializeFormPatch(edit, source)
  })
  if (noteEdits.length && (result.responseKind === "answer" || result.responseKind === "clarify" || !target.plan))
    throw new Error("Note edits require an existing plan proposal.")
  if (new Set(noteEdits.map(edit => edit.referenceId)).size !== noteEdits.length)
    throw new Error("A note can only be edited once per proposal.")
  for (const edit of noteEdits) {
    const item = result.items.find(item => item.kind === "reference" && item.referenceId === edit.referenceId)
    const source = sources.find(source => source.kind === "workspace" && source.id === edit.referenceId)
    if (!item || !source || source.revision !== String(edit.expectedRevision))
      throw new Error("Note edit source changed. Reopen the current plan.")
    if (item.dependsOn.length || result.decisions.some(decision => decision.itemKey === item.key))
      throw new Error("Review note content separately from its relationship changes.")
  }
  validateResearchForms(result.items)
  validateResearchDataViews(result.items)
  const keys = new Set(result.items.map(item => item.key)), evidence = new Set(sources.map(source => source.id))
  if (result.answerEvidenceIds?.some(id => !evidence.has(id))) throw new Error("Reply cites an unavailable source.")
  if (keys.size !== result.items.length) throw new Error("Research contains duplicate items.")
  const references=result.items.flatMap(item=>item.referenceId?[item.referenceId]:[])
  if(new Set(references).size!==references.length)throw new Error("Research repeats a workspace reference.")
  if (new Set(result.removeReferences).size !== result.removeReferences.length) throw new Error("Research repeats a removal.")
  if (result.removeReferences.length && !target.plan) throw new Error("Only an existing plan can remove members.")
  if (result.removeReferences.some(id => references.includes(id))) throw new Error("Research cannot retain and remove the same item.")
  if (result.removeReferences.some(id => !sources.some(source => source.kind === "workspace" && source.id === id))) throw new Error("Research removes an unavailable workspace reference.")
  for (const item of result.items) {
    if (item.evidenceIds.some(id => !evidence.has(id))) throw new Error("Research cites an unavailable source.")
    if (item.kind === "reference" && (!item.referenceId || !sources.some(source => source.kind === "workspace" && source.id === item.referenceId))) throw new Error("Research references an unavailable workspace record.")
    if (item.kind !== "reference" && item.referenceId !== null) throw new Error("Unexpected reference.")
  }
  const decisionKeys = new Set(result.decisions.map(decision => decision.itemKey))
  if (decisionKeys.size !== result.decisions.length) throw new Error("Research repeats a decision.")
  if (result.items.some(item => item.kind === "decision" && !decisionKeys.has(item.key))) throw new Error("Each decision requires declared outcomes.")
  for (const decision of result.decisions) {
    const item = result.items.find(item => item.key === decision.itemKey)
    if (!item) throw new Error("Decision references an unavailable item.")
    if (item.kind === "decision" && decision.outcomes.length > 6) throw new Error("New decisions support up to six outcomes.")
    if (item.kind !== "decision") {
      const outcomes = item.kind === "reference" && item.referenceId ? referenceDecisions.get(item.referenceId) : undefined
      if (!outcomes || outcomes.length !== decision.outcomes.length || outcomes.some(outcome => !decision.outcomes.some(value => value.key === outcome.id && value.label === outcome.label)))
        throw new Error("Existing decision outcomes cannot be changed.")
    }
    if (new Set(decision.outcomes.map(outcome => outcome.key)).size !== decision.outcomes.length || new Set(decision.outcomes.map(outcome => outcome.label.toLocaleLowerCase())).size !== decision.outcomes.length) throw new Error("Decision outcomes must be distinct.")
  }
  validateResearchRelationships(result)
  const used = new Set([...(result.answerEvidenceIds ?? []), ...result.removeReferences, ...result.items.flatMap(item => [...item.evidenceIds, ...(item.referenceId ? [item.referenceId] : [])])])
  return researchResultSchema.parse({ ...result, ...(result.formEdits != null ? { formEdits } : {}), target, runId, sources: sources.filter(source => used.has(source.id)) })
}

/** Pure binding, not authorization or dispatch. The caller supplies freshly
 * authorized context/evidence and persists the result before review/Apply.
 * Reads and Apply must recheck current rights, including all retained evidence. */
export function bindResearchFormResponse(input: unknown, binding: {
  target: ResearchFormTarget; runId: string; sources: ResearchSource[]; dependencies: ResearchDependencies;
  source?: unknown; createFormId?: string;
}): ResearchFormResult {
  const response = generatedResearchFormResponseSchema.parse(input)
  const target = researchFormTargetSchema.parse(binding.target)
  const dependencies = researchDependenciesSchema.parse(binding.dependencies)
  const sources = binding.sources.map(source => researchSourceSchema.parse(source))
  if (new Set(sources.map(source => source.id)).size !== sources.length ||
      response.evidenceIds.some(id => !sources.some(source => source.id === id))) throw new Error("Form response cites unavailable evidence")
  const source = target.mode === "edit_form" ? formSourceSchema.parse(binding.source) : null
  if (source && target.mode === "edit_form" && (source.formId !== target.source.id || source.revision !== target.sourceRevision))
    throw new Error("Form source changed")
  const base = { ...response, schemaVersion: 2, runId: binding.runId, target, dependencies,
    sources: sources.filter(source => response.evidenceIds.includes(source.id)) }
  if (response.responseKind !== "proposal") return researchFormResultSchema.parse(base)
  // An observation remains private even if the model omits its citation.
  if (dependencies.googleMail || sources.some(source => source.kind === "gmail"))
    throw new Error("Personal mail permits private replies only")
  if ((target.mode === "edit_form") !== ("patch" in response)) throw new Error("Form edits require explicit patches; creation requires content")
  const before = source ? formSourceContentSchema.parse({ title: source.title, description: source.description, definition: source.definition }) : null
  const proposal = researchFormProposalSchema.parse({ ...base, operationId: binding.runId,
    formId: source?.formId ?? binding.createFormId,
    before, patch: "patch" in response ? response.patch : null,
    content: "patch" in response ? materializeFormContentPatch(response.patch, before) : response.content,
  })
  researchFormCommand(proposal)
  return proposal
}

/** Construct the SAME canonical command from a persisted, reviewed proposal.
 * This never dispatches or substitutes for current source/evidence authorization.
 * Reply-only turns have no command; retries retain IDs and the exact payload. */
export function researchFormCommand(input: unknown) {
  const proposal = researchFormProposalSchema.parse(input)
  if (proposal.dependencies.googleMail || proposal.sources.some(source => source.kind === "gmail"))
    throw new Error("Personal mail permits private replies only")
  if (proposal.evidenceIds.some(id => !proposal.sources.some(source => source.id === id)))
    throw new Error("Form response cites unavailable evidence")
  validateResearchForms([{ kind: "form", form: proposal.content.definition }])
  if (proposal.before && JSON.stringify(materializeFormContentPatch(proposal.patch, proposal.before)) !== JSON.stringify(proposal.content))
    throw new Error("Form content must match the reviewed explicit patch")
  return formSourceCommandSchema.parse(proposal.target.mode === "create_form"
    ? { schemaVersion: 1, action: "create_form_source", organizationId: proposal.target.organizationId,
      formId: proposal.formId, operationId: proposal.operationId, content: proposal.content,
      ...(proposal.target.canvasId === null ? {} : { originCanvasId: proposal.target.canvasId }) }
    : { action: "save_form_source", organizationId: proposal.target.organizationId, formId: proposal.formId,
      operationId: proposal.operationId, expectedRevision: proposal.target.sourceRevision, content: proposal.content })
}
