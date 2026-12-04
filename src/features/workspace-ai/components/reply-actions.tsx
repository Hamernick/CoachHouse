"use client"

import { createContext, useContext, useEffect, useState, type ComponentProps, type ReactNode } from "react"
import { createPortal } from "react-dom"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import SquarePlusIcon from "lucide-react/dist/esm/icons/square-plus"
import LoaderCircle from "lucide-react/dist/esm/icons/loader-circle"
import CopyIcon from "lucide-react/dist/esm/icons/copy"
import { MessageFooter } from "@/components/ui/message"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

// Worksheet editors own their drafts while their actions live in the enclosing reply footer.
export const ReplyActionTarget = createContext<HTMLSpanElement | null>(null)

export function WorksheetReplyActions({ children }: { children: ReactNode }) {
  const target = useContext(ReplyActionTarget)
  return target ? createPortal(children, target) : null
}

export function ReplyAction({ label, tooltip = label, children, ...props }: {
  label: string
  tooltip?: string
} & Pick<ComponentProps<typeof Button>, "children" | "onClick" | "disabled" | "aria-describedby" | "aria-expanded" | "aria-controls" | "aria-haspopup" | "popoverTarget" | "ref">) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Button type="button" size="icon" variant="ghost" aria-label={label}
        className="size-8 rounded-lg text-muted-foreground [@media(pointer:coarse)]:size-11" {...props}>
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>{tooltip}</TooltipContent>
  </Tooltip>
}

export function AddToCanvasReplyAction({ placed, pending, disabled, onClick }: {
  placed: boolean; pending: boolean; disabled: boolean; onClick: () => void
}) {
  return <ReplyAction label={placed ? "Added to canvas" : "Add to canvas"}
    tooltip={placed ? "Added to canvas" : "Add to organization canvas"}
    disabled={disabled || pending || placed} onClick={onClick}>
    {pending ? <LoaderCircle aria-hidden className="motion-safe:animate-spin" /> : placed ? <CheckIcon aria-hidden /> : <SquarePlusIcon aria-hidden />}
  </ReplyAction>
}

export function ReplyActions({ text, children }: { text: string; children?: ReactNode }) {
  const [copied, setCopied] = useState<"ready" | "success" | "error">("ready")
  useEffect(() => {
    if (copied !== "success") return
    const timer = window.setTimeout(() => setCopied("ready"), 1600)
    return () => window.clearTimeout(timer)
  }, [copied])

  return <MessageFooter role="group" aria-label="Response actions" className="flex-wrap gap-1 px-0">
    <ReplyAction label="Copy response" tooltip={copied === "success" ? "Copied" : "Copy response"} onClick={async () => {
      try { await navigator.clipboard.writeText(text); setCopied("success") }
      catch { setCopied("error") }
    }}>{copied === "success" ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}</ReplyAction>
    {children}
    <span role="status" className={copied === "error" ? "text-xs text-muted-foreground" : "sr-only"}>
      {copied === "success" ? "Response copied." : copied === "error" ? "Copy failed. Try again." : ""}
    </span>
  </MessageFooter>
}
