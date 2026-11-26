import type { DataViewPage } from "./schema"

export function budgetGridPageRows(data: DataViewPage): (DataViewPage["rows"][number] | undefined)[] {
  if (data.gridExtent === undefined) return data.rows
  const offset = data.page * 25
  const positions = new Map(data.rows.map(row => [row.gridPosition, row]))
  return Array.from({ length: Math.max(0, Math.min(25, data.gridExtent - offset)) }, (_, index) => positions.get(offset + index + 1))
}
