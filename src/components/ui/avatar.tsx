"use client"

import * as React from "react"
import * as AvatarPrimitive from "@radix-ui/react-avatar"

import { usePersonPresence, type PersonPresenceKey } from "@/components/people/person-presence-context"
import { cn } from "@/lib/utils"

function Avatar({
  className,
  presenceKey,
  children,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Root> & { presenceKey?: PersonPresenceKey }) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn(
        "relative flex size-8 shrink-0 overflow-hidden rounded-full",
        presenceKey && "overflow-visible [&>[data-slot=avatar-image]]:rounded-[inherit]",
        className
      )}
      {...props}
    >
      {children}
      {presenceKey && <PersonStatusDot identity={presenceKey} />}
    </AvatarPrimitive.Root>
  )
}

function AvatarImage({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  return (
    <AvatarPrimitive.Image
      data-slot="avatar-image"
      className={cn("aspect-square size-full", className)}
      {...props}
    />
  )
}

function AvatarFallback({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Fallback>) {
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(
        "bg-muted flex size-full items-center justify-center rounded-full",
        className
      )}
      {...props}
    />
  )
}

function AvatarBadge({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="avatar-badge" className={cn("absolute right-0 bottom-0 z-10 size-2 rounded-full ring-1 ring-background", className)} {...props} />
}

function PersonStatusDot({ identity }: { identity: PersonPresenceKey }) {
  const status = usePersonPresence(identity)
  if (!status) return null
  return <AvatarBadge role="img" aria-label={status} title={status}
    className={status === "Online" ? "bg-emerald-500" : status === "Offline" ? "bg-zinc-400" : "border border-muted-foreground bg-background"} />
}

function AvatarGroup({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="avatar-group" className={cn("isolate flex -space-x-2", className)} {...props} />
}

function AvatarGroupCount({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="avatar-group-count" className={cn("border-card bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-full border-2 text-[10px] font-semibold", className)} {...props} />
}

export { Avatar, AvatarImage, AvatarFallback, AvatarBadge, AvatarGroup, AvatarGroupCount }
