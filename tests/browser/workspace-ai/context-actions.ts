import type { NewObjectiveTarget } from "../../../src/features/workspace-ai/research-types"
import type { ComposerContextReference } from "../../../src/lib/workspace/composer-context"
export async function revalidateWorkspaceComposerContext(target: NewObjectiveTarget, references: ComposerContextReference[]) {
  const response = await fetch("/__fixture/composer-context-check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target, references }) })
  if (!response.ok) throw new Error("Context unavailable")
  return response.json()
}
export async function listWorkspaceComposerContext(target: NewObjectiveTarget, query: string) {
  const response=await fetch("/__fixture/composer-context",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({target,query})})
  if(!response.ok)throw new Error("Context unavailable")
  return response.json()
}

export async function restoreWorkspaceComposerSources(target: NewObjectiveTarget, references: ComposerContextReference[], nativeDocumentsOnly = false) {
  const response = await fetch("/__fixture/composer-restore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target, references, ...(nativeDocumentsOnly ? {nativeDocumentsOnly} : {}) }) })
  if (!response.ok) throw new Error("Context unavailable")
  return response.json()
}

export async function searchWorkspaceComposerFileContents(target: NewObjectiveTarget, query: string) {
  const response = await fetch("/__fixture/composer-file-contents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target, query }) })
  if (!response.ok) throw new Error("File contents unavailable")
  return response.json()
}

export async function listWorksheetReportSources(target: NewObjectiveTarget, query:string, selected?: ComposerContextReference) {
  const response = await fetch("/__fixture/worksheet-report-sources",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({target,query,selected})})
  if (!response.ok) throw Error("Worksheet source unavailable")
  return response.json()
}
