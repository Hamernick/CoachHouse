import { z } from "zod"

/** References to existing cards on the same organization board; never cloned records. */
export const storedWorkspaceToolIdSchema = z.enum([
  "organization-overview",
  "programs",
  "accelerator",
  "roadmap",
  "brand-kit",
  "economic-engine",
  "calendar",
  "communications",
  "deck",
  "atlas",
  "fiscal-sponsorship",
])
export const workspaceToolIdSchema = storedWorkspaceToolIdSchema.extract([
  "organization-overview", "programs", "deck", "fiscal-sponsorship",
])
export const workspaceToolTargetHandleSchema = z.enum([
  "workspace-card-target-left",
  "workspace-card-target-right",
  "workspace-card-target-top",
  "workspace-card-target-bottom",
])
export const workspaceToolSourceHandleSchema = z.enum([
  "workspace-card-source-left",
  "workspace-card-source-right",
  "workspace-card-source-top",
  "workspace-card-source-bottom",
])
export type WorkspaceToolId = z.infer<typeof storedWorkspaceToolIdSchema>
type ActiveWorkspaceToolId = z.infer<typeof workspaceToolIdSchema>
export const WORKSPACE_TOOL_LABELS: Record<ActiveWorkspaceToolId, string> = {
  "organization-overview": "Organization",
  programs: "Resources",
  deck: "Tasks",
  "fiscal-sponsorship": "Fiscal Sponsorship",
}
export function isWorkspaceToolId(id: string): id is ActiveWorkspaceToolId {
  return workspaceToolIdSchema.safeParse(id).success
}
export function workspaceToolLabel(id: string): string | undefined {
  return isWorkspaceToolId(id) ? WORKSPACE_TOOL_LABELS[id] : undefined
}
