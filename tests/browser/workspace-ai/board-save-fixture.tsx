import { useRef, useState } from "react"
import { Toaster } from "sonner"
import { buildDefaultBoardState } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-layout"
import { useWorkspaceNodePositionPersistence } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-canvas-node-position-persistence"
import { usePersistWorkspaceBoardState } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-canvas-state"

export function BoardSaveFixture() {
  const [boardState, setBoardState] = useState(() => {
    const saved = localStorage.getItem("saved-board")
    return saved ? JSON.parse(saved) as ReturnType<typeof buildDefaultBoardState> : buildDefaultBoardState()
  })
  const lastPersistedBoardContentRef = useRef(boardState)
  const persistRequestIdRef = useRef(0)
  const nodePositionSavePendingRef = useRef(false)
  const props = { nodePositionSavePendingRef, allowEditing: true, boardState, setBoardState, lastPersistedBoardContentRef }
  const move = useWorkspaceNodePositionPersistence(props)
  usePersistWorkspaceBoardState({ ...props, persistRequestIdRef })
  const node = boardState.nodes[0]
  return <><button onClick={() => move(node.id, node.x + 30, node.y)}>Move card</button>
    <output>{node.x}</output><Toaster /></>
}
