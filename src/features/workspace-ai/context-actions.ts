"use server"
import { z } from "zod"
import { newObjectiveTargetSchema, type NewObjectiveTarget } from "./research-types"
import { loadResearchContext } from "./server/research-context"
import { managedChatRequestDeployment } from "./server/managed-chat-session"
import { worksheetGrantReady } from "./server/managed-worksheet-request"
import { worksheetReportSources } from "./server/placed-worksheet-report"
import { listComposerContext, revalidateComposerContext, resolveComposerContextLabels } from "./server/composer-context"
import { composerContextReferencesSchema, type ComposerContextReference } from "@/lib/workspace/composer-context"
import { knowledgeLoader } from "./server/knowledge-records"
import { searchUploadedDocumentKnowledge } from "./server/knowledge-document-search"
import { createKnowledgeFreshness } from "./server/knowledge-freshness"

export async function listWorkspaceComposerContext(target: NewObjectiveTarget, query: string) {
  const scope = newObjectiveTargetSchema.parse(target)
  const search = z.string().max(160).parse(query)
  const context = await loadResearchContext(scope, false, { includeDataViewSources: false })
  return listComposerContext(context, search)
}

export async function revalidateWorkspaceComposerContext(target: NewObjectiveTarget, references: ComposerContextReference[]) {
  const scope = newObjectiveTargetSchema.parse(target)
  const refs = composerContextReferencesSchema.parse(references)
  const context = await loadResearchContext(scope, false, { includeDataViewSources: false })
  return revalidateComposerContext(context, refs)
}

export async function restoreWorkspaceComposerSources(target: NewObjectiveTarget, references: ComposerContextReference[], nativeDocumentsOnly = false) {
  const context = await loadResearchContext(newObjectiveTargetSchema.parse(target), false, { includeDataViewSources: false })
  return resolveComposerContextLabels(context, composerContextReferencesSchema.parse(references), nativeDocumentsOnly === true)
}

export async function searchWorkspaceComposerFileContents(target: NewObjectiveTarget, query: string): Promise<ComposerContextReference[]> {
  const search = z.string().trim().min(3).max(160).parse(query)
  const context = await loadResearchContext(newObjectiveTargetSchema.parse(target), false, { includeDataViewSources: false })
  const signal = AbortSignal.timeout(6000)
  const records = await knowledgeLoader(context)("document", "")
  const hits = await searchUploadedDocumentKnowledge(context, records, search, createKnowledgeFreshness(context, signal), signal)
  return [...new Map(hits.map(({ record }) => [record.id, { id: record.id, revision: record.revision }])).values()]
}

export async function listWorksheetReportSources(target: NewObjectiveTarget, query: string, selected?: ComposerContextReference) {
  const context = await loadResearchContext(newObjectiveTargetSchema.parse(target), false, {includeDataViewSources:false})
  const deployment = await managedChatRequestDeployment(undefined,false,true)
  if (!deployment.worksheet || !await worksheetGrantReady(context,deployment.configuration)) return {items:[],unavailable:[]}
  return {items:await worksheetReportSources(context,z.string().max(120).parse(query),selected && composerContextReferencesSchema.parse([selected])[0]),unavailable:[]}
}
