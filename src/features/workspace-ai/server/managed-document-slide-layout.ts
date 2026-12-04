import "server-only"
import { sanitizeHtml } from "@/lib/markdown/sanitize"

export class UnsupportedPresentation extends Error {}

export type SavedDocument = {
  id: string
  slug: string
  title: string
  content: string
  lastUpdated: string | null
}
type Section = { heading: string; paragraphs: string[] }
const inline = new Set([
  "strong",
  "b",
  "em",
  "i",
  "s",
  "del",
  "u",
  "span",
  "code",
])
const lineLimit = 36
const bodyLineLimit = 10
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })

// Keep only the elements carried by this text-deck template. Rich objects
// have no faithful slide representation here and must never silently vanish.
function sectionsOf({ title, content }: SavedDocument) {
  const sections: Section[] = [{ heading: title, paragraphs: [] }]
  let text = "",
    heading = false
  const flush = () => {
    const value = text.trim()
    if (value && heading) sections.push({ heading: value, paragraphs: [] })
    else if (value) sections[sections.length - 1].paragraphs.push(value)
    text = ""
  }
  for (const token of sanitizeHtml(content).match(/<[^>]+>|[^<]+/g) ?? []) {
    if (!token.startsWith("<")) {
      text += token
        .replace(/[\t\r\n ]+/g, " ")
        .replace(
          /&(amp|lt|gt);/g,
          (_, entity: string) => ({ amp: "&", lt: "<", gt: ">" })[entity]!
        )
      continue
    }
    const tag = /^<(\/?)([a-z][a-z0-9]*)\b/i.exec(token)
    if (!tag) throw new UnsupportedPresentation("Unsupported document markup.")
    const [, closing, name] = tag
    if (name === "br") text += "\n"
    else if (/^h[1-6]$/.test(name)) {
      flush()
      heading = !closing
    } else if (name === "p" || name === "div" || name === "blockquote") flush()
    else if (!inline.has(name))
      throw new UnsupportedPresentation(
        "Presentation export supports headings and text paragraphs."
      )
  }
  flush()
  return sections
}

function wrap(text: string, limit: number) {
  const lines: string[] = []
  for (const hardLine of text.split(/\r\n|[\r\n\u2028\u2029]/u)) {
    let line = "",
      used = 0
    for (const word of hardLine.split(/ +/).filter(Boolean)) {
      const letters = Array.from(
        graphemes.segment(word),
        (segment) => segment.segment
      )
      if (used && used + 1 + letters.length > limit) {
        lines.push(line)
        line = ""
        used = 0
      }
      if (line) {
        line += " "
        used++
      }
      for (const letter of letters) {
        if (used === limit) {
          lines.push(line)
          line = ""
          used = 0
        }
        line += letter
        used++
      }
    }
    lines.push(line)
  }
  return lines
}

export function managedDocumentSlides(saved: SavedDocument) {
  if (
    Buffer.byteLength(saved.title) + Buffer.byteLength(saved.content) >
    1024 * 1024
  ) {
    throw new UnsupportedPresentation(
      "Presentation export supports documents up to 1 MiB."
    )
  }
  if (
    /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/u.test(
      saved.content + saved.title
    )
  ) {
    throw new UnsupportedPresentation(
      "The document contains characters that PowerPoint cannot store."
    )
  }
  const pages: { heading: string; lines: string[] }[] = []
  for (const section of sectionsOf(saved)) {
    const title = wrap(section.heading, 33)
    if (title.length > 3)
      throw new UnsupportedPresentation(
        "A heading is too long for this presentation template."
      )
    const body = section.paragraphs.flatMap((paragraph) => [
      ...wrap(paragraph, lineLimit),
      "",
    ])
    if (body.length) body.pop()
    for (let at = 0; at < Math.max(1, body.length); at += bodyLineLimit) {
      if (pages.length >= 120)
        throw new UnsupportedPresentation(
          "Presentation export supports up to 120 slides."
        )
      pages.push({
        heading: title.join("\n"),
        lines: body.slice(at, at + bodyLineLimit),
      })
    }
  }
  return pages
}
