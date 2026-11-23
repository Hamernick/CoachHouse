"use client"

import { useEffect, useState } from "react"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import CopyIcon from "lucide-react/dist/esm/icons/copy"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { researchPhaseLabels, type ResearchPhase } from "../lib/research-phase"
import type { ResearchSource } from "../research-types"
import { ResearchSources } from "./research-sources"

export function ResearchChatReply({ text, sources = [] }: { text: string; sources?: ResearchSource[] }) {
  const [copied, setCopied] = useState<"ready" | "success" | "error">("ready")
  useEffect(() => {
    if (copied !== "success") return
    const timer = window.setTimeout(() => setCopied("ready"), 1600)
    return () => window.clearTimeout(timer)
  }, [copied])

  return <div className="space-y-2">
    <Bubble variant="ghost"><BubbleContent className="prose prose-sm dark:prose-invert min-w-0 max-w-full break-words">
      <Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
        img: () => null,
        a: ({ href, children }) => href && /^(https?:\/\/|\/(?![\/\\]))/i.test(href)
          ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <>{children}</>,
        table: ({ children }) => <div className="max-w-full overflow-x-auto"><table>{children}</table></div>,
        pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
      }}>{text}</Markdown>
    </BubbleContent></Bubble>
    {sources.length > 0 && <ResearchSources sources={sources} />}
    <div className="flex items-center gap-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" size="icon" variant="ghost" aria-label="Copy response"
            className="size-8 rounded-lg text-muted-foreground [@media(pointer:coarse)]:size-11"
            onClick={async () => {
              try { await navigator.clipboard.writeText(text); setCopied("success") }
              catch { setCopied("error") }
            }}>
            {copied === "success" ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{copied === "success" ? "Copied" : "Copy response"}</TooltipContent>
      </Tooltip>
      <span role="status" className={copied === "error" ? "text-xs text-muted-foreground" : "sr-only"}>
        {copied === "success" ? "Response copied." : copied === "error" ? "Copy failed. Try again." : ""}
      </span>
    </div>
  </div>
}

function CodeBlock({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState("")
  return <div className="max-w-full overflow-hidden">
    <pre className="overflow-x-auto">{children}</pre>
    <Button type="button" variant="ghost" size="sm" onClick={async event => {
      const text = event.currentTarget.previousElementSibling?.textContent
      if (text === undefined || text === null) return
      try { await navigator.clipboard.writeText(text); setStatus("Code copied.") }
      catch { setStatus("Copy failed.") }
    }}>Copy code</Button><span className="sr-only" role="status">{status}</span>
  </div>
}

export type ChatActivityStep = ResearchPhase | "started" | "succeeded" | "failed" | "canceled"
const activityLabels: Record<ChatActivityStep, string> = {
  ...researchPhaseLabels,
  started: "Request started.",
  succeeded: "Response saved.",
  failed: "Request failed.",
  canceled: "Request stopped.",
}

export function ResearchChatActivity({ steps }: { steps: readonly ChatActivityStep[] }) {
  return <details className="w-fit text-xs text-muted-foreground">
    <summary className="min-h-6 cursor-pointer content-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-11">Activity</summary>
    <ol className="ml-1.5 space-y-1 border-l border-border py-1 pl-3">
      {steps.map((step, index) => <li key={`${index}:${step}`}>{activityLabels[step]}</li>)}
    </ol>
  </details>
}
