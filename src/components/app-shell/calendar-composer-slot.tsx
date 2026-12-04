"use client"

import { useContext } from "react"
import { WorkspaceChatPanels } from "@/components/workspace/work-composer-context"
import { AppShellCalendarAction } from "./components/app-shell-calendar-action"
import { RegisterCalendarHost } from "./calendar-composer-context"

export { CalendarComposerProvider } from "./calendar-composer-context"

export function ComposerCalendarSlot() {
  const register = useContext(RegisterCalendarHost)
  const panels = useContext(WorkspaceChatPanels)
  if (!register) return null
  return <div ref={register} data-chat-calendar-slot={panels ? true : undefined} className="ml-auto flex shrink-0 items-center empty:hidden">
    {panels && <AppShellCalendarAction placement="chat" />}
  </div>
}
