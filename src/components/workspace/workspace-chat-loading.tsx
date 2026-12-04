import { ComposerTooltip } from "@/components/workspace/composer-tooltip"
import type { ContextType, DragEvent, ReactNode } from "react"
import { Tasks, WidgetAdd } from "@openai/apps-sdk-ui/components/Icon"
import styles from "./workspace-chat-session.module.css"
import { toast } from "sonner"
import { ComposerCalendarSlot } from "@/components/app-shell/calendar-composer-slot"
import { WorkspaceFilesIcon } from "@/components/workspace/workspace-files-icon"
import { Button } from "@/components/ui/button"
import type { WorkspaceChatPanels } from "./work-composer-context"
import Plus from "lucide-react/dist/esm/icons/plus"
import ArrowUp from "lucide-react/dist/esm/icons/arrow-up"

export const chatSessionClass = `${styles.session} flex w-full min-w-0 flex-col gap-2`
export const chatDisclosureClass = "size-7 self-end rounded-full [@media(pointer:coarse)]:size-11"

export const chatPanelClass = "flex h-[var(--workspace-chat-panel-height,min(34rem,60dvh))] min-w-0 flex-col"
export const chatComposerClass = "nodrag nopan nowheel relative flex min-w-0 flex-col gap-1 rounded-2xl border border-border bg-background p-2 shadow-none"
export const chatComposerFrameClass = "nodrag nopan nowheel relative isolate mx-auto w-full min-w-0 max-w-3xl"
export const chatComposerContextClass = "canvas-glass canvas-planning-material relative mx-3 -mt-3 flex min-w-0 items-center gap-1 rounded-2xl border-x border-b px-2 pt-4 pb-1 sm:mx-4"
export const chatComposerActionClass = "disabled:pointer-events-auto min-w-0 gap-2 rounded-lg px-2.5 font-normal text-foreground/80 hover:bg-background/80 hover:text-foreground aria-expanded:bg-background [@media(pointer:coarse)]:min-h-11"

type ChatPanels = ContextType<typeof WorkspaceChatPanels>
const composerIconClass = "size-9 shrink-0 rounded-full aria-expanded:bg-muted [@media(pointer:coarse)]:size-11"

function ComposerToolsButton({ panels }: { panels: NonNullable<ChatPanels> }) {
  const { buttonId, panelId, register, expanded, toggle } = panels.tools
  return <ComposerTooltip label="Tools"><Button ref={register} id={buttonId} type="button" variant="ghost" size="icon"
    className={composerIconClass}
    aria-label="Tools" data-setup-guide-tab="tools" aria-expanded={expanded}
    aria-controls={expanded ? panelId : undefined} onClick={toggle}><WidgetAdd aria-hidden /></Button></ComposerTooltip>
}

function allowTaskDrop(event: DragEvent<HTMLButtonElement>) {
  if (!event.dataTransfer.types.some(type => type === "Files" || type === "text/plain")) return false
  event.preventDefault()
  event.stopPropagation()
  return true
}

async function saveTaskDrop(event: DragEvent<HTMLButtonElement>, panels: NonNullable<ChatPanels>) {
  if (!allowTaskDrop(event)) return
  const files = Array.from(event.dataTransfer.files)
  const text = event.dataTransfer.getData("text/plain")
  if (!panels.tasks.expanded) panels.tasks.toggle()
  try {
    const { addInboxItems, inboxDropEntries } = await import("@/lib/workspace/task-inbox-store")
    const entries = inboxDropEntries(files, text)
    if (!entries.length) return
    await addInboxItems(panels.taskScope, entries)
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel("task-inbox:" + panels.taskScope)
      channel.postMessage("added")
      channel.close()
    }
  } catch {
    toast.error("Couldn’t save the dropped tasks on this device.")
  }
}

function ComposerTasksButton({ panels }: { panels: NonNullable<ChatPanels> }) {
  const { buttonId, panelId, register, expanded, toggle } = panels.tasks
  return <ComposerTooltip label="Tasks"><Button ref={register} id={buttonId} type="button" variant="ghost" size="icon"
    className={composerIconClass}
    aria-label="Tasks" data-setup-guide-tab="tasks" aria-expanded={expanded}
    aria-controls={expanded ? panelId : undefined} onClick={toggle}
    onDragOver={event => { if (allowTaskDrop(event)) event.dataTransfer.dropEffect = "copy" }}
    onDrop={event => void saveTaskDrop(event, panels)}><Tasks aria-hidden /></Button></ComposerTooltip>
}

export function ComposerPanelButtons({ panels }: { panels?: ChatPanels }) {
  return panels ? <div data-composer-panel-controls className="flex shrink-0 items-center gap-1">
    <ComposerToolsButton panels={panels} />
    <ComposerTasksButton panels={panels} />
  </div> : null
}

