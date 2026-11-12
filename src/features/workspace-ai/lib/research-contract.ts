import { validateResearchRelationships } from "./research-relationships"
import { validateResearchForms } from "./research-form"
import { validateResearchDataViews } from "./research-data-view"
import { validateResearchResponse } from "./research-response"
import { generatedResearchSchema, researchResultSchema, type KnowledgeRecord, type ResearchResult, type ResearchSource, type ResearchTarget } from "../research-types"

export function searchKnowledge(records: KnowledgeRecord[], query: string, limit = 8) {
  const terms = [...new Set(query.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean))].slice(0, 12)
  return records.map(record => {
    const title = record.title.toLocaleLowerCase(), text = (record.searchContent ?? record.content).toLocaleLowerCase()
    const score = terms.reduce((sum, term) => sum + (title.includes(term) ? 8 : 0) + (text.includes(term) ? 1 : 0), 0)
    const offset = Math.max(0, Math.min(...terms.map(term => text.indexOf(term)).filter(index => index >= 0)) - 80)
    return { ...record, content: (record.searchContent ?? record.content).slice(Number.isFinite(offset) ? offset : 0, (Number.isFinite(offset) ? offset : 0) + 480), score }
  }).filter(record => record.score > 0).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, limit)
}
export function bindResearch(text: string, sources: ResearchSource[], target: ResearchTarget, runId: string, referenceDecisions: ReadonlyMap<string, ReadonlyArray<{ id: string; label: string }>> = new Map()): ResearchResult {
  const result = generatedResearchSchema.parse(JSON.parse(text))
  validateResearchResponse(result)
  const noteEdits = result.noteEdits ?? []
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
  return researchResultSchema.parse({ ...result, target, runId, sources: sources.filter(source => used.has(source.id)) })
}
