import "server-only"
import { z } from "zod"
import { readAiRun } from "@/features/ai-credits"
import { calculateWorksheetVariance } from "@/features/workspace-data-views/server/worksheet-variance"
import { csvCell } from "@/features/workspace-data-views/lib/table-csv"
import type { ManagedWorksheetEvidence } from "@/lib/workspace/managed-worksheet-evidence"
import {
  worksheetVarianceReportSchema,
  worksheetVarianceRequest,
  type WorksheetVarianceReport,
} from "@/lib/workspace/worksheet-variance-report"
import type { ManagedWorksheetAccessContext } from "./managed-worksheet-access"
import { ResearchRecoveryError } from "./research-recovery"

type Scope = ManagedWorksheetAccessContext
const publication = z.object({
  id: z.uuid(),
  prompt: z.string(),
  status: z.literal("succeeded"),
  settled_at: z.iso.datetime({ offset: true }),
})

export async function readManagedVarianceReport(
  context: Scope,
  runId: string,
  prompt: string,
  evidence: ManagedWorksheetEvidence,
  forExport = false
) {
  try {
    const request = worksheetVarianceRequest(prompt)
    if (!request) return null
    const {
      id,
      prompt: saved,
      settled_at,
    } = publication.parse(
      await readAiRun(runId, context.target.organizationId, context.user.id)
    )
    if (id !== runId || saved !== prompt) throw Error("Publication changed")
    const scope = {
      actorId: context.user.id,
      organizationId: context.target.organizationId,
      canvasId: context.canvasId ?? "default",
    }
    const { report } = await calculateWorksheetVariance(
      scope,
      evidence.selection,
      request,
      { evidence, export: forExport }
    )
    return worksheetVarianceReportSchema.parse({
      ...report,
      publishedAt: new Date(settled_at).toISOString(),
    })
  } catch {
    throw new ResearchRecoveryError("sources_changed")
  }
}

const plain = (text: string) =>
  text
    .replace(/[\\`*_{}\[\]()<>#!|~]/g, "\\$&")
    .replace(/[\x00-\x1f\x7f]/g, " ")

function reportHeading(report: WorksheetVarianceReport) {
  return `${report.period} ${report.currency} · Budget ${report.budget} · Actual ${report.actual} · Variance ${report.delta} (actual minus budget). ${report.matchedRows} of ${report.selectedRows} saved-view rows. Published ${report.publishedAt}.`
}

export function varianceText(report: WorksheetVarianceReport) {
  const basis = report.filter
    ? `Saved filter: ${plain(report.filter.column)} contains “${plain(report.filter.value)}”.`
    : "Saved view includes all rows."
  const groups = report.groups.map((group) =>
    [
      `${plain(group.label)} · ${group.budget} / ${group.actual} / ${group.delta} (${group.matchedRows} rows).`,
      `Example row ${group.citation.rowId}, revision ${group.citation.rowRevision}.`,
    ].join(" ")
  )
  return [
    reportHeading(report),
    basis,
    "Group · Budget / Actual / Variance",
    ...groups,
  ].join("\n")
}

export function varianceSummary(report: WorksheetVarianceReport) {
  const full = varianceText(report)
  return full.length <= 1500 ? full : reportHeading(report)
}

export function varianceCsv(report: WorksheetVarianceReport) {
  const lines: string[] = []
  const line = (cells: (string | number)[]) =>
    lines.push(cells.map(csvCell).join(","))
  line([
    "Period",
    "Currency",
    "Published UTC",
    "Source revision",
    "Saved filter column",
    "Saved filter contains",
    "Saved-view rows",
  ])
  line([
    report.period,
    report.currency,
    report.publishedAt,
    report.sourceRevision,
    report.filter?.column ?? "",
    report.filter?.value ?? "",
    report.selectedRows,
  ])
  line([
    "Scope",
    "Group",
    "Rows",
    "Budget",
    "Actual",
    "Variance (actual minus budget)",
    "Workbook",
    "View",
    "Table",
    "Example row",
    "Row revision",
  ])
  // Decimal amounts have already passed the exact-cent calculation and report
  // schema. Write their decimal strings directly to preserve precision and sign.
  const record = (
    scope: string,
    label: string,
    totals: Pick<
      WorksheetVarianceReport,
      "matchedRows" | "budget" | "actual" | "delta"
    >,
    address: string[]
  ) => {
    lines.push(
      [
        csvCell(scope),
        csvCell(label),
        String(totals.matchedRows),
        totals.budget,
        totals.actual,
        totals.delta,
        ...address.map(csvCell),
      ].join(",")
    )
  }
  const source = report.groups[0].citation.selection
  const address = [source.workbookId, source.viewId, source.tableId]
  record("Total", "", report, [...address, "", ""])
  for (const group of report.groups)
    record("Group", group.label, group, [
      ...address,
      group.citation.rowId,
      group.citation.rowRevision,
    ])
  return "\uFEFF" + lines.join("\r\n") + "\r\n"
}
