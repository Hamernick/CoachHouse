export { WorkspaceObjectivesIsland as ObjectivesIsland } from "./components/workspace-objectives-island"
export type { ObjectiveIslandTransport, ObjectiveIslandData, ObjectiveScope, ObjectiveStep } from "./island-types"

export { ObjectivePlanNode, type ObjectivePlanProjection } from "./components/objective-plan-node"
export { useObjectiveCanvas, isObjectivePlanNode } from "./hooks/use-objective-canvas"
export { ObjectivePlanViewport } from "./components/objective-plan-viewport"
export { guardObjectivePlanInteractions } from "./lib/plan-flow-guards"

export { useObjectivePlanningAccess } from "./hooks/use-objective-planning-access"

export { PlanningSidebarSurface } from "./components/planning-sidebar-surface"

export { WorkspaceObjectiveList } from "./components/workspace-objective-list"
export { ObjectiveInlineTitle } from "./components/objective-inline-title"
export { ParticleStatusLabel, ParticleStatusMark } from "./components/particle-status"
export { WorkItemMenu, type WorkItemActions } from "./components/work-item-menu"
export { WorkSidebar } from "./components/work-sidebar"
export { closedWorkView, toggleWork, projectWorkParticles, type WorkParticleView } from "./lib/work-particle-view"
export { orderedObjectives, reorderWorkOperations } from "./lib/particle-objective-order"

export { useWorkParticleMotion } from "./hooks/use-work-particle-motion"
export { useWorkParticleReveal } from "./hooks/use-work-particle-reveal"
