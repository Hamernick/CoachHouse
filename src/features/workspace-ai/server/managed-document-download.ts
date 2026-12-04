import "server-only"
import { createHash } from "node:crypto"

import { managedPresentationRecipe } from "./managed-presentation-recipe"

export type BinaryDocumentFormat = "pdf" | "pptx"
type SavedDocument = { id: string; slug: string; title: string; content: string; lastUpdated: string | null }

export type BinaryDocumentProvenance = {
  organizationId: string
  canvasId: string | null
  runId: string
  sectionId: string
  sourceRevision: string
  renderer: "pdf-lib" | "pptxgenjs"
  template: "managed-document-text" | "managed-document-presentation"
  templateVersion: number
  recipe?: typeof managedPresentationRecipe
  contentType: string
  sizeBytes: number
  sha256: string
}

export function documentSourceRevision(saved: SavedDocument) {
  return createHash("sha256").update(JSON.stringify([saved.id, saved.title, saved.content, saved.lastUpdated])).digest("hex")
}

export function sameExportSource(first: SavedDocument, latest: SavedDocument) {
  return first.id === latest.id && first.lastUpdated === latest.lastUpdated && first.slug === latest.slug &&
    first.title === latest.title && first.content === latest.content
}

export async function renderDocumentDownload(saved: SavedDocument, format: BinaryDocumentFormat) {
  if (format === "pptx") {
    const { renderManagedDocumentPresentation, UnsupportedPresentation } = await import("./managed-document-presentation")
    try { return await renderManagedDocumentPresentation(saved, documentSourceRevision(saved)) }
    catch (error) {
      if (error instanceof UnsupportedPresentation) return { error: error.message }
      throw error
    }
  }
  const { renderManagedDocumentPdf, UnsupportedDocumentPdf } = await import("./managed-document-pdf")
  try { return { filename: saved.slug + ".pdf", bytes: await renderManagedDocumentPdf(saved.title, saved.content, saved.lastUpdated) } }
  catch (error) {
    if (error instanceof UnsupportedDocumentPdf) return { error: error.message }
    throw error
  }
}

export function binaryDocumentProvenance(scope: { organizationId: string; canvasId: string | null; runId: string }, saved: SavedDocument,
  format: BinaryDocumentFormat, bytes: Uint8Array): BinaryDocumentProvenance {
  return {
    organizationId: scope.organizationId, canvasId: scope.canvasId, runId: scope.runId, sectionId: saved.id,
    sourceRevision: documentSourceRevision(saved),
    renderer: format === "pdf" ? "pdf-lib" : managedPresentationRecipe.renderer.name,
    template: format === "pdf" ? "managed-document-text" : managedPresentationRecipe.template,
    templateVersion: format === "pdf" ? 2 : managedPresentationRecipe.templateVersion,
    ...(format === "pptx" ? { recipe: managedPresentationRecipe } : {}),
    contentType: format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    sizeBytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex"),
  }
}
