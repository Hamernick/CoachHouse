"use client"

import { chatRoleRequired } from "../lib/research-conversation"

import { createContext, useContext, useLayoutEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from "react"
import { usePathname } from "next/navigation"
import { WorkspaceSidebarLoadingRows } from "@/components/workspace/workspace-page-loading"
import ChevronDownIcon from "lucide-react/dist/esm/icons/chevron-down"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ChatSidebarRow } from "./chat-sidebar-row"
import SquarePenIcon from "lucide-react/dist/esm/icons/square-pen"
import { SidebarGroup, SidebarGroupContent, SidebarMenu } from "@/components/ui/sidebar"
import type { useResearchConversation } from "./use-research-conversation"

type ChatSidebarProps = {
  conversation: ReturnType<typeof useResearchConversation>; disabled: boolean; onNew: () => void; onDeleted?: () => void
}
type SidebarState = { available: boolean; current: (ChatSidebarProps & { owner: symbol }) | null }
const SidebarStateContext = createContext<SidebarState>({ available: false, current: null })
const SidebarPublisher = createContext<Dispatch<SetStateAction<SidebarState>> | null>(null)

export function WorkspaceChatNavigationProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SidebarState>({ available: false, current: null })
  return <SidebarPublisher.Provider value={setState}><SidebarStateContext.Provider value={state}>{children}</SidebarStateContext.Provider></SidebarPublisher.Provider>
}

export function WorkspaceChatSidebarSlot() {
  const state = useContext(SidebarStateContext)
  const workspace = usePathname() === "/workspace"
  const canLoad = workspace && process.env.NEXT_PUBLIC_WORKSPACE_AI_ENABLED === "true"
  return <div data-workspace-chat-sidebar data-workspace-loading-only={state.available ? undefined : true}>
    {(state.available || canLoad) && <ChatSidebarContents presentation={state.current} />}
  </div>
}

// Canvas sessions publish only their currently authorized controls. The shell
// owns the navigation DOM and disclosure state, so a canvas remount cannot
// remove the Recents section or reset its expansion. No history is cached here.
export function WorkspaceChatSidebar({ conversation, disabled, onNew, onDeleted }: ChatSidebarProps) {
  const publish = useContext(SidebarPublisher)
  const [owner] = useState(() => Symbol("chat-sidebar"))
  useLayoutEffect(() => {
    publish?.({ available: true, current: { owner, conversation, disabled, onNew, onDeleted } })
    return () => publish?.(state => state.current?.owner === owner ? { ...state, current: null } : state)
  }, [publish, owner, conversation, disabled, onNew, onDeleted])
  return null
}

function ChatSidebarContents({ presentation }: { presentation: ChatSidebarProps | null }) {
  const [open, setOpen] = useState(true)
  const conversation = presentation?.conversation
  const blocked = !presentation || presentation.disabled || Boolean(conversation?.mutating)
  const entries = [...(conversation?.entries ?? [])].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  return <SidebarGroup aria-label="Chats">
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex h-8 items-center justify-between px-2">
        <CollapsibleTrigger asChild><Button type="button" variant="ghost" size="sm" className="group/recents h-7 gap-1 px-0 has-[>svg]:px-0 text-xs font-normal text-muted-foreground hover:bg-transparent" aria-label="Recents">
          Recents<ChevronDownIcon aria-hidden className={`size-3 transition-transform motion-reduce:transition-none opacity-0 group-hover/recents:opacity-100 group-focus-visible/recents:opacity-100 [@media(hover:none)]:opacity-100 ${open ? "" : "-rotate-90"}`} />
        </Button></CollapsibleTrigger>
        <Tooltip><TooltipTrigger asChild><Button type="button" variant="ghost" size="icon" className="size-7 rounded-md text-muted-foreground" onClick={presentation?.onNew} disabled={blocked} aria-label="New chat"><SquarePenIcon aria-hidden className="size-3.5" /></Button></TooltipTrigger><TooltipContent>New chat</TooltipContent></Tooltip>
      </div>
      <CollapsibleContent><SidebarGroupContent>
        {conversation?.error ? <p role="status" className="px-2 py-1 text-sm text-muted-foreground">{conversation.error === chatRoleRequired ? "Chat access required." : "Chats temporarily unavailable."}</p>
          : <SidebarMenu>{conversation && entries.map(entry => <ChatSidebarRow key={entry.rootId} entry={entry} selected={conversation.rootId === entry.rootId} disabled={blocked}
            onOpen={() => void conversation.show(entry.rootId)} onUpdate={conversation.update} onDeleted={presentation?.onDeleted} />)}</SidebarMenu>}
        {conversation?.hasOlderChats && !conversation.error && <Button type="button" variant="ghost" size="sm"
          disabled={blocked || conversation.loading || conversation.loadingOlderChats} onClick={() => void conversation.loadOlderChats()}>
          Load older chats
        </Button>}
        {!conversation && <div data-workspace-loading-only><WorkspaceSidebarLoadingRows label="Loading chats…" /></div>}
        {conversation && !conversation.error && entries.length === 0 && (conversation.entriesLoaded
          ? <p role="status" className="px-2 py-1 text-sm text-muted-foreground">No chats</p>
          : <WorkspaceSidebarLoadingRows label="Loading chats…" />)}
      </SidebarGroupContent></CollapsibleContent>
    </Collapsible>
  </SidebarGroup>
}
