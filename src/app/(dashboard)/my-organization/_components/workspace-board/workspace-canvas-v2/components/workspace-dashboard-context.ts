"use client"

import { createContext, useCallback, useContext } from "react"
import type { WorkspaceNodeState } from "../../workspace-board-types"
import type { ParticleCommit } from "@/features/workspace-particles/types"
import { starterCards, emptyDashboardLayout, type DashboardLayout } from "../../workspace-dashboard-layout"

export type ConfirmedBoardPlacements = NonNullable<ParticleCommit["boardPlacements"]>

export const DashboardContext = createContext<{
  boardNodes?: readonly WorkspaceNodeState[]
  layout: DashboardLayout
  update: (patch: DashboardLayout) => void
  waitForBoardPlacements?: () => Promise<boolean>
  canArrangeBoardPlacements?: (legacyId?: string) => boolean
  canCommitBoardPlacements?: (legacyId?: string) => boolean
  onBoardPlacements?: (placements: ConfirmedBoardPlacements) => void
}>({
  layout: emptyDashboardLayout,
  update: (_patch: DashboardLayout) => {},
})

export function useDashboardPlacement() {
  const { layout, update } = useContext(DashboardContext)
  return useCallback((card: typeof starterCards[number], visible: boolean, point?: { x: number; y: number }) => {
    const previous = layout.positions.find(entry => entry.id === card.id)
    const { x, y } = point ?? previous ?? card
    update({ memberships: [], positions: [{ id: card.id, x, y, hidden: !visible, at: Date.now() }] })
  }, [layout, update])
}