export function ComposerAcceleratorButton({ panels }: { panels?: ChatPanels }) {
  if (!panels) return null
  const { buttonId, panelId, register, expanded, toggle } = panels.accelerator
  return <ComposerTooltip label="Accelerator"><Button ref={register} id={buttonId} type="button" variant="ghost" size="sm"
    className={chatComposerActionClass}
    aria-label="Accelerator" data-setup-guide-tab="accelerator" aria-expanded={expanded}
    aria-controls={expanded ? panelId : undefined} onClick={toggle}>Accelerator</Button></ComposerTooltip>
}

export function ChatComposerPlaceholder({ unavailable = false, contextBar = false, panels }: { unavailable?: boolean; contextBar?: boolean; panels?: ChatPanels }) {
  const files = panels?.documents
  const showContext = Boolean(contextBar || files)
  return <div className={chatComposerFrameClass} data-managed-composer data-chat-placeholder
    role="group" aria-label={unavailable ? "Chat composer unavailable" : "Loading chat composer"} aria-busy={!unavailable}>
    <div data-composer-surface className={`${chatComposerClass} z-10 ${showContext ? "border-b-transparent" : ""}`}>
      <div aria-hidden className="flex min-h-11 items-start px-1 pt-1.5">
        <div className="h-2.5 w-24 rounded-full bg-muted" />
      </div>
      <div data-composer-toolbar className="flex flex-wrap items-center justify-end gap-1 text-muted-foreground">
        <div data-composer-start className="me-auto flex max-w-full flex-wrap items-center gap-1">
          <span aria-hidden className="grid size-9 place-items-center [@media(pointer:coarse)]:size-11"><Plus className="size-4" /></span>
          <ComposerPanelButtons panels={panels} />
        </div>
        <span aria-hidden className="grid size-9 place-items-center rounded-full bg-muted"><ArrowUp className="size-4" /></span>
      </div>
    </div>
    {showContext && <div className={chatComposerContextClass} data-composer-context-bar>
      <div className="flex h-8 min-w-0 items-center gap-3 [@media(pointer:coarse)]:h-11">
        <span aria-hidden className="h-2.5 min-w-0 w-20 rounded-full bg-muted-foreground/20" />
        {files ? <div className="flex shrink-0 items-center gap-1"><ComposerTooltip label="Files"><Button type="button" variant="ghost" size="sm" ref={files.register} id={files.buttonId}
          className={chatComposerActionClass}
          data-setup-guide-tab="documents" aria-expanded={files.expanded} aria-controls={files.expanded ? files.panelId : undefined}
          onClick={files.toggle}><WorkspaceFilesIcon active={files.expanded} /> Files</Button></ComposerTooltip>
          <ComposerAcceleratorButton panels={panels} />
        </div> : <span aria-hidden className="h-2.5 w-12 rounded-full bg-muted-foreground/20" />}
      </div>
      <ComposerCalendarSlot />
    </div>}
  </div>
}

export function ChatTranscriptPanel({ state, id, hidden, children }: {
  state: "loading" | "welcome" | "conversation" | "unavailable"
  id?: string
  hidden?: boolean
  children?: ReactNode
}) {
  const welcome = state === "welcome"
  return <div id={id} hidden={hidden} data-chat-transcript-state={state} data-chat-welcome={welcome || undefined}
    role={state === "conversation" ? undefined : "region"} aria-label={state === "conversation" ? undefined : "Chat conversation"}
    aria-busy={state === "loading" || undefined} className={styles.panel}>
    <div data-workspace-chat-transcript-panel className={styles.panelBody}>
      {state === "loading" ? <div data-chat-transcript-skeleton className="grid h-full place-items-center px-6">
        <span className="sr-only" role="status">Loading chat…</span>
        <div aria-hidden className="h-3 w-32 rounded-full bg-muted" />
      </div> : welcome ? <p className="px-4 text-center text-xl font-medium">What should we work on?</p> : children}
    </div>
  </div>
}

export function WorkspaceChatLoading() {
  return <div data-workspace-chatkit data-workspace-chat-session className={`${chatSessionClass} pointer-events-none`}>
    <div aria-hidden data-chat-disclosure-placeholder className={chatDisclosureClass} />
    <ChatTranscriptPanel state="loading" />
    <ChatComposerPlaceholder contextBar />
  </div>
}

export const workspaceChatDockClass = "absolute inset-x-0 bottom-2 z-[2] mx-auto w-[min(40rem,calc(100%-2rem))] lg:w-[min(48rem,calc(100%-2rem))]"

export function WorkspaceChatDockLoading() {
  return <div data-workspace-chat-docked className={`pointer-events-none ${workspaceChatDockClass}`}>
    <WorkspaceChatLoading />
  </div>
}
