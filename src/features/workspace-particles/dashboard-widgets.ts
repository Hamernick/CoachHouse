import { z } from "zod"
import { canvasDefaultPreset, canvasPresetDimensions, PARTICLE_SIZE_NAMES, type ParticleSize } from "@/lib/workspace-canvas/particle-presets"
import { nearestParticleSize } from "./lib/particle-size"
import { WIDGET_GAP } from "@/lib/workspace-canvas/widget-grid"

const originX = -2600
const team = canvasPresetDimensions(canvasDefaultPreset("dashboard-team"))
const objectives = canvasPresetDimensions(canvasDefaultPreset("dashboard-objectives"))
const secondColumn = originX + team.width + WIDGET_GAP.x
const secondRow = Math.max(team.height, objectives.height) + WIDGET_GAP.y

export const starterCards = [
  { id: "dashboard-team", title: "Team", x: originX, y: 0 },
  { id: "dashboard-objectives", title: "Objectives", x: secondColumn, y: 0 },
  { id: "dashboard-activity", title: "Activity", x: originX, y: secondRow },
  { id: "dashboard-files", title: "Files", x: secondColumn, y: secondRow },
] as const

export const dashboardWidgetIdSchema = z.enum(starterCards.map(card => card.id))
export const dashboardGridWidgetIdSchema = dashboardWidgetIdSchema
export const dashboardWidgetSizeSchema = z.enum(["original", ...PARTICLE_SIZE_NAMES])
export type DashboardWidgetSize = z.infer<typeof dashboardWidgetSizeSchema>

export function dashboardPreset(id: typeof starterCards[number]["id"], size?: DashboardWidgetSize): ParticleSize {
  return size && size !== "original" ? size : canvasDefaultPreset(id)
}

export function dashboardWidgetDimensions(card: typeof starterCards[number], size?: DashboardWidgetSize) {
  return canvasPresetDimensions(dashboardPreset(card.id, size))
}

export function legacyFilesPreset(dimensions: DashboardFilesSize) {
  return nearestParticleSize(dimensions, PARTICLE_SIZE_NAMES)
}

export type DashboardFilesSize = { width: number; height: number }

export const FILES_GRID_GEOMETRY = { tileWidth: 108, tileHeight: 112, horizontalChrome: 36, verticalChrome: 80 } as const
const { tileWidth, tileHeight, horizontalChrome, verticalChrome } = FILES_GRID_GEOMETRY

export function filesSizeForGrid(columns: number, rows: number): DashboardFilesSize {
  return {
    width: horizontalChrome + Math.max(1, columns) * tileWidth,
    height: verticalChrome + Math.max(1, rows) * tileHeight,
  }
}

export function filesGridForSize({ width, height }: DashboardFilesSize) {
  const columns = Math.max(1, Math.round((width - horizontalChrome) / tileWidth))
  const rows = Math.max(1, Math.round((height - verticalChrome) / tileHeight))
  return { columns, rows, capacity: columns * rows }
}

// Allow a partial last row, but never an entirely empty row or column.
export function snapFilesSize(size: DashboardFilesSize, itemCount: number) {
  const grid = filesGridForSize(size)
  const count = Math.max(1, itemCount)
  const columns = Math.min(grid.columns, count)
  return filesSizeForGrid(columns, Math.min(grid.rows, Math.ceil(count / columns)))
}

export function availableFileGrid(frame: DashboardFilesSize, itemCount: number, density?: DashboardFilesSize) {
  const columns = Math.max(1, Math.floor((frame.width - horizontalChrome) / tileWidth))
  const rows = Math.max(1, Math.floor((frame.height - verticalChrome) / tileHeight))
  const available = filesSizeForGrid(columns, rows)
  // Start with legible thumbnails. The density menu can fit more tiles into the same footprint.
  const preferred = density ?? filesSizeForGrid(
    Math.max(1, Math.floor((frame.width - horizontalChrome) / 160)),
    Math.max(1, Math.floor((frame.height - verticalChrome) / 144)),
  )
  return snapFilesSize({
    width: Math.min(available.width, preferred.width),
    height: Math.min(available.height, preferred.height),
  }, itemCount)
}

export const defaultFilesSize = canvasPresetDimensions(canvasDefaultPreset("dashboard-files"))
export const minimumFilesSize = filesSizeForGrid(1, 1)

export const dashboardFilesSizeSchema = z.union([
  z.object({
    width: z.number().finite().min(minimumFilesSize.width),
    height: z.number().finite().min(minimumFilesSize.height),
    at: z.number().finite(),
  }),
  // The original four presets stored only the page capacity.
  z.object({ capacity: z.literal([4, 6, 8, 12]), at: z.number().finite() }).transform(({ capacity, at }) => ({
    ...filesSizeForGrid(capacity === 4 ? 2 : capacity === 6 ? 3 : 4, capacity === 12 ? 3 : 2), at,
  })),
])
