"use client"

import { Children, isValidElement, type ReactNode } from "react"
import { BudgetSheet, budgetFrame } from "@/features/workspace-data-views/client"

function elements(children: ReactNode) {
  return Children.toArray(children).filter(node => isValidElement<{ children?: ReactNode }>(node))
}

function textOf(node: ReactNode): string {
  return Children.toArray(node).map(child => isValidElement<{ children?: ReactNode }>(child)
    ? textOf(child.props.children) : String(child)).join("")
}

// GFM has already parsed links, escapes, emphasis, and code. Retain its rendered
// cell content for streaming replies and replies containing multiple tables.
export function MarkdownSheetPreview({ children }: { children: ReactNode }) {
  const sections = elements(children)
  const records = sections.flatMap(section => elements(section.props.children).map(row => elements(row.props.children).map(cell => cell.props.children)))
  const [header, ...body] = records
  if (!header?.length) return null
  const columns = header.map((label, index) => ({ key: "column_" + index, label: textOf(label), type: "text" as const }))
  return <div className={`not-prose my-2 ${budgetFrame}`}>
    <BudgetSheet title="Chat table" columns={columns} maxRows={body.length} maxColumns={columns.length}
      rows={body.map(row => Object.fromEntries(columns.map((column, i) => [column.key, textOf(row[i])])))}
      renderCell={(_row, key, index) => body[index][Number(key.slice(7))]} />
  </div>
}
