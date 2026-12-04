import { parseDataTableCsv } from "./import"

export type WorksheetCsvMapping = { sourceKey: string; destinationKey: string | null }

// Skip is explicit. Unselected values never enter the database command or receipt.
export function mapWorksheetCsv(csv: string, mapping: WorksheetCsvMapping[]) {
  const { columns, rows } = parseDataTableCsv(csv)
  const sourceKeys = new Set(mapping.map(field => field.sourceKey))
  const selected = mapping.filter((field): field is {sourceKey: string; destinationKey: string} => field.destinationKey !== null)
  if (!rows.length || mapping.length !== columns.length || sourceKeys.size !== columns.length
    || columns.some(column => !sourceKeys.has(column.key)) || !selected.length
    || new Set(selected.map(field => field.destinationKey)).size !== selected.length) {
    throw Error("Map each CSV column once or choose Skip. Select at least one destination field and one data row.")
  }
  return rows.map(row => Object.fromEntries(selected.map(({ sourceKey, destinationKey }) => [destinationKey, row[sourceKey]])))
}
