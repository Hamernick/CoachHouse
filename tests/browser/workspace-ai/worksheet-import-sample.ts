import { parseDataTableCsv } from "@/features/workspace-data-views/lib/import"
import type { BudgetSheetColumn } from "@/features/workspace-data-views/components/budget-sheet"

export type SampleSheet = { id: string; name: string; columns: BudgetSheetColumn[]; rows: Record<string, string>[] }
const header = "Event ID,Name,Email,City,Kind,Organization,Phone"
export const fallCsv = [header,
  '0007,Rae Lin,rae@example.org,Chicago,Lead,"North, Inc.",',
  "0008,Jules Park,jules@example.org,Chicago,Lead,West Hall,",
  "0009,Morgan Lee,morgan@example.org,Detroit,Lead,Bridge,",
].join("\n")
export const followUpCsv = [header,
  "0007,Rae Lin,rae@example.org,Chicago,Lead,North Inc,3125550107",
  "0014,Morgan Lee,,Detroit,Lead,Bridge,",
  "0015,Ellis Ray,ellis@example.org,Chicago,Lead,East Hall,",
].join("\n")

export function readSampleSheet(filename: string, csv: string): SampleSheet {
  const { rows, columns } = parseDataTableCsv(csv)
  return {
    id: crypto.randomUUID(), name: filename.replace(/\.csv$/i, ""),
    columns: columns.map(column => ({ key: column.key, label: column.label, type: "text" })),
    rows: rows.map(row => Object.fromEntries(columns.map(column => [column.key, String(row[column.key] ?? "")]))),
  }
}

export type ImportMode = "new" | "append" | "merge"
export type Choices = { targets: Record<number, string>; values: Record<string, string> }
export const emptyChoices: Choices = { targets: {}, values: {} }
export type RowChoice = { index: number; key: string; candidates: number[] }
export type ValueChoice = { id: string; keyValue: string; column: string; saved: string; incoming: string }

export function reviewImport(sheet: SampleSheet, file: SampleSheet, mode: ImportMode, key: string, choices: Choices) {
  const rows = sheet.rows.map(row => ({ ...row }))
  const rowChoices: RowChoice[] = []
  const valueChoices: ValueChoice[] = []
  let added = 0, matched = 0, skipped = 0, error = ""
  const mapped = file.columns.map(col => {
    const hits = sheet.columns.filter(existing => existing.label === col.label)
    return { from: col.key, to: hits.length === 1 ? hits[0] : undefined }
  })
  if (mode !== "new" && (mapped.some(col => !col.to) || new Set(mapped.map(col => col.to?.key)).size !== mapped.length)) {
    error = "Some headers cannot be matched to a unique destination column. Import this file as a new sheet."
  }
  if (!error && mode !== "new" && (mode === "append" || key)) {
    const writes = new Set<number>()
    const addedKeys = new Set<string>()
    for (const [index, incoming] of file.rows.entries()) {
      const values = Object.fromEntries(mapped.map(col => [col.to!.key, incoming[col.from]]))
      const keyValue = values[key] ?? ""
      const candidates = mode === "merge" && keyValue.trim()
        ? sheet.rows.flatMap((row, i) => row[key] === keyValue ? [i] : []) : []
      const available = candidates.filter(i => !writes.has(i))
      const alreadyAdded = mode === "merge" && addedKeys.has(keyValue)
      let target = candidates[0]
      if (mode === "merge" && (!keyValue.trim() || candidates.length > 1 || available.length < candidates.length || alreadyAdded)) {
        const options = candidates.length > 25 ? [] : available
        rowChoices.push({ index, key: keyValue, candidates: options })
        const choice = choices.targets[index]
        if (!choice) continue
        if (choice === "skip") { skipped++; continue }
        target = Number(choice)
        if (!options.includes(target)) { error = "Review overlapping matches."; break }
      }
      if (!candidates.length) {
        rows.push(values)
        addedKeys.add(keyValue)
        added++
        continue
      }
      writes.add(target)
      matched++
      for (const { to } of mapped) {
        const saved = rows[target][to!.key] ?? "", next = values[to!.key]
        if (!next || next === saved) continue
        if (!saved) { rows[target][to!.key] = next; continue }
        const id = [index, target, to!.key].join("/")
        valueChoices.push({ id, keyValue, column: to!.label, saved, incoming: next })
        if (choices.values[id] === "incoming") rows[target][to!.key] = next
      }
    }
    if (rows.length > 500) error = "The result exceeds the 500-row sheet limit."
  }
  const ready = !error && (mode !== "merge" || Boolean(key) && rowChoices.every(c => choices.targets[c.index]) && valueChoices.every(c => choices.values[c.id]))
  return { rows, rowChoices, valueChoices, added, matched, skipped, error, ready }
}
