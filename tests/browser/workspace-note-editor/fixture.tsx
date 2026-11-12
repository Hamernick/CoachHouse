import { useMemo, useState } from "react"
import { createRoot } from "react-dom/client"
import { useNoteEditor } from "@/features/workspace-particles/hooks/use-note-editor"
import type { NoteDocument } from "@/features/workspace-particles/lib/particle-notes"
import "./boundary"

function Fixture() {
  const [organizationId, setOrganization] = useState("org-a")
  const [id, setId] = useState("note-a")
  const note = useMemo<NoteDocument>(() => ({ id, title: id, summary: "", updatedAt: "2026-11-12T00:00:00Z", source: { kind: "workspace_note", id } }), [id])
  const editor = useNoteEditor(note, organizationId, true)
  return <main>
    <button onClick={() => setId(id === "note-a" ? "note-b" : "note-a")}>Switch note</button>
    <button onClick={() => setOrganization(organizationId === "org-a" ? "org-b" : "org-a")}>Switch organization</button>
    <button onClick={() => void editor.reload()}>Reopen</button>
    <button onClick={() => void editor.save()}>Save</button>
    <button onClick={() => void editor.remove()}>Delete</button>
    <label htmlFor="body">Body</label><textarea id="body" value={editor.draft.content} onChange={event => editor.update({ content: event.target.value })} />
    <output aria-label="Canonical body">{editor.detail?.body.content ?? "unavailable"}</output>
    <output aria-label="Pending">{String(editor.pending)}</output>
    <output aria-label="Dirty">{String(editor.dirty)}</output>
    <output aria-label="Error">{editor.error ?? "none"}</output>
  </main>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
