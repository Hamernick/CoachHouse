import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

const ROOT = process.cwd()

function readSource(relativePath: string) {
  return readFileSync(join(ROOT, relativePath), "utf8")
}

describe("workspace board state actions", () => {
  it("saves layout and position without invalidating the workspace page", () => {
    const source = readSource("src/app/(dashboard)/my-organization/_lib/workspace-actions.ts")
    const saves = source.slice(source.indexOf("export async function saveWorkspaceBoardStateAction"),
      source.indexOf("export async function completeWorkspaceCanvasTutorialAction"))
    expect(saves.match(/return persistWorkspaceBoardState\(/g)).toHaveLength(2)
    expect(saves).not.toMatch(/revalidatePath|revalidateWorkspaceBoardRoutes/)
  })

  it("uses dedicated node-position persistence for dropped canvas nodes", () => {
    const actionSource = readSource(
      "src/app/(dashboard)/my-organization/_lib/workspace-actions.ts"
    )
    const canvasSource = readSource(
      "src/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-canvas.tsx"
    )
    const positionPersistenceSource = readSource(
      "src/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-canvas-node-position-persistence.ts"
    )

    expect(actionSource).toContain("saveWorkspaceNodePositionAction")
    expect(actionSource).toContain(
      "buildWorkspaceBoardStateWithPersistedNodePosition"
    )
    expect(actionSource).toContain("mergeNewerPersistedWorkspaceNodeState")
    expect(actionSource).toContain(
      "normalizeWorkspaceBoardState(input.boardState)"
    )
    expect(canvasSource).toContain("useWorkspaceNodePositionPersistence")
    expect(positionPersistenceSource).toContain(
      "saveWorkspaceNodePositionAction"
    )
    expect(positionPersistenceSource).toContain("boardState: nextBoardState")
    expect(positionPersistenceSource).toContain(
      "const response = await saveWorkspaceNodePositionAction"
    )
  })

  it("aligns board layout persistence with platform-admin client edit access", () => {
    const actionSource = readSource(
      "src/app/(dashboard)/my-organization/_lib/workspace-actions.ts"
    )
    const pageSource = readSource(
      "src/app/(dashboard)/my-organization/_lib/my-organization-page-content.tsx"
    )

    expect(pageSource).toContain(
      "const canEdit = isAdmin || canEditOrganization(role)"
    )
    expect(actionSource).toContain("async function canEditWorkspaceLayout")
    expect(actionSource).toContain('profile?.role === "admin"')
    expect(actionSource).toContain(
      "const canEditLayout = await canEditWorkspaceLayout"
    )
    expect(actionSource).not.toContain(
      "if (!canEditOrganization(activeOrg.role)) {"
    )
  })
})
