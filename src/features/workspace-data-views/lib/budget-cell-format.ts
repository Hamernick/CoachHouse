export type CellFormat = {
  bold: boolean
  align: "left" | "center" | "right"
  number: "plain" | "currency" | "percent"
  overflow: "wrap" | "clip" | "overflow"
}
export type CellFormats = Record<string, Partial<CellFormat>>
export type BudgetSheetLayout = { widths: Record<string, number>; overflow: CellFormat["overflow"]; cells?: CellFormats }

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 })

export function formattedBudgetValue(value: string, format: CellFormat["number"]) {
  if (format === "plain" || !value.trim()) return value
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return value
  return (format === "currency" ? currency : percent).format(numeric)
}

export function parseCellFormats(input: unknown): CellFormats {
  const formats: CellFormats = {}
  if (!input || typeof input !== "object") return formats
  for (const [address, format] of Object.entries(input)) {
    if (!/^[A-Z](?:[1-9]\d?|[1-4]\d\d|500)$/.test(address) || !format || typeof format !== "object") continue
    const cell: Partial<CellFormat> = {}
    if (typeof format.bold === "boolean") cell.bold = format.bold
    if (["left", "center", "right"].includes(format.align)) cell.align = format.align
    if (["plain", "currency", "percent"].includes(format.number)) cell.number = format.number
    if (["clip", "wrap", "overflow"].includes(format.overflow)) cell.overflow = format.overflow
    if (Object.keys(cell).length) formats[address] = cell
  }
  return formats
}
