import { PDFDocument, StandardFonts, type PDFFont } from "pdf-lib"

export class UnsupportedDocumentPdf extends Error {}

const pageWidth = 612
const pageHeight = 792
const margin = 54
const textWidth = pageWidth - 2 * margin

function wrapLine(text: string, font: PDFFont, size: number) {
  const lines: string[] = []
  const width = (glyph: string) => font.widthOfTextAtSize(glyph, size)
  const spaceWidth = width(" ")
  let line = ""
  let used = 0
  for (const word of text.split(/ +/)) {
    if (!word) continue
    const glyphs = Array.from(word)
    const wordWidth = glyphs.reduce((sum, glyph) => sum + width(glyph), 0)
    if (line && used + spaceWidth + wordWidth > textWidth) {
      lines.push(line)
      line = ""
      used = 0
    }
    if (wordWidth <= textWidth) {
      if (line) { line += " "; used += spaceWidth }
      line += word
      used += wordWidth
      continue
    }
    // A single unbroken token may itself span several printed lines.
    for (const glyph of glyphs) {
      const advance = width(glyph)
      if (used + advance > textWidth) {
        lines.push(line)
        line = ""
        used = 0
      }
      line += glyph
      used += advance
    }
  }
  lines.push(line)
  return lines
}

export async function renderManagedPdfText(title: string, readText: () => string, updatedAt: string | null = null) {
  // A retry of the same saved source must produce the same immutable bytes.
  const pdf = await PDFDocument.create({ updateMetadata: false })
  if (updatedAt) {
    const date = new Date(updatedAt)
    if (Number.isFinite(date.getTime())) pdf.setModificationDate(date)
  }
  pdf.setTitle(title)
  pdf.setCreator("Coach House")
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const charset = new Set(regular.getCharacterSet())
  let page = pdf.addPage([pageWidth, pageHeight])
  let y = pageHeight - margin

  function draw(text: string, font: PDFFont, size: number) {
    for (const paragraph of text.split(/\r\n|[\r\n\u2028\u2029]/u)) {
      for (const glyph of paragraph) {
        if (!charset.has(glyph.codePointAt(0)!)) {
          throw new UnsupportedDocumentPdf("The PDF font cannot represent every character in this document. The HTML export preserves them.")
        }
      }
      for (const line of wrapLine(paragraph, font, size)) {
        if (y < margin) {
          if (pdf.getPageCount() >= 250) throw new UnsupportedDocumentPdf("PDF text export supports up to 250 pages.")
          page = pdf.addPage([pageWidth, pageHeight])
          y = pageHeight - margin
        }
        if (line) page.drawText(line, { font, size, x: margin, y })
        y -= size * 1.4
      }
    }
  }
  draw(title, bold, 17)
  y -= 8
  // Resolve the body after the title to preserve native validation order.
  draw(readText(), regular, 11)
  return pdf.save()
}
