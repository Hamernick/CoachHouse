import { z } from "zod"
import { notePreview, type NoteContent } from "@/lib/modules/note-content"
import { loadPersonalNote, writePersonalNote } from "../note-actions"
import { executeNoteSourceAction } from "../note-source-actions"
import { parseNoteCreateRecovery, parseNoteSourceResult, type NoteCreateRecovery, type NoteSource, type NoteSourceCommand } from "./note-source"
import { getParticleNotes, type NoteDocument } from "./particle-notes"
import { workspaceNoteDetailSchema, particleCommitSchema } from "./particle-capability-contract"
import { bindParticleSource, particleRegistry } from "./particle-registry"
import type { Particle } from "../types"

export class NoteSaveError extends Error {
  constructor(message: string, public retryable: boolean) { super(message) }
}
export class NoteAccessError extends NoteSaveError {
  constructor(message = "This note is no longer available.") { super(message, false) }
}
class CreatedNoteRecovery extends Error {
  constructor(readonly recovery: NoteCreateRecovery) { super("Read the created note's current version.") }
}

async function sourceCommand<C extends NoteSourceCommand>(command: C, expectedUserId?: string) {
  try {
    const reply = expectedUserId === undefined
      ? await executeNoteSourceAction(command)
      : await executeNoteSourceAction(command, expectedUserId)
    if (!reply.ok) {
      if (command.action === "create" && reply.code === "conflict" && reply.recovery) {
        throw new CreatedNoteRecovery(parseNoteCreateRecovery(command, reply.recovery))
      }
      if (reply.code === "scope") throw new NoteAccessError(reply.error)
      throw new NoteSaveError(reply.error, reply.retryable || (command.action === "read" && reply.code === "unavailable"))
    }
    return parseNoteSourceResult(command, reply.value)
  } catch (error) {
    if (error instanceof NoteSaveError || error instanceof CreatedNoteRecovery) throw error
    throw new NoteSaveError("Unable to confirm this note request. Retry to confirm it.", true)
  }
}

export async function createOrganizationNote(organizationId: string, operationId: string, expectedUserId?: string): Promise<NoteDocument> {
  let source: NoteSource
  try {
    source = (await sourceCommand({ action: "create", organizationId, operationId, body: { content: "" } }, expectedUserId)).source
  } catch (error) {
    if (!(error instanceof CreatedNoteRecovery)) throw error
    // The original receipt proves only creation. A fresh authorized read owns
    // the current body/revision; never replay the empty create as an edit.
    source = await sourceCommand({ action: "read", organizationId, noteId: error.recovery.noteId }, expectedUserId)
  }
  return { id: `organization-note:${source.noteId}`, ...notePreview(source.body.content), updatedAt: source.updatedAt,
    source: { kind: "organization_note", organizationId: source.organizationId, noteId: source.noteId } }
}

