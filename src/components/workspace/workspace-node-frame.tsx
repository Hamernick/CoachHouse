import type { ComponentProps, ReactNode } from "react"

import { cn } from "@/lib/utils"

export function WorkspaceNodeFrameRoot({
  className,
  ...props
}: ComponentProps<"article">) {
  return (
    <article
      data-workspace-node-part="root"
      className={cn(
        "border-border/70 bg-card/95 focus-visible:ring-ring/50 relative overflow-visible rounded-xl border shadow-sm focus-visible:ring-2 focus-visible:outline-none",
        className
      )}
      {...props}
    />
  )
}

export function WorkspaceNodeFrameSurface({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-workspace-node-part="surface"
      className={cn(
        "relative h-full min-h-0 w-full min-w-0 overflow-hidden rounded-[inherit]",
        className
      )}
      {...props}
    />
  )
}

export function WorkspaceNodeFrameHeader({
  className,
  ...props
}: ComponentProps<"header">) {
  return (
    <header
      data-workspace-node-part="header"
      className={cn(
        "flex w-full min-w-0 items-start gap-2.5 overflow-hidden",
        className
      )}
      {...props}
    />
  )
}

export function WorkspaceNodeFrameBody({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-workspace-node-part="body"
      className={cn("min-h-0 min-w-0 overflow-hidden", className)}
      {...props}
    />
  )
}

export function WorkspaceNodeFrameFooter({
  className,
  ...props
}: ComponentProps<"footer">) {
  return (
    <footer
      data-workspace-node-part="footer"
      className={cn(
        "flex w-full min-w-0 items-center overflow-hidden",
        className
      )}
      {...props}
    />
  )
}

export function WorkspaceParticleCaption({ title, className, leadingControl }: {
  title: string
  className?: string
  leadingControl?: ReactNode
}) {
  const caption = (
    <h3 data-workspace-particle-caption className={cn("text-foreground line-clamp-2 min-h-6 w-full shrink-0 px-2 pt-1 text-center text-xs leading-4 font-medium [overflow-wrap:anywhere]", leadingControl && "col-start-2", className)} title={title}>
      {title}
    </h3>
  )
  if (!leadingControl) return caption
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_fit-content(50%)_minmax(0,1fr)] items-center">
      {leadingControl}
      {caption}
    </div>
  )
}
