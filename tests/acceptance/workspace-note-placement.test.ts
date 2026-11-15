import { describe, expect, it } from "vitest"
import { notePlacementCommandSchema, parseNotePlacementResult } from "@/features/workspace-particles/lib/note-placement"

const address = { schemaVersion: 1 as const, organizationId: "11111111-1111-4111-8111-111111111111",
  canvasId: null, noteId: "22222222-2222-4222-8222-222222222222", placementId: "33333333-3333-4333-8333-333333333333" }
const command = { ...address, action: "place_note_source" as const, operationId: "44444444-4444-4444-8444-444444444444",
  expectedSourceRevision: "a".repeat(64), layout: { position: { x: 0, y: 0 }, positionMode: "managed" as const, locked: false } }
const receipt = { ...address, operationId: command.operationId, revision: 0 }
describe("independent note placement boundary", () => {
  it("retains exact identity and rejects copied content, rights and deletion", () => {
    expect(notePlacementCommandSchema.parse(command)).toEqual(command)
    for (const change of [{ body: { content: "copied" } }, { canEdit: true }, { action: "delete_note_source" },
      { placementId: command.noteId }, { expectedSourceRevision: "old" }, { layout: { ...command.layout, width: 10 } }])
      expect(notePlacementCommandSchema.safeParse({ ...command, ...change }).success).toBe(false)
  })
  it("unlink confirms only placement removal with its exact CAS and operation", () => {
    const unlink = { ...address, action: "unplace_note_source" as const, operationId: command.operationId, expectedPlacementRevision: 2 }
    expect(notePlacementCommandSchema.parse(unlink)).toEqual(unlink)
    expect(parseNotePlacementResult(unlink, { ...receipt, revision: 3, removed: true }).removed).toBe(true)
    expect(() => parseNotePlacementResult(unlink, receipt)).toThrow()
    expect(notePlacementCommandSchema.safeParse({ ...unlink, deleteSource: true }).success).toBe(false)
  })
  it("accepts only the exact placement receipt, including explicit default canvas", () => {
    expect(parseNotePlacementResult(command, receipt)).toEqual(receipt)
    for (const field of ["organizationId", "noteId", "placementId", "operationId", "canvasId"])
      expect(() => parseNotePlacementResult(command, { ...receipt, [field]: "55555555-5555-4555-8555-555555555555" })).toThrow()
    expect(() => parseNotePlacementResult(command, { ...receipt, body: {} })).toThrow()
  })
  it("reads current source revision separately from historical placement receipts", () => {
    const read = { ...address, action: "read_note_placement" as const }
    const value = { ...address, revision: 2, layout: command.layout, sourceRevision: "b".repeat(64) }
    expect(parseNotePlacementResult(read, value)).toEqual(value)
    expect(() => parseNotePlacementResult(read, receipt)).toThrow()
    expect(notePlacementCommandSchema.safeParse({ ...address, action: "save_note_placement", operationId: command.operationId,
      expectedPlacementRevision: -1, layout: command.layout }).success).toBe(false)
  })
})
