import "server-only"
import { createHash } from "node:crypto"
import {
  type ManagedWorksheetEvidence,
  type ManagedWorksheetQuery,
} from "@/lib/workspace/managed-worksheet-evidence"
import type { ManagedWorksheetSelection } from "@/lib/workspace/managed-worksheet-selection"
import { worksheetVarianceRequest } from "@/lib/workspace/worksheet-variance-report"
import { calculateBudgetSelection } from "../lib/table-analysis"
import { loadWorksheetSelection } from "./worksheet-row-lookup"
import { readNativeExportSnapshot } from "./table-export"

type Scope = { actorId: string; organizationId: string; canvasId: string }
type Request = NonNullable<ReturnType<typeof worksheetVarianceRequest>>
type Column = { key: string; label: string; type: string }

export function selectedVarianceFields(request: Request, fields: Column[]) {
  const keys = request.roles.map((role, i) => {
    const matches = fields.filter(
      (field) =>
        field.key === role || field.label.toLowerCase() === role.toLowerCase()
    )
    const field = matches[0]
    if (
      matches.length !== 1 ||
      (i < 2
        ? field.type !== "number"
        : !["text", "select"].includes(field.type))
    )
      throw Error("Select each typed report field explicitly")
    return field.key
  })
  if (new Set(keys).size !== 5) throw Error("Choose five distinct report fields")
  return keys
}

export function varianceQuery(request: Request, fields: Column[]): ManagedWorksheetQuery {
  const keys = selectedVarianceFields(request,fields)
  if (keys.length !== fields.length) throw Error("Choose exactly the five distinct report fields")
  return { columns: keys, equals: [{ column: keys[3], value: request.period }] }
}

export async function calculateWorksheetVariance(
  scope: Scope,
  selection: ManagedWorksheetSelection,
  request: Request,
  options: { evidence?: ManagedWorksheetEvidence; export?: boolean } = {}
) {
  const { workbookId, viewId, tableId, viewRevision } = selection
  const loaded = options.export
    ? await readNativeExportSnapshot(
        {
          organizationId: scope.organizationId,
          canvasId: scope.canvasId,
          viewId,
          tableId,
          viewRevision,
        },
        scope.actorId,
        workbookId
      )
    : await loadWorksheetSelection(
        { ...scope, workbookId, viewId, tableId },
        scope.actorId
      )
  if (!loaded.ok) throw Error("Worksheet unavailable")
  const snapshot = loaded.snapshot
  if (snapshot.view.revision !== viewRevision)
    throw Error("Worksheet revision changed")
  const fields = snapshot.columns.filter(
    (field) =>
      selection.columns.includes(field.key) &&
      snapshot.view.config.columns.includes(field.key)
  )
  if (
    fields.length !== selection.columns.length ||
    fields.some((field) => field.queryable === false)
  )
    throw Error("Worksheet fields unavailable")
  const query = varianceQuery(request, fields)
  const [
    budgetColumn,
    actualColumn,
    currencyColumn,
    periodColumn,
    groupByColumn,
  ] = query.columns
  const calculated = calculateBudgetSelection(snapshot, {
    budgetColumn,
    actualColumn,
    currencyColumn,
    periodColumn,
    groupByColumn,
    amountUnit: "major",
    period: request.period,
    currency: request.currency,
  })
  const selected = snapshot.rows
    .filter((row) => row.values[periodColumn] === request.period)
    .sort((a, b) => a.id.localeCompare(b.id))
  const binding = { version: 1 as const, ...scope, selection }
  const rows = selected.map(({ id, revision }) => ({
    rowId: id,
    rowRevision: revision,
  }))
  const evidence: ManagedWorksheetEvidence = {
    ...binding,
    query,
    rows,
    searchedRows: snapshot.total,
  }
  const prior = options.evidence
  if (
    prior &&
    (prior.actorId !== scope.actorId ||
      prior.organizationId !== scope.organizationId ||
      prior.canvasId !== scope.canvasId ||
      prior.searchedRows !== snapshot.total ||
      JSON.stringify(prior.query) !== JSON.stringify(query) ||
      prior.rows.length !== rows.length ||
      !rows.every(
        (row, i) =>
          row.rowId === prior.rows[i].rowId &&
          row.rowRevision === prior.rows[i].rowRevision
      ))
  )
    throw Error("Report changed")
  const groups = calculated.groups!.map((group) => {
    const row = selected.find(
      (row) => row.values[groupByColumn] === group.label
    )!
    return {
      ...group,
      citation: {
        ...binding,
        columns: query.columns,
        rowId: row.id,
        rowRevision: row.revision,
      },
    }
  })
  const sourceRevision = createHash("sha256")
    .update(
      JSON.stringify([
        selection,
        query,
        rows,
        snapshot.view.config.filter,
        request.currency,
      ])
    )
    .digest("hex")
  return {
    columns: selection.columns.map(key => {
      const { key: fieldKey, label, type } = fields.find(field => field.key === key)!
      return { key: fieldKey, label, type }
    }),
    evidence,
    report: {
      budget: calculated.budget,
      actual: calculated.actual,
      delta: calculated.delta,
      matchedRows: calculated.matchedRows,
      deltaDefinition: calculated.deltaDefinition,
      groups,
      sourceRevision,
      period: request.period,
      currency: request.currency,
      selectedRows: snapshot.total,
      filter: snapshot.view.config.filter,
    },
  }
}
