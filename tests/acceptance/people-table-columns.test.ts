import { readFileSync } from "node:fs"

import { beforeEach, describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import type { PersonRow } from "@/components/people/people-table-types"

describe("people table columns", () => {
  it("labels the person category column as Relationship", () => {
    const source = readFileSync("src/components/people/people-table-columns.tsx", "utf8")

    expect(source).toContain('accessorKey: "category"')
    expect(source).toContain('header: "Relationship"')
    expect(source).not.toContain('header: "Category"')
  })
})


const mocks = vi.hoisted(() => ({
  columns: vi.fn((_args: unknown) => []), upsert: vi.fn(), refresh: vi.fn(),
  pending: undefined as Promise<unknown> | undefined,
}))
vi.mock("react", async original => ({
  ...await original<typeof import("react")>(),
  useTransition: () => [false, (callback: () => Promise<unknown>) => { mocks.pending = callback() }],
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }))
vi.mock("@/actions/people", () => ({ upsertPersonAction: mocks.upsert, deletePersonAction: vi.fn() }))
vi.mock("@/lib/toast", () => ({ toast: { loading: vi.fn(), error: vi.fn(), success: vi.fn() } }))
vi.mock("@/components/app-shell/right-rail", () => ({ RightRailSlot: () => null }))
vi.mock("@/components/people/create-person-dialog", () => ({ CreatePersonDialog: () => null }))
vi.mock("@/components/people/people-table-columns", () => ({ buildPeopleTableColumns: mocks.columns }))
vi.mock("@/components/people/people-table-controls", () => ({ PeopleTableControls: () => null }))
vi.mock("@/components/people/people-table-grid", () => ({ PeopleTableGrid: () => null }))
vi.mock("@/components/people/people-table-pagination", () => ({ PeopleTablePagination: () => null }))
import { PeopleTable } from "@/components/people/people-table"

beforeEach(() => { vi.clearAllMocks(); mocks.pending = undefined })
it("submits the displayed manager-edit revision, refreshes on conflict, and uses the refreshed record on retry", async () => {
  const person: PersonRow = { id: "person-1", name: "Original", title: "Coordinator", email: "old@example.test", category: "staff", image: null, reportsToId: null,
    contactMetadata: { schemaVersion: 1, revision: 1, updatedAt: "2026-11-19T00:00:00Z", provenance: {} } }
  const render = (row: PersonRow) => {
    renderToStaticMarkup(createElement(PeopleTable, { people: [row], globalFilter: "", categoryFilter: "all" }))
    return mocks.columns.mock.lastCall?.[0] as unknown as { onManagerChange: (person: PersonRow, id: string | null) => void }
  }
  mocks.upsert.mockResolvedValueOnce({ error: "This contact changed while you were editing. Reopen it before saving." })
  render(person).onManagerChange(person, "manager-1")
  await mocks.pending
  expect(mocks.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ id: "person-1", expectedRevision: 1, reportsToId: "manager-1" }))
  expect(mocks.refresh).toHaveBeenCalledTimes(1)
  const current = { ...person, name: "Updated elsewhere", email: "current@example.test", contactMetadata: { ...person.contactMetadata!, revision: 2 } }
  mocks.upsert.mockResolvedValueOnce({ ok: true, id: person.id })
  render(current).onManagerChange(current, "manager-1")
  await mocks.pending
  expect(mocks.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ expectedRevision: 2, name: "Updated elsewhere", email: "current@example.test", reportsToId: "manager-1" }))
  expect(mocks.refresh).toHaveBeenCalledTimes(2)
})
it("uses revision zero for an unchanged legacy contact", async () => {
  const person: PersonRow = { id: "legacy", name: "Legacy", category: "staff", image: null, reportsToId: null }
  mocks.upsert.mockResolvedValue({ ok: true, id: person.id })
  renderToStaticMarkup(createElement(PeopleTable, { people: [person], globalFilter: "", categoryFilter: "all" }))
  const callbacks = mocks.columns.mock.lastCall?.[0] as unknown as { onManagerChange: (person: PersonRow, id: string | null) => void }
  callbacks.onManagerChange(person, null)
  await mocks.pending
  expect(mocks.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ expectedRevision: 0, reportsToId: null }))
})
