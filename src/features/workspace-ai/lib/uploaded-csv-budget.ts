import { z } from "zod"
import { calculateCsvCategorySummary, calculateCsvCategoryTotal } from "@/features/workspace-data-views/lib/table-analysis"

const receipt = z.strictObject({
  kind: z.literal("uploaded_csv_budget"),
  name: z.string().max(120),
  category: z.string().min(1).max(120),
  total: z.string().regex(/^-?\d+\.\d{2}$/),
  rows: z.array(z.tuple([z.number().int().min(2), z.number().int().nonnegative(), z.number().int().positive()])).min(1),
})

const summaryReceipt = z.strictObject({
  kind: z.literal("uploaded_csv_budget"),
  name: z.string().max(120),
  report: z.literal("category_totals"),
  reference: z.strictObject({ id: z.uuid(), revision: z.uuid() }),
  total: z.string().regex(/^-?\d+\.\d{2}$/),
})

// Only claim an all-category result for an explicit, unfiltered grouping request.
const visual = "(?:table|(?:bar )?chart)"
const format = `${visual}(?: and (?:a )?${visual})?`
const measure = "(?:(?:total )?(?:spending|expenses|spend|amounts|usd)|(?:usd |spending )?totals)"
const breakdown = new RegExp([
  "^(?:show|create|make|give me|generate|plot|graph|chart) (?:a |the )?",
  `(?:${format} (?:of |for |showing )?)?`,
  `${measure} (?:by|per|for each) category`,
  "(?: (?:in|from) (?:the |this |my )?(?:attached )?(?:file|csv|budget))?",
  `(?: as (?:a )?${format})?`,
  "(?:[,.]? (?:and |with )(?:a )?(?:downloadable |download |export )?csv(?: download| export)?)?[.!?]?$",
].join(""), "i")

export function requestsUploadedCsvAnalysis(question: string) {
  return Boolean(uploadedCsvBudgetCategory(question)) || breakdown.test(question.trim())
}

export function uploadedCsvBudgetCategory(question: string) {
  const text = question.trim()
  return /^(?:what is the total (.+?) amount in the attached budget|how much did we spend on (.+?))\??$/i.exec(text)
    ?.slice(1).find(Boolean)?.trim()
}

export function uploadedCsvBudgetReply(question: string, file: { name: string; content: string }, reference?: { id: string; revision: string }) {
  const category = uploadedCsvBudgetCategory(question)
  if (!/\.csv$/i.test(file.name)) return null
  if (!category && breakdown.test(question.trim())) {
    try {
      const { total } = calculateCsvCategorySummary(file.content)
      return JSON.stringify(summaryReceipt.parse({ kind: "uploaded_csv_budget", name: file.name, report: "category_totals", reference, total }))
    } catch {
      return "I couldn’t verify the category breakdown. Use distinct Category and USD columns, valid dollar amounts and up to 20 categories."
    }
  }
  if (!category) return null
  try {
    const result = calculateCsvCategoryTotal(file.content, category)
    const reply = JSON.stringify(receipt.parse({
      kind: "uploaded_csv_budget", name: file.name, category: result.category, total: result.total,
      rows: result.rows.map(row => [row.rowNumber, row.start, row.end]),
    }))
    if (reply.length <= 1500) return reply
    return "The matching CSV rows exceed what this reply can cite. Attach a smaller budget CSV."
  } catch {
    return "I couldn’t verify a total from this CSV. Check that it has Category and USD columns, matching rows, and valid dollar amounts."
  }
}

export function parseUploadedCsvBudgetReply(text: string) {
  if (text.length > 1500 || !text.startsWith('{"kind":"uploaded_csv_budget",')) return null
  try {
    const json: unknown = JSON.parse(text)
    const summary = summaryReceipt.safeParse(json)
    if (summary.success) return summary.data
    const result = receipt.safeParse(json)
    if (!result.success) return null
    let previousRow = 1, previousEnd = 0
    for (const [row, start, end] of result.data.rows) {
      if (row <= previousRow || start < previousEnd || start >= end) return null
      previousRow = row
      previousEnd = end
    }
    return result.data
  } catch {
    return null
  }
}
