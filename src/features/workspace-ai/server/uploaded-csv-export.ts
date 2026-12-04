import "server-only"
import { z } from "zod"
import { PRIVATE_FILE_HEADERS } from "@/lib/organization/private-storage-response"
import { calculateCsvCategorySummary } from "@/features/workspace-data-views/lib/table-analysis"
import { serializeCsvCategorySummary } from "@/features/workspace-data-views/lib/table-csv"
import { readSubmittedFile } from "../lib/chat-prompt"
import { parseUploadedCsvBudgetReply } from "../lib/uploaded-csv-budget"
import { readUploadedBudgetReply } from "./private-chat-attachment"
import { loadResearchContext } from "./research-context"
import { readConversationTurn } from "./research-conversation"

export async function downloadPrivateChatCsvSummary(request: Request) {
  const unavailable = () => new Response(null, { status: 404, headers: PRIVATE_FILE_HEADERS })
  try {
    const params = new URL(request.url).searchParams
    const runId = z.uuid().parse(params.get("runId"))
    const organizationId = z.uuid().parse(params.get("organizationId"))
    const canvasId = z.uuid().nullable().parse(params.get("canvasId"))
    const context = await loadResearchContext({ mode: "new_objective", revision: 0, organizationId, canvasId }, false, { includeDataViewSources: false })
    const { raw, snapshot } = await readConversationTurn(context, runId)
    if (raw.target.mode !== "new_objective" || raw.target.runtime !== "managed_chat" || !raw.target.conversation ||
        !raw.prompt || snapshot.status !== "succeeded" || snapshot.result?.responseKind !== "answer") return unavailable()
    const file = readSubmittedFile(raw.prompt)
    const saved = snapshot.result.summary
    const receipt = parseUploadedCsvBudgetReply(saved)
    if (!file || !receipt || !("report" in receipt)) return unavailable()
    const current = await readUploadedBudgetReply({
      root: raw.target.conversation.id, actorId: context.user.id, reference: receipt.reference, question: file.message,
    }, context, runId, raw.prompt)
    if (current !== saved) return unavailable()

    const summary = calculateCsvCategorySummary(file.attachedText.content)
    const csv = serializeCsvCategorySummary(summary)
    const name = file.attachedText.name.replace(/\.csv$/i, "-by-category.csv")
    const encoded = encodeURIComponent(name).replace(/['()*]/g, ch => "%" + ch.charCodeAt(0).toString(16))
    return new Response(csv, { headers: { ...PRIVATE_FILE_HEADERS, "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="category-totals.csv"; filename*=UTF-8''${encoded}` } })
  } catch { return unavailable() }
}
