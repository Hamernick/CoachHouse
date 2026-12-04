import { describe, expect, it, vi } from "vitest"
import { timelineModuleDetails } from "@/lib/modules/detail-rows"
import { getClassModulesForUser } from "@/lib/modules/service"

const mocks = vi.hoisted(() => ({
  layout: vi.fn(),
  content: vi.fn(),
  context: vi.fn(),
  milestone: vi.fn().mockResolvedValue({ ok: true }),
  after: vi.fn<(callback: () => Promise<void>) => void>(),
}))
vi.mock("@/lib/auth/request-context", () => ({ resolveOptionalAuthenticatedAppContext: mocks.context }))
vi.mock("next/server", () => ({ after: mocks.after }))
vi.mock("@/lib/user-journey", () => ({ trackUserJourneyMilestone: mocks.milestone }))
vi.mock("@/components/app-shell/dashboard-layout-state", () => ({ resolveDashboardLayoutState: mocks.layout }))
vi.mock("@/app/(dashboard)/my-organization/_lib/my-organization-page-content", () => ({ default: mocks.content }))
vi.mock("@/lib/performance/server-timing", () => ({ measureServerStep: (_name: string, work: () => unknown) => work() }))
import WorkspacePage from "@/app/(dashboard)/workspace/page"

describe("workspace loading", () => {
  it("starts authenticated page content while layout data is still pending", async () => {
    let release!: (value: { userPresent: boolean; isAdmin: boolean }) => void
    mocks.layout.mockReturnValue(new Promise(resolve => { release = resolve }))
    mocks.content.mockResolvedValue("workspace content")
    const page = WorkspacePage({})
    expect(mocks.content).toHaveBeenCalledOnce()
    release({ userPresent: true, isAdmin: true })
    expect(await page).toBe("workspace content")
    expect(mocks.after).not.toHaveBeenCalled()
  })

  it("returns the signed-in member board before recording its view", async () => {
    mocks.content.mockResolvedValueOnce("workspace content")
    mocks.layout.mockResolvedValueOnce({ userPresent: true, isAdmin: false, showMemberWorkspace: true })
    mocks.context.mockResolvedValueOnce({ user: { id: "member" }, activeOrg: { orgId: "org" } })

    expect(await WorkspacePage({})).toBe("workspace content")
    expect(mocks.milestone).not.toHaveBeenCalled()
    expect(mocks.after).toHaveBeenCalledOnce()
    await mocks.after.mock.calls[0][0]()
    expect(mocks.milestone).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      userId: "member", orgId: "org",
      eventName: "workspace_viewed", checkpoint: "workspace_first_viewed",
    }))
  })

  it("shares three lesson-detail queries across classes and isolates the signed-in user's submissions", async () => {
    const from = vi.fn((table: string) => {
      const query = {
        select: () => query,
        eq: (field: string, value: string) => {
          expect([table, field, value]).toEqual(["assignment_submissions", "user_id", "viewer"])
          return query
        },
        in: (field: string, ids: string[]) => {
          expect(field).toBe("module_id")
          return { returns: async () => ({ data: ids.map(module_id => ({ module_id })), error: null }) }
        },
      }
      return query
    })
    const read = timelineModuleDetails({ from } as never, "viewer", ["first", "second"])
    const [first, second] = await Promise.all([read(["first"]), read(["second"])])
    expect(from).toHaveBeenCalledTimes(3)
    for (const result of first) expect(result.data).toEqual([{ module_id: "first" }])
    for (const result of second) expect(result.data).toEqual([{ module_id: "second" }])
  })

  it("skips unused progress queries while preserving published lesson content", async () => {
    const classRow = { id: "class", title: "Formation", is_published: true, modules: [
      { id: "lesson", idx: 1, slug: "lesson", title: "Lesson", is_published: true, content_md: "Notes" },
      { id: "draft", idx: 2, slug: "draft", title: "Draft", is_published: false },
    ] }
    const tables: string[] = []
    const from = (table: string) => {
      tables.push(table)
      const chain = {
        select: () => chain, eq: () => chain, in: () => chain,
        maybeSingle: async () => ({ data: classRow, error: null }),
        returns: async () => ({ data: table === "module_progress" ? [{ module_id: "lesson", status: "completed" }] : [], error: null }),
      }
      return chain
    }
    const args = { classSlug: "formation", userId: "viewer", supabase: { from } as never }
    const complete = await getClassModulesForUser(args)
    expect(tables).toContain("module_progress")
    tables.length = 0
    const timeline = await getClassModulesForUser({ ...args, includeProgress: false })
    expect(tables).not.toContain("module_progress")
    expect(timeline.modules).toEqual(complete.modules)
    expect(timeline.modules.map(module => module.id)).toEqual(["lesson"])
    expect(timeline.modules[0].contentMd).toBe("Notes")
    expect(timeline.progressMap).toEqual({})
    expect(complete.progressMap.lesson).toBe("completed")
  })
})
