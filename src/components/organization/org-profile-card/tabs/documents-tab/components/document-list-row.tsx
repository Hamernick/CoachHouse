import { Building2, UserRound } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { formatBytes } from "../helpers"
import type { LibraryItem } from "./documents-library-items"

export const listRow = "group/card relative isolate grid min-h-16 min-w-0 grid-cols-[2rem_2.25rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl pr-[5.5rem] @[38rem]/library-grid:pr-[max(8%,5.5rem)] after:pointer-events-none after:absolute after:inset-x-3 after:bottom-0 after:left-10 after:border-b after:border-border/55 before:pointer-events-none before:absolute before:top-[3px] before:bottom-[4px] before:right-0 before:left-8 before:-z-10 before:rounded-xl hover:before:bg-muted focus-within:before:bg-muted data-[selected=true]:before:bg-muted group-hover/document-source:before:bg-muted group-focus-within/document-source:before:bg-muted"
export const rowMenu = "absolute top-1/2 right-0 z-20 size-11 -translate-y-1/2 rounded-lg text-muted-foreground hover:text-foreground [@media(hover:hover)]:opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 data-[state=open]:opacity-100"
export const rowCaption = "pointer-events-none col-start-3 row-start-1 flex min-w-0 flex-col justify-center gap-0.5"
export const rowThumbnail = "pointer-events-none relative col-start-2 row-start-1 grid size-9 place-items-center overflow-hidden rounded-md"
export const rowDetail = "truncate text-xs leading-4 text-muted-foreground"

export function DocumentListIdentity({ mine, avatarUrl }: { mine?: boolean; avatarUrl?: string }) {
  const Icon = mine ? UserRound : Building2
  return <span className="pointer-events-none col-start-4 row-start-1 hidden w-28 items-center gap-2 text-sm text-muted-foreground @[38rem]/library-grid:flex">
    <Avatar presenceKey={mine ? "self" : undefined} className="size-5">{mine && avatarUrl && <AvatarImage src={avatarUrl} alt="" />}
      <AvatarFallback><Icon className="size-3" aria-hidden /></AvatarFallback>
    </Avatar>{mine ? "You" : "Workspace"}
  </span>
}

export function fileListDetail(item: LibraryItem) {
  const size = item.uploadedFile?.sizeBytes ?? (item.row?.source === "upload" ? item.row.document?.size :
    item.row?.source === "policy" ? item.row.policy.document?.size : null)
  const value = item.deletedAt ?? item.updatedAt ?? (item.row?.source === "policy" ? item.row.policy.updatedAt : null)
  const date = value ? new Date(value) : null
  let when
  if (date && Number.isFinite(date.getTime())) {
    const today = new Date()
    const days = (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) / 86_400_000
    when = new Intl.DateTimeFormat(undefined, days === 0 ? { hour: "numeric", minute: "2-digit" } :
      days > 0 && days < 7 ? { weekday: "long" } : { month: "short", day: "numeric", ...(today.getFullYear() !== date.getFullYear() && { year: "numeric" }) }).format(date)
  }
  return [when && (item.deletedAt ? "Deleted " + when : when), size == null ? null : size === 0 ? "0 B" : formatBytes(size)].filter(Boolean).join(" · ")
}
