"use client"

import { createContext, useContext, type RefCallback } from "react"
import { usePlanningComposer } from "./planning-composer-context"

export const WorkComposerContext = createContext<{
  toolbarRef?: RefCallback<HTMLDivElement>
  createObjective?: (title: string) => Promise<boolean>
} | null>(null)

export function useWorkObjectiveCommand() {
  const createObjective = useContext(WorkComposerContext)?.createObjective
  const planning = usePlanningComposer()
  if (!createObjective || !planning) return
  return (title?: string) => planning.choose(
    { kind: "objective", maxLength: 240, submit: createObjective },
    title ?? (planning.intent?.kind === "objective" ? undefined : ""),
  )
}
