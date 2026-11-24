import { calculateCsvBudget } from "../../../src/features/workspace-data-views/lib/table-analysis"
import { serializeTableViewCsv } from "../../../src/features/workspace-data-views/lib/table-csv"
import type { DataColumn, DataViewPage } from "../../../src/features/workspace-data-views/lib/schema"
import type { TableAnalysisRequest } from "../../../src/lib/workspace/table-analysis-schema"

const demoId = (suffix: number) => `00000000-0000-4000-8000-2400000000${String(suffix).padStart(2, "0")}`
const title = "Demo: Workshop budget by category"
const file = {
  name: "demo-workshop-budget.csv",
  content: [
    "Category,Currency,Month,Budget,Actual",
    "Outreach,USD,2026-11,350.00,325.50",
    "Materials,USD,2026-11,800.00,760.25",
    "Outreach,USD,2026-11,250.00,230.75",
    "Travel,USD,2026-11,200.00,185.00",
    "Outreach,USD,2026-11,300.00,313.75",
    "Materials,USD,2026-11,125.00,150.00",
  ].join("\n") + "\n",
}

const analysisRequest = {
  id: `file:${demoId(1)}`,
  groupByColumn: "column_1",
  currencyColumn: "column_2",
  periodColumn: "column_3",
  budgetColumn: "column_4",
  actualColumn: "column_5",
  currency: "USD",
  period: "2026-11",
  amountUnit: "major",
} satisfies TableAnalysisRequest

const analysis = calculateCsvBudget(file.content, analysisRequest)
if (!analysis.groups) throw new Error("The budget example needs category totals.")

const categories = analysis.groups.map(group => ({
  category: group.label,
  budget: Number(group.budget),
  actual: Number(group.actual),
  variance: Number(group.delta),
})).sort((a, b) => a.budget - b.budget)
const total = {
  category: "Total",
  budget: Number(analysis.budget),
  actual: Number(analysis.actual),
  variance: Number(analysis.delta),
}
const columns: DataColumn[] = [
  { key: "category", label: "Category", type: "text", options: [], writable: false },
  { key: "budget", label: "Budget (USD)", type: "number", options: [], writable: false },
  { key: "actual", label: "Actual (USD)", type: "number", options: [], writable: false },
  { key: "variance", label: "Variance (USD)", type: "number", options: [], writable: false },
]
const view = {
  id: demoId(2),
  tableId: demoId(3),
  name: title,
  source: "table" as const,
  revision: 1,
  config: { columns: columns.map(column => column.key), filter: null, sort: { column: "budget", direction: "asc" as const } },
}
const rows = [...categories, total].map((values, index) => ({ id: demoId(index + 10), revision: "1", values }))
const tablePage = {
  view,
  columns,
  rows,
  total: rows.length,
  page: 0,
  canEdit: false,
  provenance: null,
} satisfies DataViewPage
const downloadCsv = serializeTableViewCsv({
  view, columns, rows, total: rows.length, complete: true,
})
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
const markdownRows = [...categories, total].map(({ category, budget, actual, variance }) =>
  `| ${category} | ${money.format(budget)} | ${money.format(actual)} | ${money.format(variance)} |`,
)

export const budgetDemo = {
  key: "budget",
  title,
  prompt: "Use the attached demo CSV to compare the November workshop budget and actual spending by category. Report variance as actual minus budget.",
  chatReply: [
    `Fictional workshop budget for November 2026. Actual spending was ${money.format(total.actual)}, or ${money.format(Math.abs(total.variance))} under budget, across ${analysis.matchedRows} rows.`,
    "",
    "| Category | Budget (USD) | Actual (USD) | Variance (USD) |",
    "|---|---:|---:|---:|",
    ...markdownRows,
    "",
    `Source: \`${file.name}\`. Variance is actual minus budget.`,
  ].join("\n"),
  particleType: "data_view",
  particleText: `Fictional November 2026 workshop budget from ${file.name}. ${money.format(total.budget)} budgeted, ${money.format(total.actual)} spent.`,
  file,
  analysisRequest,
  analysis,
  tablePage,
  downloadCsv,
} as const
