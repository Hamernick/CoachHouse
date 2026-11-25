import "server-only"
import { readFileSync } from "node:fs"
import { join } from "node:path"

let instructions: string | undefined

export function managedWidgetAuthoringEnabled() {
  return process.env.WORKSPACE_AI_WIDGET_AUTHORING_ENABLED === "1" &&
    process.env.NEXT_PUBLIC_WORKSPACE_AI_PRESENTATION === "1"
}

// Studio's AGENTS.md also teaches design-time template construction. The live
// chat needs only its design and text rules for the components we render.
export function managedWidgetAuthoringInstructions() {
  if (!managedWidgetAuthoringEnabled()) return null
  if (instructions) return instructions
  const guide = readFileSync(join(process.cwd(), "src/features/workspace-ai/authoring/widget-builder/AGENTS.md"), "utf8")
  function excerpt(from: string, to: string) {
    const start = guide.indexOf(from)
    const end = guide.indexOf(to, start + from.length)
    if (start < 0 || end < 0) throw new Error("Widget Builder guide section missing")
    return guide.slice(start, end).trim()
  }
  instructions = [
    "Use ordinary text for conversation. When the user requests a visual card or list, design a small widget using these Widget Builder rules.",
    excerpt("Select the minimal data needed.", "3. Validate"),
    excerpt("**What are widgets?**", "Widgets are typically"),
    excerpt("### Opinionated default", "Widget UI automatically"),
    excerpt("**Text values**", "```tsx"),
    "Deliver a hydrated JSON tree only, with no code fences, schema or template. Use Card for a single item and ListView for a collection. The only property on containers besides type is children. ListView children must be ListViewItem. Card, ListViewItem, Row and Col accept Title, Text, Caption (value), Badge (label), Divider (type only), Row and Col. Use plain strings, at most 12 children per container, 48 nodes, six levels and 1500 characters for the complete reply. Example: {\"type\":\"Card\",\"children\":[{\"type\":\"Title\",\"value\":\"Meeting agenda\"},{\"type\":\"Text\",\"value\":\"Review the budget.\"}]}. Keep editable choice forms on the plan_form path when enabled. The app owns all actions.",
  ].join("\n")
  return instructions
}
