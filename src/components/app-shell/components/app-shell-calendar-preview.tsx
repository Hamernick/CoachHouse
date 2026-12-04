"use client"

import { useState } from "react"
import { AppShellCalendarAction } from "./app-shell-calendar-action"
import { CalendarComposerProvider } from "../calendar-composer-slot"
import { ChatComposerPlaceholder } from "@/components/workspace/workspace-chat-loading"
import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer"

export function AppShellCalendarPreview() {
  const [open, setOpen] = useState(false)
  const [clicks, setClicks] = useState(0)
  return (
    <CalendarComposerProvider>
      <header className="flex justify-end">
        <AppShellCalendarAction placement="composer" />
      </header>
      <ChatComposerPlaceholder contextBar />
      <Drawer open={open} onOpenChange={setOpen} modal={false} handleOnly>
        <DrawerTrigger asChild>
          <Button variant="outline">Open workspace drawer</Button>
        </DrawerTrigger>
        <DrawerContent className="h-48 p-4">
          <DrawerTitle>Workspace drawer</DrawerTitle>
          <DrawerDescription>Calendar interaction fixture</DrawerDescription>
          <Button onClick={() => setClicks((value) => value + 1)}>
            Workspace action ({clicks})
          </Button>
        </DrawerContent>
      </Drawer>
    </CalendarComposerProvider>
  )
}
