"use client"

import { createContext } from "react"
import { createPortal } from "react-dom"
import SearchIcon from "lucide-react/dist/esm/icons/search"

import { HeaderActionsPortal } from "@/components/header-actions-portal"
import { Button } from "@/components/ui/button"

export const OrganizationSearchSlot = createContext<((host: HTMLSpanElement | null) => void) | null>(null)

export function GlobalSearchTriggers({ onOpen, organizationHost }: {
  onOpen: () => void
  organizationHost?: HTMLSpanElement | null
}) {
  const button = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={organizationHost ? "size-7 rounded-full [@media(pointer:coarse)]:size-11" : undefined}
      onClick={onOpen}
      data-tour="global-search-button"
      aria-label="Open search"
      aria-keyshortcuts="Meta+K Control+K"
      title="Search (⌘K / Ctrl+K)"
    >
      <SearchIcon className="h-4 w-4" aria-hidden />
    </Button>
  )
  if (organizationHost === undefined) return <HeaderActionsPortal slot="search">{button}</HeaderActionsPortal>
  return organizationHost ? createPortal(button, organizationHost) : null
}
