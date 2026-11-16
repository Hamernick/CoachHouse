import { cn } from "@/lib/utils"
import { WORKSPACE_PARTICLE_CHROME } from "@/components/workspace/workspace-particle-chrome"

const CARD_SURFACE_ICON_BUTTON_HOVER_CLASS_NAME =
  "[&_[data-slot=button]:hover]:!bg-background [&_[data-slot=button]:hover]:!text-foreground"
export const CARD_SURFACE_TITLE_CLASS_NAME =
  "text-foreground truncate text-lg font-semibold tracking-tight"

export function resolveHeaderClassName({
  compact,
  surface,
  presentationMode,
  compactTitleBottomGap,
  showHeaderCopy,
  canEdit,
  isCanvasFullscreen,
}: {
  compact: boolean
  surface: "frame" | "card"
  presentationMode: boolean
  compactTitleBottomGap: boolean
  canEdit: boolean
  isCanvasFullscreen: boolean
  showHeaderCopy: boolean
}) {
  return cn(
    compact
      ? cn(
          WORKSPACE_PARTICLE_CHROME.header,
          "relative",
          WORKSPACE_PARTICLE_CHROME.headerControls
        )
      : surface === "card"
        ? "relative -mt-1 flex flex-col gap-2 px-3 pt-0 pb-2"
        : "px-4 pt-3 pb-2",
    !compact &&
      surface === "frame" &&
      (presentationMode ? "space-y-1.5 px-3.5 pt-2.5 pb-1.5" : "space-y-2"),
    !compact &&
      surface === "card" &&
      presentationMode &&
      "gap-1.5 px-3.5 pt-2.5 pb-1.5",
    surface === "card" && CARD_SURFACE_ICON_BUTTON_HOVER_CLASS_NAME,
    !compact &&
      compactTitleBottomGap &&
      !presentationMode &&
      showHeaderCopy &&
      "pb-1.5",
    !compact &&
      !showHeaderCopy &&
      (presentationMode ? "pt-2 pb-1" : "pt-2.5 pb-1"),
    canEdit &&
      !presentationMode &&
      !isCanvasFullscreen &&
      "workspace-card-drag-handle cursor-grab select-none active:cursor-grabbing"
  )
}

