import { afterEach, describe, expect, it, vi } from "vitest"
import { clearConversationComposerSession, claimConversationComposerSession, claimConversationComposerActor, clearConversationComposerActor, clearConversationComposerDraft, clearConversationComposerScope, readConversationComposerDraft, writeConversationComposerDraft } from "../../src/features/workspace-ai/lib/conversation-composer-draft"

class TabStorage implements Storage {
  values = new Map<string, string>()
  get length() { return this.values.size }
  clear() { this.values.clear() }
  key(index: number) { return [...this.values.keys()][index] ?? null }
  getItem(key: string) { return this.values.get(key) ?? null }
  setItem(key: string, value: string) { this.values.set(key, value) }
  removeItem(key: string) { this.values.delete(key) }
}
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const scope = { userId: id(1), organizationId: id(2), canvasId: null }

afterEach(() => vi.unstubAllGlobals())

describe("same-tab user-authored conversation composer recovery", () => {
  it("round trips prose under exact actor/org/canvas/chat keys and omits context labels", () => {
    const storage = new TabStorage()
    const saved = writeConversationComposerDraft(storage, scope, id(3), id(4), "Draft for @{Private mission} and @{Secret contact} tomorrow")!
    expect(saved.text).toBe("Draft for  and  tomorrow")
    expect(readConversationComposerDraft(storage, scope, id(3))).toEqual(saved)
    expect([...storage.values.values()].join("")).not.toMatch(/Private mission|Secret contact/)
    for (const other of [{ ...scope, userId: id(9) }, { ...scope, organizationId: id(9) }, { ...scope, canvasId: id(9) }])
      expect(readConversationComposerDraft(storage, other, id(3))).toBeNull()
    expect(readConversationComposerDraft(storage, scope, id(9))).toBeNull()
    expect(readConversationComposerDraft(storage, scope, id(3))).toEqual(saved)
  })

  it("rejects copied foreign identities, unknown fields, unsupported versions and mention payloads", () => {
    for (const change of [{ userId: id(8) }, { rootId: id(8) }, { version: 2 }, { context: [{ title: "Private" }] }, { text: "@{Private}" }]) {
      const storage = new TabStorage()
      const saved = writeConversationComposerDraft(storage, scope, id(3), id(4), "Own prose")!
      storage.setItem(storage.key(0)!, JSON.stringify({ ...saved, ...change }))
      expect(readConversationComposerDraft(storage, scope, id(3))).toBeNull()
      expect(storage.length).toBe(0)
    }
  })

  it("does not let an old send completion remove a newer local edit", () => {
    const storage = new TabStorage()
    const old = writeConversationComposerDraft(storage, scope, id(3), id(4), "First draft")!
    const current = writeConversationComposerDraft(storage, scope, id(3), id(4), "Newer draft")!
    clearConversationComposerDraft(storage, scope, id(3), old.editId)
    expect(readConversationComposerDraft(storage, scope, id(3))).toEqual(current)
    clearConversationComposerDraft(storage, scope, id(3), current.editId)
    expect(storage.length).toBe(0)
  })

  it("clears only the selected chat/scope and clears all of a signing-out actor", () => {
    const storage = new TabStorage(), otherScope = { ...scope, canvasId: id(6) }, otherActor = { ...scope, userId: id(9) }
    for (const selected of [scope, otherScope, otherActor]) writeConversationComposerDraft(storage, selected, id(3), id(4), "Own draft")
    storage.setItem("unrelated", "retain")
    clearConversationComposerScope(storage, scope)
    expect(readConversationComposerDraft(storage, scope, id(3))).toBeNull()
    expect(readConversationComposerDraft(storage, otherScope, id(3))).not.toBeNull()
    clearConversationComposerActor(storage, scope.userId)
    expect(readConversationComposerDraft(storage, otherScope, id(3))).toBeNull()
    expect(readConversationComposerDraft(storage, otherActor, id(3))).not.toBeNull()
    expect(storage.getItem("unrelated")).toBe("retain")
  })

  it("removes a previous actor's prose when another actor claims the tab", () => {
    const storage = new TabStorage(), other = { ...scope, userId: id(8) }
    writeConversationComposerDraft(storage, scope, id(3), id(4), "First actor")
    const current = writeConversationComposerDraft(storage, other, id(3), id(4), "Current actor")
    claimConversationComposerActor(storage, other.userId)
    expect(readConversationComposerDraft(storage, scope, id(3))).toBeNull()
    expect(readConversationComposerDraft(storage, other, id(3))).toEqual(current)
  })

  it("clears the namespace without a mounted workspace and preserves unrelated storage", () => {
    const storage = new TabStorage(), dispatchEvent = vi.fn()
    vi.stubGlobal("sessionStorage", storage)
    vi.stubGlobal("window", { dispatchEvent })
    writeConversationComposerDraft(storage, scope, id(3), id(4), "First actor")
    writeConversationComposerDraft(storage, { ...scope, userId: id(9) }, id(3), id(4), "Other actor")
    storage.setItem("unrelated", "retain")
    claimConversationComposerSession(scope.userId)
    expect(storage.length).toBe(2)
    clearConversationComposerSession()
    expect([...storage.values]).toEqual([["unrelated", "retain"]])
    expect(dispatchEvent.mock.calls[0][0].type).toBe("coach-house:auth-signed-out")
    Object.defineProperty(storage, "length", { get() { throw new Error("Storage denied") } })
    expect(() => clearConversationComposerSession()).not.toThrow()
    expect(dispatchEvent).toHaveBeenCalledTimes(2)
  })

  it("handles unavailable storage, corrupt JSON, quota errors and oversized drafts without stale recovery", () => {
    expect(writeConversationComposerDraft(null, scope, id(3), id(4), "In memory only")).toBeNull()
    const storage = new TabStorage()
    writeConversationComposerDraft(storage, scope, id(3), id(4), "Earlier draft")
    storage.setItem(storage.key(0)!, "{")
    expect(readConversationComposerDraft(storage, scope, id(3))).toBeNull()
    expect(storage.length).toBe(0)
    writeConversationComposerDraft(storage, scope, id(3), id(4), "Earlier draft")
    storage.setItem = () => { throw new Error("Quota exceeded") }
    expect(writeConversationComposerDraft(storage, scope, id(3), id(4), "New draft")).toBeNull()
    expect(storage.length).toBe(0)
    expect(writeConversationComposerDraft(new TabStorage(), scope, id(3), id(4), "x".repeat(2001))).toBeNull()
  })
})
