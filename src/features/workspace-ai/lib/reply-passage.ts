import { z } from "zod"

const point = z.strictObject({ path: z.array(z.int().nonnegative()).max(100), offset: z.int().nonnegative() })
export const passageAnchorSchema = z.strictObject({ start: point, end: point, fingerprint: z.string().regex(/^[0-9a-f]{8}$/) })
export type PassageAnchor = z.infer<typeof passageAnchorSchema>
export const quotedReplySchema = z.strictObject({ turnId: z.uuid(), anchor: passageAnchorSchema })

export const quotedPrefix = (text: string | null) => text ? text.split(/\r?\n/).map(line => "> " + line).join("\n") + "\n\n" : ""

function fingerprint(text: string) {
  // Detect presentation changes. Read permission comes from the current conversation.
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return (hash >>> 0).toString(16).padStart(8, "0")
}

function textOf(range: Range) {
  const content = range.cloneContents()
  content.querySelectorAll("[data-quote-exclude]").forEach(element => element.remove())
  content.querySelectorAll("br").forEach(element => element.replaceWith("\n"))
  return content.textContent?.trim() ?? ""
}

function pointFor(body: Node, node: Node, offset: number) {
  const path: number[] = []
  while (node !== body && node.parentNode) {
    path.unshift(Array.prototype.indexOf.call(node.parentNode.childNodes, node))
    node = node.parentNode
  }
  return { path, offset }
}

export function captureReplyPassage(body: HTMLElement, range: Range) {
  if (!body.contains(range.startContainer) || !body.contains(range.endContainer)) return null
  const text = textOf(range)
  if (!text) return null
  const anchor = { start: pointFor(body, range.startContainer, range.startOffset),
    end: pointFor(body, range.endContainer, range.endOffset), fingerprint: fingerprint(text) }
  return passageAnchorSchema.safeParse(anchor).success ? { text, anchor } : null
}

export function restoreReplyPassage(body: HTMLElement, anchor: PassageAnchor) {
  const resolve = (path: number[]) => path.reduce<Node | undefined>((node, index) => node?.childNodes[index], body)
  const start = resolve(anchor.start.path), end = resolve(anchor.end.path)
  if (!start || !end) return null
  try {
    const range = body.ownerDocument.createRange()
    range.setStart(start, anchor.start.offset)
    range.setEnd(end, anchor.end.offset)
    const text = textOf(range)
    return text && fingerprint(text) === anchor.fingerprint ? text : null
  } catch { return null }
}
