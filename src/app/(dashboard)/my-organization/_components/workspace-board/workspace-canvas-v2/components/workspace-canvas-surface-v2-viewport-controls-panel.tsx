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
  inTopRail = false,
}: {
  tutorialCalendarButtonCallout?: { title: string; instruction: string } | null
  onTutorialCalendarButtonComplete?: (() => void) | undefined
  onZoomIn: () => void
  onZoomOut: () => void
  inTopRail?: boolean
}) {
  useRegisterAppShellCalendarTutorial({
    tutorialCalendarButtonCallout: tutorialCalendarButtonCallout ?? null,
    onTutorialCalendarButtonComplete,
  })

  return (
    <div
      data-workspace-canvas-viewport-controls="true"
      className={inTopRail ? styles.viewportControlsRail : "pointer-events-none absolute right-2 bottom-[84px] z-50 flex items-start justify-end group-has-[[data-workspace-canvas-drawer-fullscreen=true]]/workspace-canvas-surface:hidden group-has-[[data-workspace-window-maximized=true]]/workspace-canvas-surface:hidden md:top-2 md:bottom-auto"}
    >
      <div className={`canvas-glass canvas-planning-material pointer-events-auto flex items-center gap-1 rounded-full border p-1 ${styles.viewportControlsSurface}`}>
        <Button
          type="button"
          variant="ghost"
          size="icon"

          className={inTopRail ? styles.viewportButton : "relative h-8 w-11 touch-manipulation rounded-full after:absolute after:inset-x-0 after:-inset-y-1.5 md:w-8 md:after:hidden"}
          onClick={onZoomOut}
          aria-label="Zoom out"
          title="Zoom out"
        >
          <MinusIcon className="h-4 w-4" aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"

          className={inTopRail ? styles.viewportButton : "relative h-8 w-11 touch-manipulation rounded-full after:absolute after:inset-x-0 after:-inset-y-1.5 md:w-8 md:after:hidden"}
          onClick={onZoomIn}
          aria-label="Zoom in"
          title="Zoom in"
        >
          <PlusIcon className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </div>
  )
}
