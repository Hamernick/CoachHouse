export { WorkspaceAiComposer } from "./components/workspace-ai-composer"
export { PersonalMemorySettings } from "./components/personal-memory-settings"
export { useAiDocumentBridge } from "./hooks/document-bridge"
export type { AiDocumentTarget, AiDocumentProposal,AiDocumentApplication } from "./types"

export { SelectionAssistanceMenu } from "./components/selection-assistance-menu"
export type { ResearchTarget, ResearchResult, ResearchRequest } from "./research-types"
export { WorkspaceResearch } from "./components/workspace-research"

export type { ResearchDraft } from "./lib/research-draft"
export { applyResearchDraft } from "./lib/research-draft"

export { WorkspaceNewPlan } from "./components/workspace-new-plan"

export { ResearchDependencyVisualFixture } from "./components/research-dependency-visual-fixture"

export { ResearchBoardDropProvider } from "./components/research-board-drop"
export type { ResearchPlacement } from "./lib/research-placement"
export type { ManagedBudgetTablePlacementInput, ManagedBudgetTablePlacementResult } from "./lib/managed-budget-table-placement"

export { WorkspaceChatNavigationProvider, WorkspaceChatSidebarSlot } from "./components/chat-sidebar"
export { ManagedPlanFormAnswer } from "./components/managed-plan-form-answer"
export type { PlanFormExecution } from "./lib/managed-plan-form-step"
export { WorkspaceChatKit, WorkspaceChatKitDocuments } from "./components/workspace-chatkit"
export { placeManagedForm } from "./managed-form-canvas-action"

export { SavedPrivateFileDownload } from "./components/managed-document-version"
