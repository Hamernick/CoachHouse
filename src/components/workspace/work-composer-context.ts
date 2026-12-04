"use client"

import { createContext, useContext, type RefObject, type RefCallback } from "react"
import type { LibraryItem } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import { objectiveCommand, objectiveTitleLimit } from "@/lib/workspace/composer-commands"
import type { WorkItemActions } from "@/features/workspace-objectives/client"
import type { Particle } from "@/features/workspace-particles/client"
import { usePlanningComposer } from "./planning-composer-context"

export type WorkObjective = Extract<Particle, { type: "objective" }>
export type ComposerFileLibraryScope = { organizationId: string; userId: string; openDocuments: () => void }

export type CanvasChatParticle = Pick<Particle, "id" | "revision" | "title" | "type">
export type CanvasChatGroup = { groupTitle: string; particles: CanvasChatParticle[]; widgets: string[] }
export type AddParticleToChat = (particle: CanvasChatParticle | CanvasChatGroup) => string | null
export const ParticleChatDestination = createContext<RefObject<AddParticleToChat | null> | null>(null)

export type ChatFileDestination = {
  accepts: (item: LibraryItem) => boolean
  add: (item: LibraryItem) => Promise<void>
}

export type ChatPanelName = "documents" | "tools" | "tasks" | "calendar"

type ChatPanelControl = {
  buttonId: string
  panelId: string
  expanded: boolean
  trigger: HTMLButtonElement | null
  register: RefCallback<HTMLButtonElement>
  toggle: () => void
}

export const WorkspaceChatPanels = createContext<{
  activePanel: ChatPanelName | null
  accelerator: ChatPanelControl
  documents: ChatPanelControl
  taskLibraryScope: Pick<ComposerFileLibraryScope, "organizationId" | "userId">
  taskScope: string
  calendar: ChatPanelControl
  calendarHost: HTMLDivElement | null
  registerCalendarHost: RefCallback<HTMLDivElement>
  tasks: ChatPanelControl
  tools: ChatPanelControl
  chatDestination: RefObject<ChatFileDestination | null>
  host: HTMLDivElement | null
  registerHost: RefCallback<HTMLDivElement>
} | null>(null)

export const WorkComposerContext = createContext<{
  viewerId?: string
  fileLibraryScope?: ComposerFileLibraryScope
  toolbarRef?: RefCallback<HTMLDivElement>
  createObjective?: (title: string) => Promise<boolean>
  objectives?: readonly WorkObjective[]
  particles?: readonly Particle[]
  itemActions?: (objective: WorkObjective) => WorkItemActions
  pending?: boolean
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
