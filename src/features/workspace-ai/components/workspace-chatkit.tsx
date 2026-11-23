"use client"

import { usePlanningComposer } from "@/components/workspace/planning-composer-context"
import type { ComponentProps, ReactNode } from "react"
import { ManagedChatSession } from "./managed-chat-session"
import { WorkspaceAiComposer, type ComposerAssistance } from "./workspace-ai-composer"

export function WorkspaceChatKit(props: ComponentProps<typeof ManagedChatSession>) {
  return <ManagedChatSession key={JSON.stringify([props.userId, props.organizationId, props.canvasId])} {...props} />
}

export function WorkspaceChatKitDocuments({ children, organizationName, ...chat }: ComponentProps<typeof WorkspaceChatKit> & {
  children: (assistant: ComposerAssistance) => ReactNode
  organizationName?: string
}) {
  const intent = usePlanningComposer()?.intent
  return <WorkspaceAiComposer sourceScope={chat} organizationName={organizationName}>{assistant => <>
    <div hidden={assistant.active && !intent}><WorkspaceChatKit {...chat} openDocument={assistant.openDocument} /></div>
    {!intent && (assistant.active ? children(assistant) : assistant.panel)}
  </>}</WorkspaceAiComposer>
}
