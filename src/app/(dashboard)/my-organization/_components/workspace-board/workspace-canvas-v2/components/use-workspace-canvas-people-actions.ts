import { useCallback, useMemo, type DragEvent } from "react"
import {
  hasWorkspaceCanvasPersonDragPayload,
  readWorkspaceCanvasPersonDragPayload,
} from "./workspace-canvas-people-dnd"
import type { useWorkspaceParticleLibrary } from "./use-workspace-particle-library"
import type { WorkspaceCanvasSurfaceV2ViewProps } from "./workspace-canvas-surface-v2-view-types"

export function useWorkspaceCanvasPeopleActions(
  { peopleCanvasInteractionEnabled, onWorkspacePersonDropToCanvas,
    onAddWorkspacePeopleToCanvas, onRemoveWorkspacePersonFromCanvas }: Pick<WorkspaceCanvasSurfaceV2ViewProps,
    "peopleCanvasInteractionEnabled" |
    "onWorkspacePersonDropToCanvas" |
    "onAddWorkspacePeopleToCanvas" |
    "onRemoveWorkspacePersonFromCanvas">,
  library: ReturnType<typeof useWorkspaceParticleLibrary>,
  flowFrameContainer: HTMLDivElement | null,
) {
  const handleCanvasDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (library.dragOver(event)) return
      if (!hasWorkspaceCanvasPersonDragPayload(event.dataTransfer)) return
      if (!peopleCanvasInteractionEnabled) return

      event.preventDefault()
      event.dataTransfer.dropEffect = "copy"
    },
    [peopleCanvasInteractionEnabled, library]
  )
  const handleCanvasDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (library.drop(event)) return
      const personIds = readWorkspaceCanvasPersonDragPayload(event.dataTransfer)
      if (personIds.length === 0) return

      event.preventDefault()
      event.stopPropagation()
      if (personIds.length === 1) {
        const personId = personIds[0]
        if (!personId) return

        onWorkspacePersonDropToCanvas({
          personId,
          clientX: event.clientX,
          clientY: event.clientY,
        })
        return
      }

      onAddWorkspacePeopleToCanvas({
        intent: "drop",
        personIds,
        clientX: event.clientX,
        clientY: event.clientY,
      })
    },
    [onAddWorkspacePeopleToCanvas, onWorkspacePersonDropToCanvas, library]
  )
  const handleAddWorkspacePeopleToCanvas = useCallback(
    (personIds: string[]) => {
      if (
        !peopleCanvasInteractionEnabled ||
        !flowFrameContainer ||
        personIds.length === 0
      ) {
        return 0
      }

      const frameRect = flowFrameContainer.getBoundingClientRect()
      return onAddWorkspacePeopleToCanvas({
        personIds,
        clientX: frameRect.left + frameRect.width / 2,
        clientY: frameRect.top + frameRect.height / 2,
      })
    },
    [
      flowFrameContainer,
      onAddWorkspacePeopleToCanvas,
      peopleCanvasInteractionEnabled,
    ]
  )

  const peopleCanvasActions = useMemo(
    () => ({
      add: handleAddWorkspacePeopleToCanvas,
      remove: onRemoveWorkspacePersonFromCanvas,
    }),
    [handleAddWorkspacePeopleToCanvas, onRemoveWorkspacePersonFromCanvas]
  )
  return { handleCanvasDragOver, handleCanvasDrop, peopleCanvasActions }
}
