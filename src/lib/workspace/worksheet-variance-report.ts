import { z } from "zod"
import { managedWorksheetCitationSchema } from "./managed-worksheet-evidence"
import {
  tableAnalysisGroupLabelSchema,
  tableAnalysisMaxGroups,
  tableAnalysisParametersSchema,
} from "./table-analysis-schema"

const amount = z.string().regex(/^-?\d+\.\d{2}$/)
const totals = z.strictObject({
  budget: amount,
  actual: amount,
  delta: amount,
  matchedRows: z.int().min(1).max(500),
  deltaDefinition: z.literal("actual_minus_budget"),
})
export const worksheetVarianceReportSchema = totals.extend({
  period: tableAnalysisParametersSchema.shape.period,
  currency: tableAnalysisParametersSchema.shape.currency,
  publishedAt: z.iso.datetime({ offset: true }),
  sourceRevision: z.string().regex(/^[a-f\d]{64}$/),
  selectedRows: z.int().positive().max(500),
  filter: z.strictObject({ column: z.string(), value: z.string() }).nullable(),
  groups: z
    .array(
      totals.extend({
        label: tableAnalysisGroupLabelSchema,
        citation: managedWorksheetCitationSchema,
      })
    )
    .min(1)
    .max(tableAnalysisMaxGroups),
})
export type WorksheetVarianceReport = z.infer<
  typeof worksheetVarianceReportSchema
>

/** The same explicit request is accepted by signed ChatKit and research HTTP.
 * Role names default to the exact selected header; users can specify a stable key
 * for custom headers with "(budget=..., actual=..., currency=..., period=...)".
 */
export function worksheetVarianceRequest(prompt: string) {
  if (
    !/^(?:(?:please\s+)?(?:show|give me|create|run)\s+(?:a\s+|the\s+)?)?budget\s+(?:vs\.?|versus)\s+actual\b/i.test(
      prompt
    )
  )
    return null
  const match =
    /^(?:(?:please\s+)?(?:show|give me|create|run)\s+(?:a\s+|the\s+)?)?budget\s+(?:vs\.?|versus)\s+actual(?:\s+report)?\s+for\s+(\d{4}-(?:0[1-9]|1[0-2]))\s+in\s+([a-z]{3})\s+grouped\s+by\s+(.{1,80}?)(?:\s+\(budget=([a-z][a-z0-9_]{0,39}),\s*actual=([a-z][a-z0-9_]{0,39}),\s*currency=([a-z][a-z0-9_]{0,39}),\s*period=([a-z][a-z0-9_]{0,39})\))?[.!?]?$/i.exec(
      prompt.trim()
    )
  if (!match) throw Error("Choose a month, currency and grouping column")
  const [
    ,
    period,
    code,
    group,
    budget = "Budget",
    actual = "Actual",
    currencyField = "Currency",
    periodField = "Period",
  ] = match
  return {
    period,
    currency: tableAnalysisParametersSchema.shape.currency.parse(
      code.toUpperCase()
    ),
    roles: [budget, actual, currencyField, periodField, group],
  }
}
