"use client"

import {
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
  useCallback,
  useRef,
} from "react"

import { saveWorkspaceNodePositionAction } from "../../_lib/workspace-actions"
import {
  logWorkspaceBoardDebug,
  summarizeWorkspaceBoardVisibility,
} from "./workspace-board-debug"
import { buildWorkspaceBoardStateWithNodePosition, isBoardStateContentEqual } from "./workspace-board-canvas-helpers"
import type {
  WorkspaceBoardState,
  WorkspaceCardId,
} from "./workspace-board-types"

export function useWorkspaceNodePositionPersistence({
  nodePositionSavePendingRef,
  allowEditing,
  boardState,
  lastPersistedBoardContentRef,
  setBoardState,
}: {
  nodePositionSavePendingRef: MutableRefObject<boolean>
  allowEditing: boolean
  boardState: WorkspaceBoardState
  lastPersistedBoardContentRef: MutableRefObject<WorkspaceBoardState>
  setBoardState: Dispatch<SetStateAction<WorkspaceBoardState>>
}) {
  const boardStateRef = useRef(boardState)
  boardStateRef.current = boardState
  const pendingNodePositionBoardStateRef = useRef<{
    boardState: WorkspaceBoardState
    previousBoardState: WorkspaceBoardState
    cardId: WorkspaceCardId
    x: number
    y: number
  } | null>(null)
  const flushNodePositionPersist = useCallback(() => {
    if (nodePositionSavePendingRef.current) return
    nodePositionSavePendingRef.current = true

    void (async () => {
      while (pendingNodePositionBoardStateRef.current) {
        const pendingNodePosition = pendingNodePositionBoardStateRef.current
        const nextBoardState = pendingNodePosition.boardState
        pendingNodePositionBoardStateRef.current = null
        logWorkspaceBoardDebug("persist_node_position_start", {
          cardId: pendingNodePosition.cardId,
          x: pendingNodePosition.x,
          y: pendingNodePosition.y,
          ...summarizeWorkspaceBoardVisibility(nextBoardState),
        })
        const response = await saveWorkspaceNodePositionAction({
          boardState: nextBoardState,
          cardId: pendingNodePosition.cardId,
          x: pendingNodePosition.x,
          y: pendingNodePosition.y,
        }).catch(() => ({ error: "Unable to save workspace layout." }))
        if (!("ok" in response)) {
          logWorkspaceBoardDebug("persist_node_position_error", {
            cardId: pendingNodePosition.cardId,
            error: response.error,
          })
          continue
        }

        logWorkspaceBoardDebug("persist_node_position_success", {
          cardId: pendingNodePosition.cardId,
          responseUpdatedAt: response.boardState.updatedAt,
          ...summarizeWorkspaceBoardVisibility(response.boardState),
        })
        // This action confirms one position, not other pending board edits.
        if (isBoardStateContentEqual(lastPersistedBoardContentRef.current, pendingNodePosition.previousBoardState)) {
          lastPersistedBoardContentRef.current = nextBoardState
        }
        setBoardState((previous) =>
          previous.updatedAt === response.boardState.updatedAt
            ? previous
            : {
                ...previous,
                updatedAt: response.boardState.updatedAt,
              }
        )
      }

      nodePositionSavePendingRef.current = false
      // Resume the full save if a failed position or another board edit is still dirty.
      setBoardState(previous => isBoardStateContentEqual(previous, lastPersistedBoardContentRef.current)
        ? previous : { ...previous })
    })()
  }, [lastPersistedBoardContentRef, nodePositionSavePendingRef, setBoardState])

  return useCallback(
    (cardId: WorkspaceCardId, x: number, y: number) => {
      if (!allowEditing) return
      const currentBoardState = boardStateRef.current
      const nextBoardState = buildWorkspaceBoardStateWithNodePosition({
        boardState: currentBoardState,
        cardId,
        x,
        y,
      })
      if (nextBoardState === currentBoardState) return

      boardStateRef.current = nextBoardState
      pendingNodePositionBoardStateRef.current = {
        boardState: nextBoardState,
        previousBoardState: currentBoardState,
        cardId,
        x,
        y,
      }
      setBoardState(nextBoardState)
      flushNodePositionPersist()
    },
    [allowEditing, flushNodePositionPersist, setBoardState]
  )
}
