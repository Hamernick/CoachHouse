import { requestsSeparateTable } from "./separate-table-request"
import type { ResearchConversationTurn } from "./research-conversation"

export type ChatWorksheet = { id: string; block?: { start: number; end: number }; sourceRunIds: string[]; title: string; columns: { key: string; label: string }[]; rows: Record<string, string>[] }
type WorksheetReply = { before: string; after: string; sheet: ChatWorksheet | null }
type PipeTable = { before: string; after: string; labels: string[]; values: string[][] }

function cells(line: string) {
  return line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, "|"))
}

// Retain surrounding prose and leave code examples, multiple tables and ambiguous rows as Markdown.
export function readReplyTable(text: string): PipeTable | null {
  const lines = text.split(/\r?\n/)
  let table: PipeTable | null = null
  let fence: string | undefined
  for (let i = 0; i + 1 < lines.length; i++) {
    const delimiter = /^\s{0,3}(`{3,}|~{3,})/.exec(lines[i])?.[1]
    if (delimiter) {
      if (!fence) fence = delimiter
      else if (delimiter.startsWith(fence)) fence = undefined
      continue
    }
    if (fence || !lines[i].includes("|")) continue
    const labels = cells(lines[i])
    const divider = cells(lines[i + 1])
    if (labels.length < 2 || labels.some(label => !label) || divider.length < 2 || !divider.every(cell => /^:?-+:?$/.test(cell))) continue
    if (table || new Set(labels.map(normalizeLabel)).size !== labels.length) return null
    const start = i
    i += 2
    const values: string[][] = []
    while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
      const row = cells(lines[i])
      if (row.length !== labels.length) return null
      values.push(row)
      i++
    }
    // A header proposal with a short Markdown divider still specifies every named column.
    if (values.length && labels.length !== divider.length) return null
    table = { before: lines.slice(0, start).join("\n").trimEnd(), after: lines.slice(i).join("\n").trimStart(), labels, values }
    i--
  }
  return table
}

const normalizeLabel = (label: string) => label.replace(/\*/g, "").trim().toLowerCase()
const revision = /\b(?:add|append|include|update|revise|edit|remove|rename|change|expand|extend|adjust|replace|reorder|insert|fill|correct|modify)\b/i

function fromReply(id: string, table: PipeTable, previous?: ChatWorksheet): ChatWorksheet | null {
  const original = previous?.columns ?? []
  const columns = table.labels.map((label, index) => original.find(col => normalizeLabel(col.label) === normalizeLabel(label))
    ?? { key: id + ":" + index, label })
  const rows = table.values.map(values => Object.fromEntries(columns.map(({ key }, index) => [key, values[index]])))
  const title = /^#{1,6}\s+(.+?)\s*$/.exec(table.before.split("\n").at(-1) ?? "")?.[1] ?? "Worksheet"
  if (!previous) return { id, sourceRunIds: [id], title, columns, rows }
  const allColumns = [...columns, ...original.filter(old => !columns.some(col => col.key === old.key))]
  if (!rows.length) return { ...previous, sourceRunIds: [...previous.sourceRunIds, id], columns: allColumns }
  const rowKey = original[0].key
  const unique = (values: string[]) => values.every(Boolean) && new Set(values).size === values.length
  if (unique(previous.rows.map(row => row[rowKey])) && unique(rows.map(row => row[rowKey]))) {
    const updates = new Map(rows.map(row => [row[rowKey], row]))
    const merged = previous.rows.map(row => {
      const update = updates.get(row[rowKey])
      updates.delete(row[rowKey])
      return update ? { ...row, ...update } : row
    })
    return { ...previous, sourceRunIds: [...previous.sourceRunIds, id], columns: allColumns, rows: [...merged, ...updates.values()] }
  }
  // Rows cannot be matched safely. Keep this proposal as prose/Markdown and the original sheet intact.
  return null
}

export function worksheetFromMarkdownBlock(id: string, text: string, start: number, end: number): ChatWorksheet | null {
  const parsed = readReplyTable(text.slice(start, end))
  if (!parsed || parsed.before || parsed.after) return null
  const preceding = text.slice(0, start).trimEnd().split("\n").at(-1) ?? ""
  const sheet = fromReply(id, { ...parsed, before: preceding })
  return sheet && { ...sheet, block: { start, end } }
}

export function conversationWorksheets(turns: readonly ResearchConversationTurn[]) {
  const replies = new Map<string, WorksheetReply>()
  let previous: { turn: ResearchConversationTurn; sheet: ChatWorksheet } | undefined
  for (const turn of turns) {
    if (turn.unavailable || previous?.turn.rootId !== turn.rootId) previous = undefined
    if (turn.unavailable || !turn.summary || turn.status !== "succeeded") continue
    if (turn.summary.trimStart().startsWith("{")) { previous = undefined; continue }
    const table = readReplyTable(turn.summary)
    if (!table) continue
    const command = turn.prompt.split(/\n\s*\n/).at(-1) ?? turn.prompt
    const overlaps = previous?.sheet.columns.some(col => table.labels.some(label => normalizeLabel(col.label) === normalizeLabel(label)))
    const addingFields = !table.values.length && /\b(?:add|include|append)\b/i.test(command)
    const existing = previous?.sheet
    const sameFirstField = existing && normalizeLabel(existing.columns[0].label) === normalizeLabel(table.labels[0])
    const sameRows = sameFirstField && (!table.values.length ||
      table.values.some(row => existing.rows.some(old => old[existing.columns[0].key] === row[0])))
    const separate = requestsSeparateTable(command)
    const update = previous && !separate && (sameRows || ((overlaps || addingFields) && revision.test(command))) ? previous : undefined
    const sheet = fromReply(turn.id, table, update?.sheet)
    if (!sheet) continue
    if (update) replies.get(update.turn.id)!.sheet = null
    replies.set(turn.id, { sheet, before: table.before, after: table.after })
    previous = { turn, sheet }
  }
  return replies
}
