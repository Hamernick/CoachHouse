"use client"

import { useSyncExternalStore, type ReactNode } from "react"

const subscribe = () => () => {}
const client = () => false
const server = () => true

/** Document bootstrap scripts have already run when React recovers or remounts the root. */
export function InitialDocument({ children }: { children: ReactNode }) {
  const initial = useSyncExternalStore(subscribe, client, server)
  return initial ? children : null
}
