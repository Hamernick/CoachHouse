import type { Particle } from "../types"

export function particleLibraryEntryId(particle: Particle): string | undefined {
  if (particle.type !== "activity") return
  const widget = particle.data.widget
  if (widget?.kind === "notes") {
    if (widget.source.kind === "organization_note") return "organization-note:" + widget.source.noteId
    if (widget.source.kind === "module") return "note:" + widget.source.moduleId
    return "workspace-note:" + particle.id
  }
  if (widget?.kind === "image") return "uploaded:" + widget.fileId
  if (widget?.kind !== "document") return
  if (widget.fileId) return "uploaded:" + widget.fileId
  const source = widget.source
  switch (source?.kind) {
    case "roadmap": case "roadmap_drive": return "roadmap:" + source.sectionId
    case "upload": return "upload:" + source.documentKind
    case "policy": return "policy:" + source.id
    case "drive": return "drive:" + source.id
    case "module_note": return "note:" + source.moduleId
    case "workspace_note": return "workspace-note:" + source.id
  }
}
