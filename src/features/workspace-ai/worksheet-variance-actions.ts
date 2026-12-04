"use server"
import { z } from "zod"
import { newObjectiveTargetSchema } from "./research-types"
import { readResearchRun } from "./server/research-run"
import { varianceCsv } from "./server/managed-worksheet-variance"

export async function readChatWorksheetVariance(target: unknown, id: unknown) {
  try {
    const current = await readResearchRun(z.uuid().parse(id), newObjectiveTargetSchema.parse(target), { requireManagedChat: true })
    return current.result?.varianceReport ?? null
  } catch { return null }
}

/** Only an existing chat report can be downloaded. Inputs never supply totals,
 * source keys, or rows. The export command requires the native export grant. */
export async function exportChatWorksheetVariance(
  target: unknown,
  id: unknown
) {
  try {
    const scope = newObjectiveTargetSchema.parse(target),
      runId = z.uuid().parse(id)
    const current = await readResearchRun(runId, scope, {
      requireManagedChat: true,
      exportWorksheetReport: true,
    })
    const report = current.result?.varianceReport
    if (!report) throw Error("No authorized worksheet report")
    return {
      ok: true as const,
      csv: varianceCsv(report),
      filename: `budget-vs-actual-${report.period}-${report.currency}.csv`,
    }
  } catch {
    return {
      ok: false as const,
      error: "The report changed or export is unavailable.",
    }
  }
}
