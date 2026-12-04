"use client"
import { useContext, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import { WorkspaceCanvasChatContext } from "./workspace-canvas-chat"
import { PlanningComposerProvider, usePlanningComposer } from "@/components/workspace/planning-composer-context"
import { PlanningSidebarSurface } from "@/features/workspace-objectives/client"

/** Feed expansion does not change the anchored input or conversation dimensions. */
export function WorkspaceChatPlanning({ children, planning, scopeKey = "local" }: { children: ReactNode; planning?: ReactNode; scopeKey?: string }) {
  const anchored = useContext(WorkspaceCanvasChatContext)
  const sharedComposer = usePlanningComposer()
  const content = <div className="relative">
    {children}
    {planning && <div data-workspace-chat-planning className={cn("nodrag nopan nowheel mt-1 pointer-events-auto", anchored ? "absolute inset-x-2.5 top-full" : "mx-2.5")}>
      <PlanningSidebarSurface columns>{planning}</PlanningSidebarSurface>
    </div>}
  </div>
  return sharedComposer ? content : <PlanningComposerProvider key={scopeKey}>{content}</PlanningComposerProvider>
}
