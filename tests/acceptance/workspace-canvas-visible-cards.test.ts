import { describe, expect, it } from "vitest"

import { resolveVisibleWorkspaceCanvasCardIds } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-surface-v2-visible-cards"

describe("workspace canvas visible cards", () => {
  it("supports every existing board tool in the live canvas card set", () => {
    const visibleCardIds = resolveVisibleWorkspaceCanvasCardIds([])

    expect(visibleCardIds).toEqual(["organization-overview", "programs", "deck", "fiscal-sponsorship"])
  })

  it("still respects hidden-card filtering for the remaining live canvas cards", () => {
    const visibleCardIds = resolveVisibleWorkspaceCanvasCardIds([
      "roadmap",
      "deck",
      "communications",
      "fiscal-sponsorship",
    ])

    expect(visibleCardIds).not.toContain("roadmap")
    expect(visibleCardIds).not.toContain("deck")
    expect(visibleCardIds).not.toContain("communications")
    expect(visibleCardIds).not.toContain("fiscal-sponsorship")
    expect(visibleCardIds).toContain("programs")
  })
})
