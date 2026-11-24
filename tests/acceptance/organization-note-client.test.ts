import { beforeEach, describe, expect, it, vi } from "vitest"
import { noteDocumentSchema } from "@/features/workspace-particles/lib/particle-notes"
import { createOrganizationNote, NoteAccessError, NoteSaveError, readNote, writeNote } from "@/features/workspace-particles/lib/note-editor-client"

const action = vi.hoisted(() => vi.fn())
vi.mock("@/features/workspace-particles/note-source-actions", () => ({ executeNoteSourceAction: action }))
vi.mock("@/features/workspace-particles/note-actions", () => ({ loadPersonalNote: vi.fn(), writePersonalNote: vi.fn() }))

const organizationId = "00000000-0000-4000-8000-000000000001"
const noteId = "00000000-0000-4000-8000-000000000002"
const entry = { id: `organization-note:${noteId}`, title: "Native note", summary: "", updatedAt: "2026-11-14T12:00:00.000Z" }
const operationId = "00000000-0000-4000-8000-000000000004"
const source = { organizationId, noteId, revision: "a".repeat(64), body: { content: "Saved note", html: "<p><strong>Saved note</strong></p>" }, updatedAt: entry.updatedAt, canEdit: true }
const note = noteDocumentSchema.parse({ ...entry, source: { kind: "organization_note", organizationId, noteId } })
const receipt = { organizationId, noteId, operationId, revision: source.revision }
beforeEach(() => action.mockReset())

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

describe("independent note client authority and receipt boundary", () => {
  it("creates only an empty native source and verifies the exact write receipt", async () => {
    action.mockResolvedValue({ ok: true, value: { source, receipt, replayed: false } })
    expect(await createOrganizationNote(organizationId, operationId)).toEqual({ ...note, title: "Saved note" })
    expect(action).toHaveBeenCalledWith({ action: "create", organizationId, operationId, body: { content: "" } })
  })

  it("does not accept a forged address, revision or operation as confirmation", async () => {
    for (const value of [
      { source: { ...source, organizationId: operationId }, receipt: { ...receipt, organizationId: operationId }, replayed: true },
      { source, receipt: { ...receipt, operationId: noteId }, replayed: true },
      { source, receipt: { ...receipt, revision: "b".repeat(64) }, replayed: true },
    ]) {
      action.mockResolvedValue({ ok: true, value })
      await expect(createOrganizationNote(organizationId, operationId)).rejects.toMatchObject({ retryable: true })
    }
  })

  it("keeps an uncertain retry identical instead of issuing another source identity", async () => {
    action.mockRejectedValueOnce(new Error("Connection lost"))
      .mockResolvedValueOnce({ ok: true, value: { source, receipt, replayed: true } })
    await expect(createOrganizationNote(organizationId, operationId)).rejects.toBeInstanceOf(NoteSaveError)
    await createOrganizationNote(organizationId, operationId)
    expect(action.mock.calls[0]).toEqual(action.mock.calls[1])
  })

  it("distinguishes confirmed denial from unavailable reads and preserves server edit authority", async () => {
    action.mockResolvedValueOnce({ ok: false, code: "scope", retryable: false, error: "No access" })
    await expect(readNote(note, organizationId)).rejects.toBeInstanceOf(NoteAccessError)
    action.mockResolvedValueOnce({ ok: false, code: "unavailable", retryable: true, error: "Try later" })
    await expect(readNote(note, organizationId)).rejects.toMatchObject({ retryable: true })
    action.mockResolvedValueOnce({ ok: true, value: { ...source, canEdit: false } })
    const readOnly = await readNote(note, organizationId)
    expect(readOnly.organizationSource?.canEdit).toBe(false)
    await expect(writeNote(note, readOnly, { content: "Changed" }, operationId)).rejects.toMatchObject({ retryable: false })
    expect(action).toHaveBeenCalledTimes(3)
  })

  it("saves rich content with the original CAS and operation ID, without local receipt optimism", async () => {
    const body = { content: "Reviewed note", html: "<p><em>Reviewed note</em></p>" }
    const changed = { ...source, body, revision: "b".repeat(64) }
    action.mockResolvedValue({ ok: true, value: { source: changed, receipt: { ...receipt, revision: changed.revision }, replayed: false } })
    const detail = { body: source.body, updatedAt: source.updatedAt, version: source.revision, organizationSource: source }
    expect((await writeNote(note, detail, body, operationId))?.body).toEqual(body)
    expect(action).toHaveBeenCalledWith({ action: "save", organizationId, noteId, expectedRevision: source.revision, operationId, body })
  })

  it("rejects deletion and foreign identities before any legacy or native mutation", async () => {
    const detail = { body: source.body, updatedAt: source.updatedAt, version: source.revision, organizationSource: source }
    await expect(writeNote(note, detail, null, operationId)).rejects.toMatchObject({ retryable: false })
    await expect(readNote(note, operationId)).rejects.toBeInstanceOf(NoteAccessError)
    await expect(writeNote(note, { ...detail, organizationSource: { ...source, noteId: operationId } }, { content: "Wrong note" }, operationId)).rejects.toBeInstanceOf(NoteAccessError)
    expect(action).not.toHaveBeenCalled()
  })

  it("recovers changed creation only through a bound reference and a fresh current read", async () => {
    const recovery = { kind: "created_note", organizationId, noteId, operationId, originalRevision: source.revision }
    const current = { ...source, revision: "c".repeat(64), body: { content: "Another member's edit", html: "<p>Another member's edit</p>" } }
    action.mockResolvedValueOnce({ ok: false, code: "conflict", retryable: false, error: "Changed", recovery })
      .mockResolvedValueOnce({ ok: true, value: current })
    const expectedUserId = "00000000-0000-4000-8000-000000000003"
    expect(await createOrganizationNote(organizationId, operationId, expectedUserId)).toMatchObject({ title: "Another member's edit", source: note.source })
    expect(action.mock.calls.map(([, actor]) => actor)).toEqual([expectedUserId, expectedUserId])
    expect(action.mock.calls.map(([command]) => command)).toEqual([
      { action: "create", organizationId, operationId, body: { content: "" } },
      { action: "read", organizationId, noteId },
    ])
  })

  it("cannot follow injected create recovery or treat a failed fresh read as confirmation", async () => {
    const recovery = { kind: "created_note", organizationId, noteId, operationId, originalRevision: source.revision }
    for (const invalid of [{ ...recovery, operationId: noteId }, { ...recovery, organizationId: noteId }, { ...recovery, body: source.body }]) {
      action.mockReset().mockResolvedValue({ ok: false, code: "conflict", retryable: false, error: "Changed", recovery: invalid })
      await expect(createOrganizationNote(organizationId, operationId)).rejects.toMatchObject({ retryable: true })
      expect(action).toHaveBeenCalledTimes(1)
    }
    for (const code of ["scope", "unavailable"] as const) {
      action.mockReset().mockResolvedValueOnce({ ok: false, code: "conflict", retryable: false, error: "Changed", recovery })
        .mockResolvedValueOnce({ ok: false, code, retryable: false, error: "No current read" })
      await expect(createOrganizationNote(organizationId, operationId)).rejects.toMatchObject({ retryable: code === "unavailable" })
      expect(action).toHaveBeenCalledTimes(2)
    }
  })
})
