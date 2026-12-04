import "server-only"

import { sanitizeHtml } from "@/lib/markdown/sanitize"
import { renderManagedPdfText, UnsupportedDocumentPdf } from "./managed-pdf-text"

export { UnsupportedDocumentPdf } from "./managed-pdf-text"

const paragraphTags = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote"])
const inlineTags = new Set(["strong", "b", "em", "i", "s", "del", "u", "span", "code"])

function savedText(content: string) {
  // The shared sanitizer canonicalizes entities and escapes markup in text and
  // attributes. Decode its text escapes once so literal "&amp;lt;" stays "&lt;".
  const parts: string[] = []
  for (const token of sanitizeHtml(content).match(/<[^>]+>|[^<]+/g) ?? []) {
    if (!token.startsWith("<")) {
      const text = token.replace(/[\t\n\r ]+/g, " ")
        .replace(/&(amp|lt|gt);/g, (_, name: string) => ({ amp: "&", lt: "<", gt: ">" })[name]!)
      parts.push(text)
      continue
    }
    const tag = /^<(\/?)([a-z][a-z0-9]*)\b/i.exec(token)
    if (!tag) throw new UnsupportedDocumentPdf("Unsupported document markup.")
    const [, closing, name] = tag
    if (name === "br") parts.push("\n")
    else if (paragraphTags.has(name)) {
      if (closing) parts.push("\n\n")
      else if (parts.length && !parts.at(-1)?.endsWith("\n")) parts.push("\n")
    } else if (!inlineTags.has(name)) {
      throw new UnsupportedDocumentPdf("PDF export supports text documents. Use HTML to retain this document’s rich content.")
    }
  }
  return parts.join("").trim()
}

export async function renderManagedDocumentPdf(title: string, content: string, updatedAt: string | null = null) {
  if (Buffer.byteLength(title) + Buffer.byteLength(content) > 1024 * 1024) {
    throw new UnsupportedDocumentPdf("PDF text export supports documents up to 1 MiB.")
  }
  return renderManagedPdfText(title, () => savedText(content), updatedAt)
}
