import type { ComponentProps, ReactNode } from "react"
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function PreviewTable({ title, columns, caption, children, focusable }: {
  title: string; columns: readonly { key: string; label: string }[]; caption?: ReactNode; children: ReactNode; focusable?: boolean
}) {
  return <div role={focusable ? "region" : undefined} aria-label={focusable ? title : undefined} tabIndex={focusable ? 0 : undefined}
    className="nodrag nopan nowheel motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200 max-w-full overflow-x-auto rounded-lg border focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-[-2px]">
    <table aria-label={title} className="w-full text-xs">
      {caption && <caption className="caption-bottom bg-background px-2 py-1 text-left text-muted-foreground">{caption}</caption>}
      <TableHeader className="bg-muted/50"><TableRow>{columns.map(column =>
        <TableHead key={column.key} scope="col" className="h-auto px-2 py-1.5">{column.label}</TableHead>)}</TableRow></TableHeader>
      <TableBody>{children}</TableBody>
    </table>
  </div>
}

export function PreviewTableCell(props: ComponentProps<"td">) {
  return <TableCell className="max-w-48 truncate px-2 py-1.5 tabular-nums" {...props} />
}
