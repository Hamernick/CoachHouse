import { z } from "zod"

export type ConversationComposerScope = { userId: string; organizationId: string; canvasId: string | null }
const prefix = "workspace-ai:composer-draft:"
export const COMPOSER_SIGNED_OUT_EVENT = "coach-house:auth-signed-out"
const draftSchema = z.strictObject({
  version: z.literal(1), userId: z.uuid(), organizationId: z.uuid(), canvasId: z.uuid().nullable(),
  rootId: z.uuid(), turnId: z.uuid(), editId: z.uuid(), text: z.string().max(2000),
})
export type ConversationComposerDraft = z.infer<typeof draftSchema>
const scopeKey = (scope: ConversationComposerScope) => `${prefix}${scope.userId}:${scope.organizationId}:${scope.canvasId ?? "default"}:`
const key = (scope: ConversationComposerScope, rootId: string) => `${scopeKey(scope)}${rootId}`

export function composerDraftStorage(): Storage | null {
  try { return typeof sessionStorage === "undefined" ? null : sessionStorage } catch { return null }
}

// The sidebar remembers only a navigation preference. Reopen it only if the
// current workspace history still includes the thread.
export function readConversationSelection(scope: ConversationComposerScope): string | undefined {
  try { return composerDraftStorage()?.getItem(scopeKey(scope) + "selected") ?? undefined }
  catch { return undefined }
}

export function writeConversationSelection(scope: ConversationComposerScope, thread: string | null) {
  try { composerDraftStorage()?.setItem(scopeKey(scope) + "selected", thread ?? "") }
  catch { /* The active selection still works when storage is unavailable. */ }
}

/** Recovery contains user-authored prose only. Source labels and references must
 * be selected again after reload; browser storage never establishes access. */
export function writeConversationComposerDraft(storage: Storage | null, scope: ConversationComposerScope, rootId: string, turnId: string, text: string): ConversationComposerDraft | null {
  try {
    const draft = draftSchema.parse({ version: 1, ...scope, rootId, turnId, editId: crypto.randomUUID(), text: text.replace(/@\{[^}]*\}/g, "") })
    if (!storage) return null
    if (!draft.text) { storage.removeItem(key(scope, rootId)); return null }
    storage.setItem(key(scope, rootId), JSON.stringify(draft))
    return draft
  } catch {
    // Do not leave an older stored value masquerading as the latest edit.
    clearConversationComposerDraft(storage, scope, rootId)
    return null // Current input remains available in the React session.
  }
}

/** Call only after a fresh authorized history read. Return values remain inert
 * until the UI also checks the selected turn and its local input revision. */
export function readConversationComposerDraft(storage: Storage | null, scope: ConversationComposerScope, rootId: string): ConversationComposerDraft | null {
  try {
    const value = storage?.getItem(key(scope, rootId))
    if (!value) return null
    const parsed = draftSchema.safeParse(JSON.parse(value))
    if (!parsed.success || parsed.data.userId !== scope.userId || parsed.data.organizationId !== scope.organizationId || parsed.data.canvasId !== scope.canvasId || parsed.data.rootId !== rootId || /@\{/.test(parsed.data.text)) {
      storage?.removeItem(key(scope, rootId)); return null
    }
    return parsed.data
  } catch { clearConversationComposerDraft(storage, scope, rootId); return null }
}

/** A late completion cannot delete a newer locally edited draft. */
export function clearConversationComposerDraft(storage: Storage | null, scope: ConversationComposerScope, rootId: string, editId?: string) {
  try {
    if (editId && readConversationComposerDraft(storage, scope, rootId)?.editId !== editId) return
    storage?.removeItem(key(scope, rootId))
  } catch { /* Storage is optional; do not discard in-memory input on failure. */ }
}

export function clearConversationComposerScope(storage: Storage | null, scope: ConversationComposerScope) {
  removeMatching(storage, value => value.startsWith(scopeKey(scope)))
}

/** Successful logout/confirmed signed-out login clears this namespace even when
 * no workspace is mounted. The event also clears any mounted in-memory input. */
export function clearConversationComposerSession() {
  removeMatching(composerDraftStorage(), value => value.startsWith(prefix))
  if (typeof window !== "undefined") window.dispatchEvent(new Event(COMPOSER_SIGNED_OUT_EVENT))
}

/** A confirmed current login may retain only its own same-tab drafts. */
export function claimConversationComposerSession(userId: string) {
  claimConversationComposerActor(composerDraftStorage(), userId)
}

export function clearConversationComposerActor(storage: Storage | null, userId: string) {
  removeMatching(storage, value => value.startsWith(`${prefix}${userId}:`))
}

/** An account change must not leave another actor's prose in this tab. */
export function claimConversationComposerActor(storage: Storage | null, userId: string) {
  removeMatching(storage, value => value.startsWith(prefix) && !value.startsWith(`${prefix}${userId}:`))
}

function removeMatching(storage: Storage | null, matches: (key: string) => boolean) {
  try {
    if (!storage) return
    for (let index = storage.length - 1; index >= 0; index--) {
      const value = storage.key(index)
      if (value && matches(value)) storage.removeItem(value)
    }
  } catch { /* Private recovery is best effort, never proof of a server save. */ }
}
