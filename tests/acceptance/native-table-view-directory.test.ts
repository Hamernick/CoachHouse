import { describe, expect, it } from "vitest"
import { dataViewCommandSchema, nativeTableViewDirectorySchema } from "@/features/workspace-data-views/lib/schema"

const id = (value: number) => `10000000-0000-4000-8000-${String(value).padStart(12, "0")}`
const view = (value: number) => ({ viewId: id(value), tableId: id(300), name: "Saved view", tableName: "Shared table", viewRevision: 2, source: "table" as const })
const page = () => ({ organizationId: id(1), actorId: id(2), views: [view(10)], nextCursor: null as string | null })

describe("native saved-view directory contract", () => {
  it("accepts an organization-scoped directory without a canvas or invented view ID", () => {
    expect(dataViewCommandSchema.parse({ action: "native_table_views", organizationId: id(1) }))
      .toEqual({ action: "native_table_views", organizationId: id(1), cursor: null })
    expect(dataViewCommandSchema.parse({ action: "native_table_views", organizationId: id(1), cursor: id(50) }).action).toBe("native_table_views")
  })
  it("rejects caller authority, alternate sources and malformed pagination", () => {
    for (const extra of [{ actorId: id(2) }, { role: "admin" }, { viewId: id(3) }, { canvasId: id(4) }, { source: "sheets" }, { cursor: "private-token" }, { limit: 500 }]) {
      expect(dataViewCommandSchema.safeParse({ action: "native_table_views", organizationId: id(1), ...extra }).success).toBe(false)
    }
  })
  it("keeps saved view and table identities distinct and permits several views of one source", () => {
    expect(nativeTableViewDirectorySchema.parse({ ...page(), views: [view(10), view(11)] }).views).toHaveLength(2)
    expect(nativeTableViewDirectorySchema.parse({ ...page(), views: [] }).nextCursor).toBeNull()
  })
  it("rejects duplicate, unsorted, foreign-source or content-bearing entries", () => {
    for (const views of [[view(10), view(10)], [view(11), view(10)], [{ ...view(10), source: "responses" }], [{ ...view(10), rows: [] }], [{ ...view(10), viewRevision: 0 }]]) {
      expect(nativeTableViewDirectorySchema.safeParse({ ...page(), views }).success).toBe(false)
    }
  })
  it("requires bounded pages and a last-entry cursor only when a next page exists", () => {
    const views = Array.from({ length: 50 }, (_, index) => view(index + 10))
    expect(nativeTableViewDirectorySchema.parse({ ...page(), views, nextCursor: id(59) }).nextCursor).toBe(id(59))
    for (const bad of [{ views: [...views, view(60)], nextCursor: null }, { views, nextCursor: id(58) }, { views: [view(10)], nextCursor: id(10) }]) {
      expect(nativeTableViewDirectorySchema.safeParse({ ...page(), ...bad }).success).toBe(false)
    }
  })
})
