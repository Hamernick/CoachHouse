import "server-only"
import { requestsSeparateTable } from "../lib/separate-table-request"
import { managedBudgetTableSchema, parseManagedBudgetTable, type ManagedBudgetTable } from "../lib/managed-budget-table"
import { type ManagedBudgetTableRevision } from "../lib/managed-budget-table-revision"
import type { ManagedNormalChatInput } from "../managed-types"
import { hasAttachedText } from "./managed-chat-stream-text"
import { researchDataViewOutputsEnabled } from "./research-output-config"

const rename = /\b(?:rename|retitle)\b|\b(?:change|update|set)\b[^.!?]{0,30}\b(?:title|name)\b/i
const revise = /\b(?:add|include|insert|raise|lower|increase|decrease|double|halve|adjust|update|revise|change|rename|replace|remove|delete|set|correct|fix|amend|move|reorder|edit|reduce)\b|\b(?:make|keep)\s+(?:it|that|this|the|my|our)\b/i
const clarify = "Which budget should I update? Use its title, or ask for a separate budget."

function unbold(value: string) {
  return value.trim().replace(/^\*\*([^*]+)\*\*$/, "$1")
}

function cells(line: string) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(unbold)
}

/** Legacy pinned sessions send Markdown inside the message branch. Convert
 * only a complete two-column USD budget; never discard an extra row or note. */
export function markdownBudgetTable(text: string, defaultTitle: string) {
  const lines = text.trim().split(/\r?\n/).filter(line => line.trim())
  const header = lines.findIndex(line => /\|/.test(line))
  if (header < 0 || header > 1 || lines.length < header + 3) return null
  const labels = cells(lines[header])
  if (labels.length !== 2 || !/^(?:expense )?category$/i.test(labels[0]) || !/^(?:amount|budget)(?:\s*(?:\(USD\)|USD|\(\$\)))?$/i.test(labels[1])) return null
  const divider = cells(lines[header + 1])
  if (divider.length !== 2 || divider.some(cell => !/^:?-{3,}:?$/.test(cell))) return null
  const title = header ? unbold(lines[0].replace(/^#{1,6}\s+/, "")) : defaultTitle
  const rows = []
  for (const line of lines.slice(header + 2)) {
    const values = cells(line)
    if (values.length !== 2 || !values[0] || /[<>`\\]/.test(values[0])) return null
    const amount = /^(-?)\$?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)$/.exec(values[1])
    if (!amount) return null
    rows.push({ category: values[0], amount: amount[1] + amount[2].replaceAll(",", "") })
  }
  const result = managedBudgetTableSchema.safeParse({ kind: "budget_table", title, rows })
  return result.success ? result.data : null
}

function reconcileRows(previous: ManagedBudgetTable, next: ManagedBudgetTable, prompt: string) {
  const key = (name: string) => name.toLowerCase()
  const proposed = new Map(next.rows.map(row => [key(row.category), row]))
  const keys = previous.rows.map(row => key(row.category))
  if (new Set(keys).size !== keys.length &&
      (keys.length !== next.rows.length || keys.some((name, i) => name !== key(next.rows[i].category)))) return null
  const missing = previous.rows.filter(row => !proposed.has(key(row.category)))
  if (!missing.length) return next
  // A model may supply just the requested row, especially on the older
  // Markdown contract. Unmentioned categories survive a partial answer.
  if (proposed.size !== next.rows.length) return null
  const remove = /\b(?:remove|delete|drop|exclude|omit|rename|replace)\b/i.test(prompt)
  const lowered = prompt.toLowerCase()
  const oldKeys = new Set(keys)
  const rows = previous.rows.flatMap((row, i) => {
    const updated = proposed.get(key(row.category))
    if (updated) return [updated]
    const identified = lowered.includes(key(row.category)) ||
      (i === 0 && /\bfirst (?:row|category)\b/i.test(prompt)) ||
      (i === previous.rows.length - 1 && /\blast (?:row|category)\b/i.test(prompt))
    return remove && identified ? [] : [row]
  })
  rows.push(...next.rows.filter(row => !oldKeys.has(key(row.category))))
  const merged = managedBudgetTableSchema.safeParse({ ...next, rows })
  return merged.success ? merged.data : null
}

export async function bindManagedBudgetReply(summary: string | null, input: ManagedNormalChatInput, retainedSource: boolean) {
  if (!summary || !researchDataViewOutputsEnabled()) return summary
  const emitted = parseManagedBudgetTable(summary)
  const markdown = !emitted && markdownBudgetTable(summary, "Program budget")
  if (!emitted && !markdown) return summary
  const { port } = input
  if (retainedSource || input.nativeDisclosure || port.nativeContext || input.budgetReply || hasAttachedText(port.prompt)) return emitted ? null : summary
  const history = port.identity.parentRunId ? await port.readBudgetHistory?.().catch(() => null) : []
  if (!history) return emitted ? null : summary
  if (port.identity.parentRunId && !history.length && /\b(?:edit|update|revise|change|rename|remove|replace)\s+(?:(?:the|my|our|this|that|that previous|previous)\s+)+(?:existing\s+)?(?:budget|table|sheet)\b/i.test(port.prompt)) {
    return "Open the chat containing the budget you want to update."
  }
  const creation = requestsSeparateTable(port.prompt)
  const named = history.filter(item => port.prompt.toLowerCase().includes(item.table.title.toLowerCase()))
  const editing = !creation && (revise.test(port.prompt) || named.length > 0)
  if (markdown && !editing && !/\bbudget\b/i.test(port.prompt)) return summary
  let previous = null
  if (history.length && !creation) {
    if (!editing || named.length > 1 || (history.length > 1 && !named.length)) return clarify
    previous = named[0] ?? history[0]
  }
  const table = emitted ?? markdownBudgetTable(summary, previous?.table.title ?? "Program budget")
  if (!table) return summary
  if (!previous) return JSON.stringify(table)
  if (table.title.toLowerCase() !== previous.table.title.toLowerCase() && !rename.test(port.prompt)) return clarify
  const merged = reconcileRows(previous.table, table, port.prompt)
  if (!merged) return "I could not identify the rows to change. Which budget rows should I keep or update?"
  const revision: ManagedBudgetTableRevision = { kind: "budget_table_revision", sourceRunId: previous.sourceRunId, previousRunId: previous.runId, table: merged }
  const receipt = JSON.stringify(revision)
  return receipt.length <= 1500 ? receipt : null
}
