import { useState } from "react"
import { createRoot } from "react-dom/client"
import { ReactFlow, type Node } from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import "../../../src/app/globals.css"
import { WorkspaceDashboardDocumentNode, type DashboardDocumentNodeData } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-dashboard-document-node"
import type { LibraryItem } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import { ParticleDocumentCard } from "@/features/workspace-particles/components/particle-document-card"
import { createLibraryDocumentParticle } from "@/features/workspace-particles/lib/particle-library-document"
import "./boundary"

const nodeTypes = { document: WorkspaceDashboardDocumentNode }
const note = { id: "note-a", title: "Minutes", summary: "", updatedAt: "2026-11-29T12:00:00Z", source: { kind: "workspace_note" as const, id: "cde4eb20-71d1-41fa-8c25-c5d69df82607" } }
const base = { source: "generated" as const, updatedAt: note.updatedAt, description: "", deleted: false }

function Fixture() {
  const [open, setOpen] = useState(true)
  const [message, setMessage] = useState("")
  const query = new URLSearchParams(location.search)
  const item: LibraryItem = query.has("image") ? { ...base, id: "image", fileType: "image", name: "Image", previewPath: "/image-source" }
    : { ...base, id: note.id, fileType: "document", name: note.title, note: { ...note, source: { ...note.source } } }
  const node: Node<DashboardDocumentNodeData> = { id: "viewer", type: "document", position: { x: 20, y: 20 },
    width: 700, height: 460, deletable: false, dragHandle: ".dashboard-document-drag",
    data: { item, organizationId: "org-a", editable: !query.has("readonly"), onClose: () => setOpen(false) } }
  if (query.has("retained-photo")) {
    const particle = createLibraryDocumentParticle("5be0be53-2d7d-4b94-a1ae-d7204402ccec", {
      name: "Retained photo.png", mimeType: "image/png", source: { kind: "upload", documentKind: "cover" },
    }, "1048c814-c8cf-4a4c-b914-c31577a46715", note.updatedAt)
    return <main style={{ width: 400 }}>
      <ParticleDocumentCard data={{ particle, editable: false, onOpen: () => {}, onEdit: () => {} }} selected controls />
    </main>
  }
  return <main>
    <div style={{ width: 850, height: 520 }}><ReactFlow nodes={open ? [node] : []} edges={[]} nodeTypes={nodeTypes} /></div>
    <input aria-label="Chat message" value={message} onChange={event => setMessage(event.target.value)} />
  </main>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
