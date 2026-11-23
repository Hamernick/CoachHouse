"use client"

import type { ReactNode } from "react"
import type { ComposerCommands } from "@/lib/workspace/composer-commands"
import { usePlanningComposer } from "@/components/workspace/planning-composer-context"
import { particleChatCommands, type ManualParticleKind } from "../lib/chatkit-particle-commands"

export function ParticleChatManualCreation({ onBrowse, onCreate, children }: {
  onBrowse: (query: string) => void
  onCreate: (type: "objective" | "activity", title: string) => Promise<boolean>
  children: (commands: ComposerCommands) => ReactNode
}) {
  const planning = usePlanningComposer()
  const choose = (kind: ManualParticleKind) => planning?.choose({
    kind, maxLength: 240, submit: title => onCreate(kind === "resource" ? "activity" : kind, title),
  })
  return children(particleChatCommands(onBrowse, planning ? choose : undefined))
}
