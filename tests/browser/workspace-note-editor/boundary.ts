import type { NoteContent } from "@/lib/modules/note-content"
import type { NoteDocument } from "@/features/workspace-particles/lib/particle-notes"
import type { NoteDetail } from "@/features/workspace-particles/lib/note-editor-client"

export class NoteSaveError extends Error {
  constructor(message: string, public retryable: boolean) { super(message) }
}
export class NoteAccessError extends NoteSaveError {
  constructor(message = "This note is no longer available.") { super(message, false) }
}
type Call = { key: string; id: string; body: NoteContent | null }
type Pending = { call: Call; resolve: (value: NoteDetail | null) => void; reject: (error: Error) => void }
const pending: Pending[] = []
const calls: Call[] = []
const receipts = new Map<string, NoteDetail | null>()
const keyOf = (note: NoteDocument, organizationId: string) => `${organizationId}/${note.id}`
const load = (key: string): NoteDetail => JSON.parse(localStorage.getItem(key) ?? JSON.stringify({ body: { content: key }, updatedAt: null, version: key }))
export async function readNote(note: NoteDocument, organizationId: string) { return load(keyOf(note, organizationId)) }
export function writeNote(note: NoteDocument, detail: NoteDetail, body: NoteContent | null, id: string): Promise<NoteDetail | null> {
  const key = detail.version!
  if (!key.endsWith(`/${note.id}`)) throw new Error("Wrong source attempted")
  const call = { key, id, body: structuredClone(body) }
  calls.push(call)
  if (receipts.has(id)) return Promise.resolve(receipts.get(id)!)
  return new Promise((resolve, reject) => pending.push({ call, resolve, reject }))
}
export const harness = {
  calls: () => calls,
  pending: () => pending.length,
  release(index = 0, outcome: "saved" | "failed" | "lost" = "saved") {
    const request = pending.splice(index, 1)[0]
    if (!request) throw new Error("No pending request")
    if (outcome === "failed") { request.reject(new NoteSaveError("Rejected old request", false)); return }
    const value = request.call.body ? { ...load(request.call.key), body: request.call.body } : null
    if (value) localStorage.setItem(request.call.key, JSON.stringify(value))
    else localStorage.removeItem(request.call.key)
    receipts.set(request.call.id, value)
    if (outcome === "lost") request.reject(new NoteSaveError("Unable to confirm save", true))
    else request.resolve(value)
  },
}
declare global { interface Window { noteHarness: typeof harness } }
window.noteHarness = harness
