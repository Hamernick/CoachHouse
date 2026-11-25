import Plus from "lucide-react/dist/esm/icons/plus"
import ArrowUp from "lucide-react/dist/esm/icons/arrow-up"

export const chatPanelClass = "flex h-[var(--workspace-chat-panel-height,min(34rem,60dvh))] min-w-0 flex-col"
export const chatComposerClass = "nodrag nopan nowheel relative flex min-w-0 flex-col gap-1 rounded-2xl border border-border bg-background p-2 shadow-none"
export const chatComposerFrameClass = "nodrag nopan nowheel relative isolate min-w-0"
export const chatComposerContextClass = "canvas-planning-material relative mx-3 -mt-3 flex min-w-0 items-center gap-1 rounded-2xl bg-muted px-2 pt-4 pb-1 sm:mx-4 dark:border-x dark:border-b dark:border-[color:var(--canvas-overlay-border)] dark:bg-[var(--canvas-overlay-tint)]"

export function ChatComposerPlaceholder({ unavailable = false, contextBar = false }: { unavailable?: boolean; contextBar?: boolean }) {
  return <div className={chatComposerFrameClass} data-managed-composer data-chat-placeholder
    role="group" aria-label={unavailable ? "Chat composer unavailable" : "Loading chat composer"} aria-busy={!unavailable}>
    <div data-composer-surface className={`${chatComposerClass} z-10 ${contextBar ? "border-b-transparent" : ""}`}>
      <div aria-hidden className="flex min-h-11 items-start px-1 pt-1.5">
        <div className="h-2.5 w-24 rounded-full bg-muted" />
      </div>
      <div aria-hidden data-composer-toolbar className="flex items-center justify-between text-muted-foreground">
        <span className="grid size-9 place-items-center"><Plus className="size-4" /></span>
        <span className="grid size-9 place-items-center rounded-full bg-muted"><ArrowUp className="size-4" /></span>
      </div>
    </div>
    {contextBar && <div aria-hidden className={chatComposerContextClass}>
      <div className="flex h-8 items-center gap-3 [@media(pointer:coarse)]:h-11">
        <span className="h-2.5 w-20 rounded-full bg-muted-foreground/20" />
        <span className="h-2.5 w-12 rounded-full bg-muted-foreground/20" />
      </div>
    </div>}
  </div>
}

export function WorkspaceChatLoading() {
  return <div data-workspace-chatkit data-workspace-chat-session className="pointer-events-none flex w-full flex-col gap-2" aria-busy="true">
    <div aria-hidden className="size-7 self-end" />
    <div aria-hidden className={`${chatPanelClass} justify-center border border-transparent px-6`}>
      <div className="mx-auto h-3 w-32 rounded-full bg-muted" />
    </div>
    <ChatComposerPlaceholder />
  </div>
}

export function WorkspaceChatDockLoading() {
  return <div className="pointer-events-none absolute bottom-16 left-1/2 z-[2] w-[min(48rem,calc(100%-2rem))] -translate-x-1/2">
    <WorkspaceChatLoading />
  </div>
}
