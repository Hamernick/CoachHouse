import Plus from "lucide-react/dist/esm/icons/plus"
import ArrowUp from "lucide-react/dist/esm/icons/arrow-up"

export const chatPanelClass = "flex h-[var(--workspace-chat-panel-height,min(34rem,60dvh))] min-w-0 flex-col"
export const chatComposerClass = "nodrag nopan nowheel relative flex min-w-0 flex-col gap-1 rounded-2xl border border-border bg-background p-2 shadow-none"

export function ChatComposerPlaceholder({ unavailable = false, contextBar = false }: { unavailable?: boolean; contextBar?: boolean }) {
  return <div className={chatComposerClass} data-managed-composer data-chat-placeholder
    role="group" aria-label={unavailable ? "Chat composer unavailable" : "Loading chat composer"} aria-busy={!unavailable}>
    <div aria-hidden className="flex min-h-11 items-start px-1 pt-1.5">
      <div className="h-2.5 w-24 rounded-full bg-muted" />
    </div>
    <div aria-hidden data-composer-toolbar className="flex items-center justify-between text-muted-foreground">
      <span className="grid size-9 place-items-center"><Plus className="size-4" /></span>
      <span className="grid size-9 place-items-center rounded-full bg-muted"><ArrowUp className="size-4" /></span>
    </div>
    {contextBar && <div aria-hidden className="mt-1 flex items-center gap-3 border-t pt-1">
      <div className="flex h-8 items-center gap-3 [@media(pointer:coarse)]:h-11">
        <span className="h-2.5 w-20 rounded-full bg-muted" />
        <span className="h-2.5 w-12 rounded-full bg-muted" />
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