export type NoteDetail = {
  body: NoteContent
  updatedAt: string | null
  version: string | null
  lesson?: { title: string; href: string; moduleId: string } | null
  particle?: Particle
  revision?: number
  organizationSource?: NoteSource
}
const saveSchema = z.object({ ok: z.literal(true), value: particleCommitSchema })
function workspaceDetail(particle: Particle, revision: number): NoteDetail {
  const note = getParticleNotes(particle)
  if (note?.kind !== "workspace") throw new Error("This note is no longer available.")
  return { body: { content: note.content, ...(note.html !== undefined ? { html: note.html } : {}) },
    updatedAt: note.contentEditedAt ?? particle.updatedAt, particle, revision, version: null }
}
export async function readNote(note: NoteDocument, organizationId: string, signal?: AbortSignal, expectedUserId?: string): Promise<NoteDetail> {
  if (note.source.kind === "organization_note") {
    if (note.source.organizationId !== organizationId) throw new NoteAccessError()
    const source = await sourceCommand({ action: "read", organizationId, noteId: note.source.noteId }, expectedUserId)
    return { body: source.body, updatedAt: source.updatedAt, version: source.revision, organizationSource: source }
  }
  if (note.source.kind === "module_note") {
    const result = await loadPersonalNote(note.source.moduleId)
    if ("error" in result) throw new Error(result.error)
    return { ...result, updatedAt: result.body.updatedAt }
  }
  const response = await fetch(`/api/account/workspace-notes?${new URLSearchParams({ organizationId, id: note.source.id })}`, { cache: "no-store", signal })
  if (!response.ok) throw new Error(response.status === 404 ? "This note is no longer available." : "Unable to load this note. Try again.")
  const detail = workspaceNoteDetailSchema.parse(await response.json())
  if (detail.particle.id !== note.source.id || detail.particle.workspaceId !== organizationId)
    throw new Error("This note belongs to another source. Reload before editing.")
  return workspaceDetail(detail.particle, detail.revision)
}
export async function writeNote(note: NoteDocument, detail: NoteDetail, body: NoteContent | null, editId: string): Promise<NoteDetail | null> {
  if (note.source.kind === "organization_note") {
    if (!body) throw new NoteSaveError("Deleting this note is not available.", false)
    const previous = detail.organizationSource
    if (!previous || previous.organizationId !== note.source.organizationId || previous.noteId !== note.source.noteId) throw new NoteAccessError()
    if (!previous.canEdit) throw new NoteSaveError("This note is read-only.", false)
    const { source } = await sourceCommand({ action: "save", organizationId: previous.organizationId, noteId: previous.noteId,
      expectedRevision: previous.revision, operationId: editId, body: { content: body.content, ...(body.html !== undefined ? { html: body.html } : {}) } })
    return { body: source.body, updatedAt: source.updatedAt, version: source.revision, organizationSource: source }
  }
  if (note.source.kind === "module_note") {
    const result = await writePersonalNote({ moduleId: note.source.moduleId, version: detail.version, body, editId })
    if ("error" in result) {
      const message = result.error ?? "Unable to confirm this save. Your draft is still here."
      throw new NoteSaveError(message, !("conflict" in result) && message.includes("confirm"))
    }
    return body === null ? null : { ...result, updatedAt: result.body.updatedAt, lesson: detail.lesson }
  }
  const particle = detail.particle
  if (!particle || particle.type !== "activity") throw new Error("Reload this note before saving.")
  if (particle.id !== note.source.id) throw new Error("Reload this note before saving.")
  const edit = body === null ? null : particleRegistry.activity.capabilities.workspace_note.inputSchema.parse({ source: bindParticleSource(particle), body: {
    content: body.content, ...(body.html !== undefined ? { html: body.html } : {}),
  } })
  const operation = body === null
    ? { kind: "remove_particle", id: particle.id, expectedRevision: particle.revision }
    : { kind: "put_particle", expectedRevision: particle.revision, particle: {
      ...particle, data: { ...particle.data, widget: { kind: "notes", source: { kind: "workspace", ...edit!.body } } },
    } }
  const response = await fetch("/api/account/workspace-notes", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: editId, workspaceId: particle.workspaceId, baseRevision: detail.revision, operations: [operation] }) })
  if (body === null && response.status === 404) return null
  const payload: unknown = await response.json()
  const result = saveSchema.safeParse(payload)
  if (!response.ok || !result.success) {
    const failure = z.object({ error: z.string() }).safeParse(payload)
    throw new NoteSaveError(failure.success ? failure.data.error : "Unable to confirm this save. Your draft is still here.", response.status >= 500)
  }
  if (result.data.value.graph.workspaceId !== particle.workspaceId)
    throw new NoteSaveError("Organization changed. Reload before confirming this save.", false)
  if (body === null) return null
  const saved = result.data.value.graph.particles.find((item) => item.id === particle.id)
  if (!saved) throw new Error("This note was removed elsewhere. Copy your draft before closing.")
  return workspaceDetail(saved, result.data.value.graph.revision)
}
