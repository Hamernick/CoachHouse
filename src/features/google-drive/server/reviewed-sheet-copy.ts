import "server-only"
import { createHash } from "node:crypto"
import { z } from "zod"
import { readBoundedGoogleDriveResponse } from "./knowledge-reader"

type Matrix = (string | number)[][]
const marker = "coach_house_form_export"
const dataLimit = 16 * 1024 * 1024
const wireLimit = 64 * 1024 * 1024
const digest = (bytes: string) =>
  createHash("sha256").update(bytes).digest("hex")

export function sheetCopySnapshot(rows: Matrix) {
  const payload = JSON.stringify(rows)
  if (
    !rows.length ||
    !rows[0].length ||
    Buffer.byteLength(payload) > dataLimit ||
    rows.some(
      (row) =>
        row.length !== rows[0].length ||
        row.some((value) => typeof value === "string" && value.length > 50_000)
    )
  )
    throw new Error("Complete response copy exceeds supported bounds")
  return {
    digest: digest(payload),
    rowCount: rows.length,
    columnCount: rows[0].length,
  }
}

type Address = {
  operationId: string
  sheetId: number
  rowCount: number
  columnCount: number
  digest: string
}
const literal = z.union([
  z.strictObject({ stringValue: z.string() }),
  z.strictObject({ numberValue: z.number().finite() }),
])
const sheet = z.object({
  properties: z.object({
    sheetId: z.int(),
    gridProperties: z.object({ rowCount: z.int(), columnCount: z.int() }),
  }),
  developerMetadata: z
    .array(
      z.object({
        metadataKey: z.string(),
        metadataValue: z.string().optional(),
      })
    )
    .optional(),
  data: z.array(
    z.object({
      startRow: z.literal(0).optional(),
      startColumn: z.literal(0).optional(),
      rowData: z
        .array(
          z.object({
            values: z
              .array(z.object({ userEnteredValue: literal.optional() }))
              .optional(),
          })
        )
        .optional(),
    })
  ),
})
const grid = z.object({
  spreadsheetId: z.string(),
  sheets: z.array(sheet).length(1),
})

export function createSheetCopyTransport(
  accessToken: string,
  spreadsheetId: string,
  signal: AbortSignal
) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`
  const post = (path: string, body: unknown) =>
    fetch(url + path, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    })
  return {
    async write(address: Address, rows: Matrix) {
      if (sheetCopySnapshot(rows).digest !== address.digest)
        throw new Error("Reviewed responses changed")
      const { sheetId, rowCount, columnCount, operationId } = address
      // Add and fill a fresh tab in one provider transaction. No existing row or column is addressed.
      const requests = [
        {
          addSheet: {
            properties: {
              sheetId,
              title: `Responses ${operationId}`,
              gridProperties: { rowCount, columnCount },
            },
          },
        },
        {
          createDeveloperMetadata: {
            developerMetadata: {
              metadataKey: marker,
              metadataValue: operationId,
              visibility: "PROJECT",
              location: { sheetId },
            },
          },
        },
        {
          updateCells: {
            start: { sheetId, rowIndex: 0, columnIndex: 0 },
            fields: "userEnteredValue",
            rows: rows.map((row) => ({
              values: row.map((value) => ({
                userEnteredValue:
                  typeof value === "number"
                    ? { numberValue: value }
                    : { stringValue: value },
              })),
            })),
          },
        },
      ]
      const response = await post(":batchUpdate?fields=spreadsheetId", {
        requests,
      })
      await response.body?.cancel()
      if (!response.ok) throw new Error("Google did not confirm the write")
    },
    async matches(address: Address) {
      const fields =
        "spreadsheetId,sheets(properties(sheetId,gridProperties(rowCount,columnCount)),developerMetadata(metadataKey,metadataValue),data(startRow,startColumn,rowData(values(userEnteredValue))))"
      const response = await post(
        `:getByDataFilter?fields=${encodeURIComponent(fields)}`,
        {
          dataFilters: [
            {
              gridRange: {
                sheetId: address.sheetId,
                startRowIndex: 0,
                endRowIndex: address.rowCount,
                startColumnIndex: 0,
                endColumnIndex: address.columnCount,
              },
            },
          ],
        }
      )
      if (!response.ok) {
        await response.body?.cancel()
        return false
      }
      const raw = await readBoundedGoogleDriveResponse(
        response,
        wireLimit,
        signal
      )
      const parsed = grid.safeParse(JSON.parse(raw.toString("utf8")))
      if (!parsed.success || parsed.data.spreadsheetId !== spreadsheetId)
        return false
      const tab = parsed.data.sheets[0],
        props = tab.properties
      if (
        props.sheetId !== address.sheetId ||
        props.gridProperties.rowCount !== address.rowCount ||
        props.gridProperties.columnCount !== address.columnCount ||
        !tab.developerMetadata?.some(
          (item) =>
            item.metadataKey === marker &&
            item.metadataValue === address.operationId
        ) ||
        tab.data.length !== 1
      )
        return false
      const data = tab.data[0].rowData ?? []
      if (
        data.length !== address.rowCount ||
        data.some((row) => (row.values?.length ?? 0) > address.columnCount)
      )
        return false
      const rows = data.map((row) =>
        Array.from({ length: address.columnCount }, (_, index) => {
          const cell = row.values?.[index]?.userEnteredValue
          return !cell
            ? ""
            : "numberValue" in cell
              ? cell.numberValue
              : cell.stringValue
        })
      )
      return sheetCopySnapshot(rows).digest === address.digest
    },
  }
}
