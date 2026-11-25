import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import type { ManagedWidget, ManagedWidgetNode } from "../lib/managed-widget"
import type { ResearchSource } from "../research-types"
import { ResearchSources } from "./research-sources"
import { ReplyActions } from "./reply-actions"

const surface = "min-w-0 max-w-full overflow-hidden rounded-xl border bg-card text-card-foreground"
function WidgetNode({ node }: { node: ManagedWidgetNode }): ReactNode {
  const children = "children" in node
    ? node.children.map((child, index) => <WidgetNode key={index} node={child} />)
    : undefined

  switch (node.type) {
    case "Card": return <div className={`${surface} flex flex-col gap-2 p-4`}>{children}</div>
    case "ListView": return <ul className={`${surface} m-0 list-none divide-y p-0`}>{children}</ul>
    case "ListViewItem": return <li className="flex min-w-0 flex-wrap items-center gap-2 px-4 py-3">{children}</li>
    case "Row": return <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>
    case "Col": return <div className="flex min-w-0 flex-col gap-1">{children}</div>
    case "Title": return <h3 className="min-w-0 whitespace-pre-wrap wrap-anywhere text-base font-semibold">{node.value}</h3>
    case "Text": return <p className="min-w-0 whitespace-pre-wrap wrap-anywhere text-sm">{node.value}</p>
    case "Caption": return <p className="min-w-0 whitespace-pre-wrap wrap-anywhere text-xs text-muted-foreground">{node.value}</p>
    case "Badge": return <Badge variant="secondary" className="max-w-full whitespace-normal wrap-anywhere text-start">{node.label}</Badge>
    case "Divider": return <hr className="w-full border-border" />
  }
}

function copyText(node: ManagedWidgetNode): string {
  if ("children" in node) return node.children.map(copyText).filter(Boolean).join(node.type === "Row" ? " " : "\n")
  if ("value" in node) return node.value
  return node.type === "Badge" ? node.label : ""
}

export function ManagedWidgetReply({ widget, sources = [] }: { widget: ManagedWidget; sources?: ResearchSource[] }) {
  return <div className="min-w-0 space-y-2">
    <WidgetNode node={widget} />
    {sources.length > 0 && <ResearchSources sources={sources} />}
    <ReplyActions text={copyText(widget)} />
  </div>
}
