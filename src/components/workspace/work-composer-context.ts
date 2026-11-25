"use client"

import { createContext, useContext, type RefCallback } from "react"
import { objectiveCommand, objectiveTitleLimit } from "@/lib/workspace/composer-commands"
import type { WorkItemActions } from "@/features/workspace-objectives/client"
import type { Particle } from "@/features/workspace-particles/client"
import { usePlanningComposer } from "./planning-composer-context"

export type WorkObjective = Extract<Particle, { type: "objective" }>
export type ComposerFileLibraryScope = { organizationId: string; userId: string; openDocuments: () => void }

export const WorkComposerContext = createContext<{
  fileLibraryScope?: ComposerFileLibraryScope
  toolbarRef?: RefCallback<HTMLDivElement>
  createObjective?: (title: string) => Promise<boolean>
  objectives?: readonly WorkObjective[]
  particles?: readonly Particle[]
  itemActions?: (objective: WorkObjective) => WorkItemActions
  pending?: boolean
  openObjective?: (id: string) => boolean
} | null>(null)

export function useWorkObjectiveCommand(commandDraft?: string) {
  const createObjective = useContext(WorkComposerContext)?.createObjective
  const planning = usePlanningComposer()
  if (!createObjective || !planning) return
  return () => planning.choose(
    { kind: "objective", command: objectiveCommand, maxLength: objectiveTitleLimit, submit: createObjective },
    commandDraft ?? (planning.intent?.command === objectiveCommand ? undefined : objectiveCommand + " "),
  )
}
