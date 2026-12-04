"use client"

import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu"
import { availableFileGrid, filesGridForSize, filesSizeForGrid, type DashboardFilesSize } from "@/features/workspace-particles/dashboard-widgets"

export function DashboardFileGridMenu({ frame, density, count, change }: {
  frame: DashboardFilesSize; density: DashboardFilesSize; count: number; change: (size: DashboardFilesSize) => void
}) {
  const { columns, rows } = filesGridForSize(density)
  function choice(axis: "columns" | "rows", delta: number) {
    const next = filesSizeForGrid(columns + (axis === "columns" ? delta : 0), rows + (axis === "rows" ? delta : 0))
    const available = availableFileGrid(frame, count, next)
    const disabled = next.width !== available.width || next.height !== available.height ||
      (next.width === density.width && next.height === density.height)
    return <DropdownMenuItem disabled={disabled} onSelect={event => { event.preventDefault(); change(next) }}>
      {delta > 0 ? "More" : "Fewer"} {axis}
    </DropdownMenuItem>
  }
  return <DropdownMenuSub>
    <DropdownMenuSubTrigger>Files grid size</DropdownMenuSubTrigger>
    <DropdownMenuSubContent aria-label="Files grid size">
      {choice("columns", -1)}{choice("columns", 1)}
      {choice("rows", -1)}{choice("rows", 1)}
    </DropdownMenuSubContent>
  </DropdownMenuSub>
}
