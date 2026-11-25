// The hydrated ChatKit subset rendered by the custom chat. No model-authored actions or styles.
type WidgetContent =
  | { type: "Title" | "Caption" | "Text"; value: string }
  | { type: "Badge"; label: string }
  | { type: "Divider" }
  | { type: "Row" | "Col"; children: WidgetContent[] }

type ListItem = { type: "ListViewItem"; children: WidgetContent[] }
export type ManagedWidget = { type: "Card"; children: WidgetContent[] } | { type: "ListView"; children: ListItem[] }
export type ManagedWidgetNode = ManagedWidget | ListItem | WidgetContent

const childLimit = 12
const nodeLimit = 48
const depthLimit = 6

function isWidget(value: unknown): value is ManagedWidget {
  let nodes = 0
  let hasText = false

  function visit(node: unknown, depth: number, parent?: string): boolean {
    if (depth > depthLimit || ++nodes > nodeLimit || !node || typeof node !== "object" || Array.isArray(node)) return false
    const { type, children, value, label } = node as Record<string, unknown>
    if (typeof type !== "string") return false
    const keyCount = Object.keys(node).length
    const root = type === "Card" || type === "ListView"
    if (root !== (parent === undefined) || (type === "ListViewItem") !== (parent === "ListView")) return false

    switch (type) {
      case "Badge":
      case "Title":
      case "Caption":
      case "Text": {
        const text = type === "Badge" ? label : value
        if (keyCount !== 2 || typeof text !== "string" || text.length > 600 || text.trim().length === 0) return false
        hasText = true
        return true
      }
      case "Divider":
        return keyCount === 1
      case "Card":
      case "ListView":
      case "ListViewItem":
      case "Row":
      case "Col":
        return keyCount === 2 && Array.isArray(children) && children.length > 0 && children.length <= childLimit &&
          children.every(child => visit(child, depth + 1, type))
      default:
        return false
    }
  }

  return visit(value, 1) && hasText
}

export function parseManagedWidget(text: string): ManagedWidget | null {
  if (text.length > 12_000 || !text.trimStart().startsWith("{")) return null
  try {
    const value: unknown = JSON.parse(text)
    return isWidget(value) ? value : null
  } catch {
    return null
  }
}
