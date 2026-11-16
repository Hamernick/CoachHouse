"use client"

import { useMemo } from "react"
import RotateCcwIcon from "lucide-react/dist/esm/icons/rotate-ccw"
import type { AppShellAccountMenuAction } from "@/components/app-shell/account-menu-actions-context"

export function useWorkspaceTutorialRestartAccountMenuAction({
  showTutorialRestart,
  onTutorialRestart,
}: {
  showTutorialRestart: boolean
  onTutorialRestart: () => void
}) {
  return useMemo<AppShellAccountMenuAction | null>(
    () =>
      showTutorialRestart
        ? {
            id: "workspace-tutorial-restart",
            label: "Restart guide",
            icon: RotateCcwIcon,
            onSelect: onTutorialRestart,
            priority: 20,
            visibility: "platform-admin",
          }
        : null,
    [onTutorialRestart, showTutorialRestart]
  )
}

