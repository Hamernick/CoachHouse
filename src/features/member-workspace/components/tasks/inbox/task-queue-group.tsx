import { CheckCircleDashed, CheckCircleFilled } from "@openai/apps-sdk-ui/components/Icon"
import { Button } from "@/components/ui/button"
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace"
import type { InboxItem } from "@/lib/workspace/task-inbox-store"
import { TaskStatusMark, taskStatusLabel } from "./task-status-mark"

function TaskQueueRow({ item, onSelect }: { item: InboxItem; onSelect: (item: InboxItem) => void }) {
  return <Button type="button" variant="ghost" data-task-row={item.id}
    className="h-auto min-h-7 justify-start px-0 py-0.5 font-normal" onClick={() => onSelect(item)}>
    <TraceLine className="flex-1">
      <TraceIcon className="[&>*]:size-4"><TaskStatusMark item={item} /></TraceIcon>
      <TraceTitle>{item.title}</TraceTitle>
      <TraceDescription className="ml-auto text-right text-xs">{taskStatusLabel(item)}</TraceDescription>
    </TraceLine>
  </Button>
}

export function TaskQueueGroup({ completed = false, items, open, setOpen, onSelect }: {
  completed?: boolean
  items: InboxItem[]
  open: boolean
  setOpen: (open: boolean) => void
  onSelect: (item: InboxItem) => void
}) {
  const Icon = completed ? CheckCircleFilled : CheckCircleDashed
  const label = completed ? "completed" : "to do"
  return <TraceCollapsible open={open} onOpenChange={setOpen}>
    <TraceCollapsibleTrigger className="min-h-7">
      <TraceLine><TraceIcon className={completed ? "text-emerald-600 dark:text-emerald-400" : "text-orange-600 dark:text-orange-400"}><Icon /></TraceIcon><TraceTitle>{items.length} {label}</TraceTitle></TraceLine>
    </TraceCollapsibleTrigger>
    <TraceCollapsibleContent inert={!open || undefined} aria-hidden={!open || undefined}>
      <Trace role="group" aria-label={completed ? "Completed tasks" : "To do tasks"} className="gap-1 *:has-[>[data-slot=trace-line]]:w-full">
        {items.map(item => <TaskQueueRow key={item.id} item={item} onSelect={onSelect} />)}
        {completed && !items.length && <p className="text-xs">No completed tasks yet</p>}
      </Trace>
    </TraceCollapsibleContent>
  </TraceCollapsible>
}
