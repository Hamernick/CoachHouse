"use client"
import { z } from "zod"
import { Checkbox } from "@/components/ui/checkbox"
import { DataViewOption, DataViewSelect } from "./data-view-select"
import type { DataColumn, DataViewCommand } from "../lib/schema"

const cells = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
export const mergePreviewSchema = z.object({
  viewId: z.uuid(), tableId: z.uuid(), previewToken: z.string().regex(/^[0-9a-f]{64}$/), canInsert: z.boolean(),
  rows: z.array(z.object({
    sourceRecord: z.int().positive(), status: z.enum(["matched","unmatched","missing_key","outside_filter","too_many_matches"]),
    incoming: cells, matches: z.array(z.object({ rowId: z.uuid(), revision: z.int().positive(), current: cells })),
  })).min(1).max(500),
})
export type MergePreview = z.infer<typeof mergePreviewSchema>
export type Decision = Extract<DataViewCommand,{action:"workbook_merge_rows"}>["decisions"][number]
export function WorksheetMergeReview({ preview, mergeKey, columns, choices, onChoose }: {
  preview: MergePreview; mergeKey: string; columns: DataColumn[]; choices: Record<number,Decision>; onChoose: (choice: Decision) => void
}) {
  return <div className="space-y-3">{preview.rows.map(row => {
    const choice = choices[row.sourceRecord]
    const match = choice?.action === "update" ? row.matches.find(m => m.rowId === choice.rowId) : undefined
    const selected = choice?.action === "update" ? choice.columns : []
    return <fieldset key={row.sourceRecord} className="space-y-2 rounded-md border p-3">
      <legend className="px-1 text-sm">CSV row {row.sourceRecord} · {String(row.incoming[mergeKey] ?? "Empty key")}</legend>
      <DataViewSelect aria-label={`Action for row ${row.sourceRecord}`} value={match?.rowId ?? choice?.action ?? ""} onChange={e => {
        const value = e.target.value
        const target = row.matches.find(m => m.rowId === value)
        if (target) onChoose({ action:"update", sourceRecord:row.sourceRecord, rowId:target.rowId, rowRevision:target.revision, columns:[] })
        else if (value === "skip" || value === "insert") onChoose({ action:value, sourceRecord:row.sourceRecord })
      }}>
        <DataViewOption value="">Choose action</DataViewOption><DataViewOption value="skip">Skip row</DataViewOption>
        {row.status === "unmatched" && preview.canInsert && <DataViewOption value="insert">Add new row</DataViewOption>}
        {row.matches.map(m => <DataViewOption key={m.rowId} value={m.rowId}>Update {Object.values(m.current).join(" · ")} ({m.rowId.slice(-8)})</DataViewOption>)}
      </DataViewSelect>
      {match && choice?.action === "update" && columns.filter(col => col.key !== mergeKey && col.writable && col.key in row.incoming && row.incoming[col.key] !== match.current[col.key]).map(col =>
        <label key={col.key} className="flex items-center gap-2 text-sm"><Checkbox checked={selected.includes(col.key)} onCheckedChange={checked => onChoose({
          ...choice, columns: checked === true ? [...selected,col.key] : selected.filter(key => key !== col.key),
        })} />{col.label} · {String(match.current[col.key] ?? "Blank")} → {String(row.incoming[col.key] ?? "Blank")}</label>)}
    </fieldset>
  })}</div>
}
