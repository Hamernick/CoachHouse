"use server"
import { z } from "zod"
import { newObjectiveTargetSchema, type NewObjectiveTarget } from "./research-types"
import { loadResearchContext } from "./server/research-context"
import { listComposerContext, revalidateComposerContext, resolveComposerContextLabels } from "./server/composer-context"
import { composerContextReferencesSchema, type ComposerContextReference } from "@/lib/workspace/composer-context"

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

export async function restoreWorkspaceComposerSources(target: NewObjectiveTarget, references: ComposerContextReference[]) {
  const context = await loadResearchContext(newObjectiveTargetSchema.parse(target), false, { includeDataViewSources: false })
  return resolveComposerContextLabels(context, composerContextReferencesSchema.parse(references))
}
