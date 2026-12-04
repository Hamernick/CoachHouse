"use client"

import MinusIcon from "lucide-react/dist/esm/icons/minus"
import PlusIcon from "lucide-react/dist/esm/icons/plus"

import { useRegisterAppShellCalendarTutorial } from "@/components/app-shell/calendar-action-context"

import { Button } from "@/components/ui/button"
import styles from "./workspace-dock.module.css"

export function WorkspaceCanvasSurfaceV2ViewportControls({
  tutorialCalendarButtonCallout,
  onTutorialCalendarButtonComplete,
  onZoomIn,
  onZoomOut,
}: {
  tutorialCalendarButtonCallout?: { title: string; instruction: string } | null
  onTutorialCalendarButtonComplete?: (() => void) | undefined
  onZoomIn: () => void
  onZoomOut: () => void
}) {
  useRegisterAppShellCalendarTutorial({
    tutorialCalendarButtonCallout: tutorialCalendarButtonCallout ?? null,
    onTutorialCalendarButtonComplete,
  })

  return (
    <div
      data-workspace-canvas-viewport-controls="true"
      role="group"
      aria-label="Canvas zoom"
      className="pointer-events-none absolute right-2 bottom-2 z-10 group-has-[[data-workspace-canvas-drawer-fullscreen=true]]/workspace-canvas-surface:hidden group-has-[[data-workspace-window-maximized=true]]/workspace-canvas-surface:hidden"
    >
      <div className={`canvas-glass canvas-planning-material pointer-events-auto flex flex-col items-center gap-1 rounded-full border px-px py-1 ${styles.viewportControlsSurface}`}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={styles.viewportButton}
          onClick={onZoomIn}
          aria-label="Zoom in"
          title="Zoom in"
        >
          <PlusIcon className="h-4 w-4" aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={styles.viewportButton}
          onClick={onZoomOut}
          aria-label="Zoom out"
          title="Zoom out"
        >
          <MinusIcon className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </div>
  )
}
