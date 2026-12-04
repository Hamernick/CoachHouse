"use client"

import { createContext } from "react"

// Outside a workspace, dialogs use their normal app portal. Inside one, wait
// for its surface ref so the editor never opens over the shell during mount.
export const WorkspaceSurfaceContext = createContext<HTMLElement | null | undefined>(undefined)
