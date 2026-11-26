import { parseManagedBudgetTable, type ManagedBudgetTable } from "./managed-budget-table"
import { parseManagedBudgetTableRevision } from "./managed-budget-table-revision"
import type { EditableBudgetDraft } from "./managed-budget-table-placement"
import type { ResearchConversationTurn } from "./research-conversation"

export type BudgetVersion = { id: string; table: ManagedBudgetTable }
export type ThreadBudget = { sourceRunId: string; versions: BudgetVersion[] }

/** Earlier pages can arrive after the most recent version. Never infer identity from a title. */
export function threadBudgets(turns: readonly ResearchConversationTurn[]) {
  const renders = new Map<string, ThreadBudget | null>()
  const bySource = new Map<string, ThreadBudget>()
  for (const turn of turns) {
    if (turn.unavailable || !turn.summary || turn.status !== "succeeded") continue
    const revision = parseManagedBudgetTableRevision(turn.summary)
    const table = revision?.table ?? parseManagedBudgetTable(turn.summary)
    if (!table) continue
    const sourceRunId = revision?.sourceRunId ?? turn.id
    const budget = bySource.get(sourceRunId) ?? { sourceRunId, versions: [] }
    const previous = budget.versions.at(-1)
    if (revision && previous && previous.id !== revision.previousRunId) {
      renders.set(turn.id, null)
      continue
    }
    if (previous) renders.set(previous.id, null)
    budget.versions.push({ id: turn.id, table })
    renders.set(turn.id, budget)
    bySource.set(sourceRunId, budget)
  }
  return renders
}

const keys = ["category", "amount"] as const
export type BudgetChange = { row: number; key: typeof keys[number]; before: string[]; after: string }

export function sameBudgetCell(key: BudgetChange["key"], left: string, right: string) {
  return left === right || (key === "amount" && Boolean(left.trim() && right.trim()) && Number(left) === Number(right))
}

export function budgetChanges(versions: readonly BudgetVersion[]): BudgetChange[] {
  if (versions.length < 2) return []
  const after = versions[versions.length - 1].table
  const rowCount = Math.max(...versions.map(({ table }) => table.rows.length))
  const changes: BudgetChange[] = []
  for (let row = 0; row < rowCount; row++) {
    for (const key of keys) {
      const value = after.rows[row]?.[key] ?? ""
      const before = versions.slice(0, -1).map(({ table }) => table.rows[row]?.[key] ?? "")
      if (before.some(old => !sameBudgetCell(key, old, value))) changes.push({ row, key, before, after: value })
    }
  }
  return changes
}

/** Apply only generated fields that the member has left alone. Extra columns and local edits survive. */
export function reviseBudgetDraft(draft: EditableBudgetDraft, versions: readonly BudgetVersion[]): EditableBudgetDraft {
  if (versions.length < 2) return draft
  const rows = draft.rows.map(row => ({ ...row }))
  const latest = versions[versions.length - 1].table
  for (const { row, key, before, after } of budgetChanges(versions)) {
    if (!before.some(value => sameBudgetCell(key, value, rows[row]?.[key] ?? ""))) continue
    while (rows.length <= row) rows.push({})
    rows[row][key] = after
  }
  while (rows.length > latest.rows.length && Object.values(rows[rows.length - 1]).every(value => !value)) rows.pop()
  const title = versions.some(({ table }) => table.title === draft.title) ? latest.title : draft.title
  return { ...draft, title, rows }
}
