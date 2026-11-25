"use client"

import { createContext, type RefCallback } from "react"

export const WorkComposerToolbarContext = createContext<RefCallback<HTMLDivElement> | null>(null)
