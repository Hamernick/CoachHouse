"use client"

import { useEffect, useRef, useState } from "react"
import MoreHorizontalIcon from "lucide-react/dist/esm/icons/ellipsis"
import PencilIcon from "lucide-react/dist/esm/icons/pencil"
import PinIcon from "lucide-react/dist/esm/icons/pin"
import PinOffIcon from "lucide-react/dist/esm/icons/pin-off"
import LoaderCircle from "lucide-react/dist/esm/icons/loader-circle"
import XIcon from "lucide-react/dist/esm/icons/x"
import { Button } from "@/components/ui/button"
import TrashIcon from "lucide-react/dist/esm/icons/trash-2"
import { toast } from "sonner"
import { Input } from "@/components/ui/input"
import { SidebarMenuItem, SidebarMenuButton, SidebarMenuAction } from "@/components/ui/sidebar"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog"
import type { ChatMutation, ResearchConversationEntry } from "../lib/research-conversation"

export function ChatSidebarRow({ entry, selected, disabled, onOpen, onUpdate, onDeleted }: {
  entry: ResearchConversationEntry; selected: boolean; disabled: boolean; onOpen: () => void
  onUpdate: (change: ChatMutation) => Promise<string | null>; onDeleted?: () => void
}) {
  const title = entry.title || new Date(entry.createdAt).toLocaleString(undefined, {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  })
  const [renaming, setRenaming] = useState(false), [name, setName] = useState(title)
  const [deleting, setDeleting] = useState(false), [pending, setPending] = useState(false)
  const input = useRef<HTMLInputElement>(null), row = useRef<HTMLButtonElement>(null)
  const edited = useRef(false)
  useEffect(() => {
    if (!renaming) { if (edited.current && !disabled && !pending) { row.current?.focus(); edited.current = false } return }
    if (pending || disabled) return
    edited.current = true
    const frame = requestAnimationFrame(() => { input.current?.focus(); input.current?.select() })
    return () => cancelAnimationFrame(frame)
  }, [renaming, disabled, pending])
  const identity = { rootId: entry.rootId, revision: entry.metadataRevision ?? 0 }
  const finish = async (change: ChatMutation) => {
    setPending(true)
    const error = await onUpdate(change).catch(() => "Couldn’t confirm the chat update. Please try again.")
    setPending(false)
    if (error) { toast.error(error); return }
    if (change.action === "rename") { setRenaming(false); row.current?.focus() }
    if (change.action === "delete") { setDeleting(false); if (selected) onDeleted?.() }
  }
  const pin = () => void finish({ ...identity, action: "pin", pinned: !entry.pinned })
  const Pin = entry.pinned ? PinOffIcon : PinIcon
  return <SidebarMenuItem>
    {renaming ? <form onSubmit={event => { event.preventDefault(); if (name.trim() && !pending) void finish({ ...identity, action: "rename", title: name.trim() }) }}>
      <Input ref={input} aria-label="Chat name" value={name} maxLength={120} disabled={pending} className="h-8 text-sm"
        onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === "Escape") { setRenaming(false); row.current?.focus() } }} />
    </form> : <>
      <SidebarMenuButton type="button" ref={row} className="pr-14 group-has-data-[sidebar=menu-action]/menu-item:pr-14 font-normal data-[active=true]:font-normal" title={title} isActive={selected}
        aria-current={selected ? "page" : undefined} disabled={disabled || pending} onClick={onOpen}><span className="truncate">{title}</span></SidebarMenuButton>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><SidebarMenuAction type="button" showOnHover className="right-7" aria-label={`Options for ${title}`} disabled={disabled || pending}><MoreHorizontalIcon aria-hidden /></SidebarMenuAction></DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="bottom" className="w-40 rounded-xl shadow-none" onCloseAutoFocus={event => {
          if (renaming) { event.preventDefault(); input.current?.focus(); input.current?.select() }
        }}><DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => { setName(title); setRenaming(true) }}><PencilIcon aria-hidden />Rename</DropdownMenuItem>
          <DropdownMenuItem onSelect={pin}><Pin aria-hidden />{entry.pinned ? "Unpin" : "Pin"}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}><TrashIcon aria-hidden />Delete</DropdownMenuItem>
        </DropdownMenuGroup></DropdownMenuContent>
      </DropdownMenu>
      <SidebarMenuAction type="button" showOnHover={!entry.pinned} aria-label={`${entry.pinned ? "Unpin" : "Pin"} ${title}`} aria-pressed={Boolean(entry.pinned)} disabled={disabled || pending} onClick={pin}>
        <PinIcon aria-hidden />
      </SidebarMenuAction>
    </>}
    <AlertDialog open={deleting} onOpenChange={open => { if (!pending) setDeleting(open) }}><AlertDialogContent
      className="gap-5 rounded-3xl bg-popover p-5 text-popover-foreground sm:max-w-sm"
      onEscapeKeyDown={event => { if (pending) event.preventDefault() }}>
      <AlertDialogHeader className="gap-2 text-left">
        <AlertDialogTitle className="pr-8">Delete chat?</AlertDialogTitle>
        <AlertDialogDescription className="break-words leading-relaxed">
          Deleting “{title}” from your history can’t be undone. Plans on the board will stay.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <Button type="button" variant="ghost" size="icon" aria-label="Close" disabled={pending}
        className="absolute right-3 top-3 size-8 rounded-full text-muted-foreground" onClick={() => setDeleting(false)}>
        <XIcon aria-hidden />
      </Button>
      <AlertDialogFooter className="flex-row flex-wrap justify-end">
        <AlertDialogCancel className="rounded-full border-transparent bg-muted shadow-none dark:bg-muted" disabled={pending}>Cancel</AlertDialogCancel>
        <AlertDialogAction className="min-w-28 rounded-full bg-destructive/10 text-destructive shadow-none hover:bg-destructive/20 disabled:opacity-100"
          disabled={pending} aria-busy={pending} onClick={event => { event.preventDefault(); void finish({ ...identity, action: "delete" }) }}>
          {pending && <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />}
          {pending ? "Deleting…" : "Delete chat"}
        </AlertDialogAction>
      </AlertDialogFooter>
      <span className="sr-only" role="status">{pending ? "Deleting chat…" : ""}</span>
    </AlertDialogContent></AlertDialog>
  </SidebarMenuItem>
}
