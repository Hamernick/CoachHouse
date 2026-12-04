import type { AiDocumentTarget } from "../../../src/features/workspace-ai/types"
import type { quoteDocumentAssistance as Quote, readDocumentAssistance as Read } from "../../../src/features/workspace-ai/actions"
import type { saveRoadmapSectionAction as Save } from "../../../src/actions/roadmap"

async function request(path: string, body?: unknown) {
  const response = await fetch(`/__fixture/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}
export const openWorkspaceWorksheetCitation = (input: unknown) => request("worksheet-report-row", input)
export const readChatWorksheetVariance = (target: unknown, id: string) => request("worksheet-report", { target, id })
export const exportChatWorksheetVariance = (target: unknown, id: string) => request("worksheet-report-csv", { target, id })
export const quoteDocumentAssistance: typeof Quote = (target: AiDocumentTarget) => request("quote", target)
export const readDocumentAssistance: typeof Read = (id, target) => request("read", { id, target })
export const stopDocumentAssistance = (id: string) => request("stop", { id })
export const saveRoadmapSectionAction: typeof Save = input => request("save", input)
export const readFixture = () => request("state")
export const readManagedDocument = (scope: unknown) => request("managed-document-read", scope)
export const saveManagedDocument = (scope: unknown, edit?: unknown) => request("managed-document-save", edit ? { scope, edit } : scope)
export const listSavedDocumentPdfVersions = (input: unknown) => request("managed-version-list-pdf", input)
export const openSavedDocumentPdfVersion = (input: unknown) => request("managed-version-open-pdf", input)
export const saveManagedDocumentPdfVersion = (input: unknown) => request("managed-version-save-pdf", input)
export const listSavedDocumentPptxVersions = (input: unknown) => request("managed-version-list-pptx", input)
export const openSavedDocumentPptxVersion = (input: unknown) => request("managed-version-open-pptx", input)
export const saveManagedDocumentPptxVersion = (input: unknown) => request("managed-version-save-pptx", input)
export async function exportManagedDocument(scope: unknown, format?: "html" | "pdf" | "pptx", expectedSourceRevision?: string) {
  if (!format || format === "html") return request("managed-document-export", scope)
  const result = await request("managed-document-export", { scope, format, expectedSourceRevision })
  return "bytes" in result ? { ...result, bytes: Uint8Array.from(result.bytes) } : result
}

// Next navigation and uploads are intentionally unavailable in this isolated runtime.
export const usePathname = () => "/workspace"
export const useRouter = () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, back: () => undefined, prefetch: async () => undefined })
export const useSearchParams = () => new URLSearchParams(location.search)
export const useParams = () => ({})
export const validateOrgMediaFile = () => "Uploads are unavailable in this fixture."
export const uploadOrgMedia = async () => { throw new Error("Uploads are unavailable in this fixture.") }

export const quoteSelectionAssistance = () => request("quote-selection")

// Deterministic revision fixture; other routes keep research unavailable.
export const quoteWorkspaceResearch = async (target?: unknown, publicResearch?: unknown) => {
  const query = new URLSearchParams(location.search)
  if (query.has("staging-quote") || location.pathname === "/work-item-demo/work-item-demo.html")
    return request("quote", { target, publicResearch })
  return query.has("revisions") || query.has("context") ? {maximumCredits:10,tariffVersion:"fixture-v1"} : { error: "Research is unavailable in this fixture." }
}
export const getWorkspaceResearch = async (id: string, target: unknown, includeDraft?: boolean) => request("revision-read", {id,target,includeDraft})
export const listWorkspaceResearch = async (target: unknown) => request("revision-history", {target})
export const stopWorkspaceResearch = async (id: string, target: unknown, partial?: { text: string; proof: string }) =>
  new URLSearchParams(location.search).get("chat") === "managed" ? request("managed-stop", { id, target, partial })
    : {error:"Stopping is unavailable in this deterministic fixture."}
export const objectivePlanningAccessAction = async () => ({isOrganizationOwner:true})

export const accessWorkspaceResearchDraft = (id: string, target: unknown, input?: unknown) => request("research-draft", {id,target,input})

export const getWorkspaceConversation = (target: unknown, rootId: string | null, beforeTurn?: number, beforeChat?: unknown) =>
  request("conversation", { target, rootId, beforeTurn, beforeChat })

export const updateWorkspaceConversation = (target: unknown, change: unknown) => request("conversation-update", {target,change})

export const prepareWorkspaceConversationTurn = (target: unknown, parentRunId: string) => request("conversation-prepare", {target,parentRunId})
export const readManagedWorkspaceQuestion = (input: unknown) => request("managed-question-read", input)
export const saveManagedWorkspaceQuestionDraft = (input: unknown) => request("managed-question-draft", input)
export const cancelManagedWorkspaceQuestion = (input: unknown) => request("managed-question-cancel", input)
