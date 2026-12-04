import "server-only"

import { managedPresentationRecipe, managedPresentationRendererEnabled } from "./managed-presentation-recipe"
import { managedDocumentSlides, UnsupportedPresentation, type SavedDocument } from "./managed-document-slide-layout"
export { UnsupportedPresentation } from "./managed-document-slide-layout"
import { getWorkspaceRoadmapDrawerPath } from "@/lib/workspace/routes"

export async function renderManagedDocumentPresentation(saved: SavedDocument, revision: string) {
  if (!managedPresentationRendererEnabled()) throw new UnsupportedPresentation("Presentation export is unavailable.")
  const { default: PptxGenJS } = await import("pptxgenjs")
  const pptx = new PptxGenJS()
  if (pptx.version !== managedPresentationRecipe.renderer.version) {
    throw new UnsupportedPresentation("Presentation export is unavailable.")
  }
  const href = getWorkspaceRoadmapDrawerPath(saved.id)
  const source = { id: saved.id, href, revision, updatedAt: saved.lastUpdated }
  pptx.layout = "LAYOUT_WIDE"
  pptx.title = saved.title
  pptx.author = "Coach House"
  pptx.subject = `Source ${href} · revision ${revision}`
  const slides = managedDocumentSlides(saved)
  for (const page of slides) {
    const slide = pptx.addSlide()
    const opts = { x: 0.65, w: 12, margin: 0, fontFace: "Arial", valign: "top" as const, breakLine: false }
    slide.addText(page.heading, { ...opts, y: 0.45, h: 1.45, fontSize: 28, bold: true, color: "20252C" })
    const visible = page.lines
    if (visible.length) slide.addText(visible.join("\n"), { ...opts, y: 2, h: 5, fontSize: 19, color: "20252C" })
    slide.addNotes(`Source: ${href}\nRevision: ${revision}${saved.lastUpdated ? "\nUpdated: " + saved.lastUpdated : ""}`)
  }
  // The renderer writes the current time into core.xml and every ZIP entry.
  // Only normalize the application-generated archive. Slide and notes XML stay intact.
  const { default: JSZip } = await import("jszip")
  if (JSZip.version !== managedPresentationRecipe.packager.version) {
    throw new UnsupportedPresentation("Presentation export is unavailable.")
  }
  const rendered = await pptx.write({ outputType: "uint8array", compression: false })
  if (!(rendered instanceof Uint8Array)) throw new Error("Presentation output unavailable.")
  const archive = await JSZip.loadAsync(rendered)
  const core = await archive.file("docProps/core.xml")?.async("string")
  if (!core) throw new Error("Presentation document properties unavailable.")
  // Resource timestamps are optional in OOXML. The saved source date is already in the notes.
  const properties = core.replace(/\s*<dcterms:(created|modified) xsi:type="dcterms:W3CDTF">[^<]*<\/dcterms:\1>/g, "")
  archive.file("docProps/core.xml", properties)
  const zipEpoch = new Date("1980-01-01T00:00:00Z")
  archive.forEach((_path, entry) => { entry.date = zipEpoch })
  const bytes = await archive.generateAsync({ type: "uint8array", compression: "DEFLATE", platform: "DOS" })
  return { filename: `${saved.slug}-${revision.slice(0, 12)}.pptx`, bytes, source, slides }
}
