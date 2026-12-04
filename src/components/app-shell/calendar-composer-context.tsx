"use client"

import { createContext, useContext, useState, type ReactNode } from "react"

const CalendarHost = createContext<HTMLDivElement | null>(null)
export const RegisterCalendarHost = createContext<((node: HTMLDivElement | null) => void) | null>(null)

export function CalendarComposerProvider({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  return <RegisterCalendarHost.Provider value={setHost}>
    <CalendarHost.Provider value={host}>{children}</CalendarHost.Provider>
  </RegisterCalendarHost.Provider>
}

export function useCalendarComposerHost() {
  return useContext(CalendarHost)
}
