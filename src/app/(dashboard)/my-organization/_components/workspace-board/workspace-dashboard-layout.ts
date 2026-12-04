import { canvasResizeDisplacementSchema } from "@/lib/workspace-canvas/resize-displacement"
import { z } from "zod"

import { starterCards, legacyFilesPreset, dashboardWidgetIdSchema, dashboardFilesSizeSchema, dashboardGridWidgetIdSchema, dashboardWidgetSizeSchema } from "@/features/workspace-particles/dashboard-widgets"
export { starterCards }

const key = z.string().min(1).max(180)
const membership = z.object({ id: key, group: z.object({ id: key, title: key }).nullable(), at: z.number().finite() })
const position = z.object({ id: dashboardWidgetIdSchema, hidden: z.boolean().optional(), resizeReturn: canvasResizeDisplacementSchema.optional(), x: z.number().finite(), y: z.number().finite(), at: z.number().finite() })
const groupSize = z.object({ id: key, x: z.number().finite().optional(), y: z.number().finite().optional(), width: z.number().positive().finite(), height: z.number().positive().finite(), at: z.number().finite() })
const groupTitle = z.object({ id: key, title: key, at: z.number().finite() })
const widgetSize = z.object({ id: dashboardGridWidgetIdSchema, size: dashboardWidgetSizeSchema, at: z.number().finite() })
const storedLayout = z.object({
  presetLayoutVersion: z.literal(1).optional(),
  memberships: z.array(membership).max(4096),
  positions: z.array(position).max(4),
  filesSize: dashboardFilesSizeSchema.optional(),
  widgetSizes: z.array(widgetSize).max(4).optional(),
  groupTitles: z.array(groupTitle).max(4096).optional(),
  groupSizes: z.array(groupSize).max(4096).optional(),
})
export type DashboardLayout = z.infer<typeof storedLayout>
export const emptyDashboardLayout: DashboardLayout = { memberships: [], positions: [], presetLayoutVersion: 1 }
export const homeGroup = { id: "dashboard-home", title: "Home" }

const oldHomeSlots = {
  "dashboard-team": { x: -2600, y: 0 },
  "dashboard-objectives": { x: -2332, y: 0 },
  "dashboard-activity": { x: -2600, y: 196 },
  "dashboard-files": { x: -2252, y: 196 },
}

function migrateHomeSlots(layout: DashboardLayout) {
  const slots = starterCards.map(card => {
    const saved = layout.positions.find(position => position.id === card.id)
    if (!saved || groupFor(layout, card.id)?.id !== homeGroup.id) return null
    const old = oldHomeSlots[card.id]
    return { card, saved, dx: saved.x - old.x, dy: saved.y - old.y }
  })
  // A group drag writes the same offset to every original slot. Keep its new origin.
  const [first] = slots
  const translatedGroup = first && slots.every(slot => slot?.dx === first.dx && slot.dy === first.dy)
  const moves = slots.flatMap(slot =>
    slot && (translatedGroup || (slot.dx === 0 && slot.dy === 0))
      ? [{ ...slot.saved, x: slot.card.x + slot.dx, y: slot.card.y + slot.dy }]
      : [])
  return layout.positions.map(entry => moves.find(move => move.id === entry.id) ?? entry)
}

export const dashboardLayoutSchema = storedLayout.transform((layout): DashboardLayout => {
  const positions = layout.presetLayoutVersion ? layout.positions : migrateHomeSlots(layout)
  const next: DashboardLayout = { ...layout, positions, presetLayoutVersion: 1 }
  if (!layout.presetLayoutVersion && layout.filesSize && !layout.widgetSizes?.some(entry => entry.id === "dashboard-files")) {
    next.widgetSizes = [...(layout.widgetSizes ?? []), {
      id: "dashboard-files", size: legacyFilesPreset(layout.filesSize), at: layout.filesSize.at,
    }]
  }
  return next
})

export function groupFor(layout: DashboardLayout, id: string) {
  const entry = layout.memberships.find(item => item.id === id)
  const group = entry ? entry.group : starterCards.some(card => card.id === id) ? homeGroup : null
  if (!group) return null
  const rename = layout.groupTitles?.find(item => item.id === group.id)
  return rename ? { id: group.id, title: rename.title } : group
}

export function groupMemberIds(layout: DashboardLayout, groupIds: ReadonlySet<string | undefined>) {
  const known = new Set([...starterCards.map(card => String(card.id)), ...layout.memberships.map(entry => entry.id)])
  return [...known].filter(id => {
    const group = groupFor(layout, id)
    return group && groupIds.has(group.id)
  })
}

function mergeEntries<T extends { id: string; at: number }>(current: T[], incoming: T[]) {
  const entries = new Map(current.map(entry => [entry.id, entry]))
  for (const entry of incoming) {
    if ((entries.get(entry.id)?.at ?? -Infinity) <= entry.at) entries.set(entry.id, entry)
  }
  return [...entries.values()]
}

export function mergeDashboardLayouts(current?: DashboardLayout, incoming?: DashboardLayout) {
  if (!current || !incoming) {
    const layout = current ?? incoming
    return layout ? { ...layout, presetLayoutVersion: 1 as const } : undefined
  }
  return {
    presetLayoutVersion: 1 as const,
    ...(current.filesSize || incoming.filesSize ? { filesSize:
      (incoming.filesSize?.at ?? -Infinity) >= (current.filesSize?.at ?? -Infinity) ? incoming.filesSize : current.filesSize } : {}),
    ...(current.widgetSizes || incoming.widgetSizes ? { widgetSizes: mergeEntries(current.widgetSizes ?? [], incoming.widgetSizes ?? []) } : {}),
    ...(current.groupTitles || incoming.groupTitles ? { groupTitles: mergeEntries(current.groupTitles ?? [], incoming.groupTitles ?? []) } : {}),
    ...(current.groupSizes || incoming.groupSizes ? { groupSizes: mergeEntries(current.groupSizes ?? [], incoming.groupSizes ?? []) } : {}),
    memberships: mergeEntries(current.memberships, incoming.memberships),
    positions: mergeEntries(current.positions, incoming.positions),
  }
}
