import "server-only"
import type { AuthenticatedAppRequestContext } from "@/lib/auth/request-context"
import { readWorkspaceBoardForProjection } from "@/lib/organization/particle-board-read"
import { allWorkspaceStates } from "@/features/workspace-management"
import { projectStoredParticleGraphAudience } from "@/features/workspace-particles/server"
import type { PlanFormAddress } from "../lib/managed-plan-form-step"

/** A native plan can contain retained file or document material. A canvas ACL
 * alone does not authorize referencing a plan hidden by its source audience. */
export async function assertVisiblePlanFormStep(actor: AuthenticatedAppRequestContext, address: Omit<PlanFormAddress,"placementId" | "formId">, placementId?: string) {
  if (actor.activeOrg.orgId !== address.organizationId) throw new Error("Plan unavailable")
  const board = await readWorkspaceBoardForProjection(actor.supabase, address.organizationId, actor.user.id)
  const canvas = !board.error && allWorkspaceStates(board.data?.state).find(item => item.id === address.canvasId)
  if (!canvas) throw new Error("Plan unavailable")
  const graph = await projectStoredParticleGraphAudience(canvas.state.particleGraph, address.organizationId, actor.user.id)
  const objective = graph.particles.find(item => item.id === address.objectiveId && item.type === "objective")
  const plan = objective?.type === "objective" && objective.data.planning?.plans.find(item => item.id === address.planId)
  if (!plan || !plan.particleIds.includes(address.stepId) || !graph.particles.some(item => item.id === address.stepId && item.type === "decision")
    || (placementId && !graph.particles.some(item => item.id === placementId))) throw new Error("Plan unavailable")
}
