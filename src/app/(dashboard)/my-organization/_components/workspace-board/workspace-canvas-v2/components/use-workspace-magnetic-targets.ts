import { useContext, useMemo } from "react"
import type { MagneticGroup } from "@/lib/workspace-canvas/magnetic-drag"
import { homeGroup, starterCards } from "../../workspace-dashboard-layout"
import { DashboardContext } from "./workspace-dashboard-context"
import { workspaceGroupFrameBounds } from "@/lib/workspace-canvas/group-frame"

export function useWorkspaceMagneticTargets() {
  const { layout } = useContext(DashboardContext)
  return useMemo(() => {
    const targets = new Map<string, MagneticGroup>()
    const sizes = new Map(layout.groupSizes?.map(size => [size.id, size]))
    const memberships = new Map<string, string>(starterCards.map(card => [card.id, homeGroup.id]))
    for (const { id, group } of layout.memberships) {
      if (group) memberships.set(id, group.id)
      else memberships.delete(id)
    }
    for (const [id, groupId] of memberships) {
      targets.set(id, { id: groupId, frame: box => workspaceGroupFrameBounds(box, sizes.get(groupId)) })
    }
    return (id: string) => targets.get(id)
  }, [layout.memberships, layout.groupSizes])
}
