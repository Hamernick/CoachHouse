import { parseDataTableCsv } from "./import"
import { nativeTableColumnLimit } from "./schema"
import { isSpreadsheetFileName, SPREADSHEET_MAX_BYTES } from "@/lib/workspace/spreadsheet-file"

type ImportedTable = ReturnType<typeof parseDataTableCsv>
export type ImportedSpreadsheet = { filename: string; sheets: { name: string; table: ImportedTable }[]; excel: boolean }

async function readWorkbook(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { unzipSync, strFromU8 } = await import("fflate")
  let expanded = 0, entries = 0
  const xml = unzipSync(bytes, { filter(entry) {
    expanded += entry.originalSize
    if (++entries > 512 || expanded > 8_000_000) throw new Error("Use a smaller workbook.")
    return /\.xml$/i.test(entry.name)
  } })
  // Check sparse coordinates before the Excel reader allocates rectangular arrays.
  const parser = new DOMParser()
  for (const body of Object.values(xml)) {
    const doc = parser.parseFromString(strFromU8(body), "application/xml")
    if (doc.querySelector("parsererror")) throw new Error("This workbook contains an unreadable worksheet.")
    if (doc.documentElement.localName === "workbook" && Array.from(doc.getElementsByTagNameNS("*", "sheet"))
      .some(sheet => ["hidden", "veryHidden"].includes(sheet.getAttribute("state") ?? "")))
      throw new Error("Review hidden sheets in Excel and unhide the ones you intend to share before importing.")
    if (doc.documentElement.localName !== "worksheet") continue
    for (const row of doc.getElementsByTagNameNS("*", "row")) {
      if (Number(row.getAttribute("r")) > 501) throw new Error("Import up to 500 data rows per sheet.")
    }
    for (const cell of doc.getElementsByTagNameNS("*", "c")) {
      if (!/^[A-Z][1-9]\d{0,2}$/.test(cell.getAttribute("r") ?? "") || Number(cell.getAttribute("r")?.slice(1)) > 501)
        throw new Error("Use up to 26 columns and 500 data rows per sheet.")
      if (cell.getAttribute("t") === "e" || (cell.getElementsByTagNameNS("*", "f").length && !cell.getElementsByTagNameNS("*", "v")[0]?.textContent))
        throw new Error("Resolve Excel errors and recalculate formulas before importing this workbook.")
    }
  }
  const { default: readExcel } = await import("read-excel-file/browser")
  const workbook = await readExcel(bytes, { trim: false, parseNumber: value => value })
  if (!workbook.length || workbook.length > 16) throw new Error("Import a workbook with 1 to 16 sheets.")
  return workbook.map(({ sheet, data }) => {
    if (!data.length || !data[0].length) throw new Error(`Add column headers to “${sheet}” before importing.`)
    if (data.length > 501 || data[0].length > nativeTableColumnLimit) throw new Error("Use up to 26 columns and 500 data rows per sheet.")
    const records = data.map(row => row.map(cell => {
      const text = cell instanceof Date ? cell.toISOString() : String(cell ?? "")
      return '"' + text.replaceAll('"', '""') + '"'
    }).join(","))
    return { name: sheet, table: parseDataTableCsv(records.join("\n")) }
  })
}

export async function readSpreadsheetFile(file: File): Promise<ImportedSpreadsheet> {
  if (!file.size || file.size > SPREADSHEET_MAX_BYTES) throw new Error("Choose a nonempty spreadsheet under 1 MB.")
  const name = file.name.replace(/\.[^.]+$/, "") || "Sheet"
  if (/\.xlsx$/i.test(file.name)) return { filename: file.name, excel: true, sheets: await readWorkbook(file) }
  if (!isSpreadsheetFileName(file.name)) throw new Error("Choose a CSV or XLSX file.")
  const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer())
  return { filename: file.name, excel: false, sheets: [{ name, table: parseDataTableCsv(text) }] }
}
