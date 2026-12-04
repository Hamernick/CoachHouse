"use client"

import type { ComponentProps, ReactElement, ReactNode } from "react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  usePersonPresence,
  type PersonPresenceKey,
} from "./person-presence-context"

type PersonIdentity = {
  name: string
  image?: string | null
  subtitle?: string | null
  presenceKey: PersonPresenceKey
}

export function PersonPopoverHeader({
  name,
  image,
  subtitle,
  presenceKey,
}: PersonIdentity) {
  const status = usePersonPresence(presenceKey)
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase()
  return (
    <div className="flex items-center gap-2 px-2 py-1.5">
      <Avatar presenceKey={presenceKey} className="size-10">
        {image && <AvatarImage src={image} alt="" className="object-cover" />}
        <AvatarFallback>{initials || "?"}</AvatarFallback>
      </Avatar>
      <div className="min-w-0">
        <p className="text-sm font-medium break-words">{name}</p>
        {subtitle && (
          <p className="text-muted-foreground text-xs">{subtitle}</p>
        )}
        {status && <p className="text-muted-foreground text-xs">{status}</p>}
      </div>
    </div>
  )
}

export function PersonPopoverContent({ children, onCloseAutoFocus, ...person }: PersonIdentity &
  Pick<ComponentProps<typeof PopoverContent>, "onCloseAutoFocus"> & { children?: ReactNode }) {
  return (
    <PopoverContent onCloseAutoFocus={onCloseAutoFocus} aria-label={person.name} className="w-56 rounded-xl p-2">
      <PersonPopoverHeader {...person} />
      {children}
    </PopoverContent>
  )
}

export function PersonPopover({
  children,
  ...person
}: PersonIdentity & { children: ReactElement }) {
  return (
    <Popover>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PersonPopoverContent {...person} />
    </Popover>
  )
}
