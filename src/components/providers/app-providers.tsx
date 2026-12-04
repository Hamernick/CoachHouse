"use client"

import type { ReactNode } from "react"
import { ClientToaster } from "./client-toaster"
import { NuqsAdapter } from "nuqs/adapters/next/app"

import { ThemeProvider } from "@/components/providers/theme-provider"
import { FocusModality } from "@/components/providers/focus-modality"
import { PageHealthReporter } from "@/components/providers/page-health-reporter"

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <NuqsAdapter>
        <FocusModality />
        <ClientToaster />
        <PageHealthReporter />
        {children}
      </NuqsAdapter>
    </ThemeProvider>
  )
}
