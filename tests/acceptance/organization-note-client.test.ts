import { describe, expect, it } from "vitest"
import { noteDocumentSchema } from "@/features/workspace-particles/lib/particle-notes"

const organizationId = "00000000-0000-4000-8000-000000000001"
const noteId = "00000000-0000-4000-8000-000000000002"
const entry = { id: `organization-note:${noteId}`, title: "Native note", summary: "", updatedAt: "2026-11-14T12:00:00.000Z" }

describe("independent note library identity", () => {
  it("keeps organization sources distinct from legacy particle and personal notes", () => {
    const source = { kind: "organization_note", organizationId, noteId }
    expect(noteDocumentSchema.parse({ ...entry, source }).source).toEqual(source)
    expect(noteDocumentSchema.parse({ ...entry, source: { kind: "workspace_note", id: noteId } }).source).toEqual({ kind: "workspace_note", id: noteId })
    expect(noteDocumentSchema.parse({ ...entry, source: { kind: "module_note", moduleId: "lesson-one" } }).source).toEqual({ kind: "module_note", moduleId: "lesson-one" })
  })

  it("rejects a particle address or injected content in an independent source reference", () => {
    for (const source of [
      { kind: "organization_note", id: noteId },
      { kind: "organization_note", organizationId, noteId, content: "Untrusted body" },
      { kind: "workspace_note", organizationId, noteId },
    ]) expect(noteDocumentSchema.safeParse({ ...entry, source }).success).toBe(false)
  })
})
