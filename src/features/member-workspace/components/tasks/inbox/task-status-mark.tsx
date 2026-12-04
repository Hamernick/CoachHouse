import { CircleCheck } from "lucide-react"
import type { InboxAction, InboxItem } from "@/lib/workspace/task-inbox-store"

export function taskStatusLabel(item: InboxAction | InboxItem) {
  if (item.completedAt !== null) return "Complete"
  if (item.startedAt != null || ("actions" in item && item.actions.some(action => action.startedAt != null || action.completedAt !== null))) return "In progress"
  return "Start"
}

export function TaskStatusMark({ item }: { item: InboxAction | InboxItem }) {
  const status = taskStatusLabel(item)
  if (status === "Complete") return <CircleCheck aria-label="Complete" role="img" className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
  const started = status === "In progress"
  return <span role="img" aria-label={started ? "In progress" : "Not started"}
    className={`inline-block size-5 shrink-0 rounded-full border-2 ${started ? "border-dashed border-orange-500" : "border-muted-foreground/50"}`} />
}
