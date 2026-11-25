"use client"

import { createContext, useContext, type RefCallback } from "react"
import { objectiveCommand, objectiveTitleLimit } from "@/lib/workspace/composer-commands"
import { usePlanningComposer } from "./planning-composer-context"

export const WorkComposerContext = createContext<{
  toolbarRef?: RefCallback<HTMLDivElement>
  createObjective?: (title: string) => Promise<boolean>
  objectives?: readonly { id: string; title: string }[]
  openObjective?: (id: string) => boolean
} | null>(null)

export function useWorkObjectiveCommand() {
  const createObjective = useContext(WorkComposerContext)?.createObjective
  const planning = usePlanningComposer()
  if (!createObjective || !planning) return
  return () => planning.choose(
    { kind: "objective", command: objectiveCommand, maxLength: objectiveTitleLimit, submit: createObjective },
    planning.intent?.command === objectiveCommand ? undefined : objectiveCommand + " ",
  )
}
