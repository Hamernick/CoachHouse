import type { WorkspaceBoardState } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-types"

async function save(kind: string, boardState: WorkspaceBoardState) {
  const response = await fetch("/__fixture/board-save/" + kind, { method: "POST", body: JSON.stringify(boardState) })
  return response.json()
}
export const saveWorkspaceBoardStateAction = (boardState: WorkspaceBoardState) => save("layout", boardState)
export const saveWorkspaceNodePositionAction = ({ boardState }: { boardState: WorkspaceBoardState }) => save("position", boardState)
export const completeWorkspaceCanvasTutorialAction = () => { throw new Error("Outside save fixture") }
export const resetWorkspaceCanvasTutorialAction = completeWorkspaceCanvasTutorialAction
