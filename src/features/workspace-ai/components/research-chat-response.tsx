"use client"

import { useRef, useState, type ReactNode } from "react"
import type { PassageAnchor } from "../lib/reply-passage"
import { navigateReplySelection, ReplyQuoteAction } from "./reply-quote-action"
import { ReplyActions } from "./reply-actions"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { researchPhaseLabels, type ResearchPhase } from "../lib/research-phase"
import type { ResearchSource } from "../research-types"
import { ResearchSources } from "./research-sources"

export function ResearchChatReply({ text, sources = [], onQuote, quoteTurnId, worksheet, streaming = false }: {
  worksheet?: { before: string; after: string; content: ReactNode }; text: string; sources?: ResearchSource[]; quoteTurnId?: string; onQuote?: (text: string, anchor: PassageAnchor) => void; streaming?: boolean
}) {
  const body = useRef<HTMLDivElement>(null)
  const renderMarkdown = (value: string) => <Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
        img: () => null,
        a: ({ href, children }) => href && /^(https?:\/\/|\/(?![\/\\]))/i.test(href)
          ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <>{children}</>,
        table: ({ children }) => <div className="not-prose nodrag nopan nowheel my-2 min-w-0 max-w-full overflow-hidden rounded-lg border bg-card text-card-foreground">
          <Table className="border-collapse text-[13px] leading-5">{children}</Table>
        </div>,
        thead: ({ children }) => <TableHeader className="bg-muted">{children}</TableHeader>,
        tbody: ({ children }) => <TableBody>{children}</TableBody>,
        tr: ({ children }) => <TableRow>{children}</TableRow>,
        th: ({ children, style }) => <TableHead scope="col" style={style} className="h-8 border-r px-3 py-1 text-xs font-semibold whitespace-normal last:border-r-0">{children}</TableHead>,
        td: ({ children, style }) => <TableCell style={style} className="border-r px-3 py-1 whitespace-normal last:border-r-0">{children}</TableCell>,
        pre: ({ children }) => <CodeBlock streaming={streaming}>{children}</CodeBlock>,
      }}>{value}</Markdown>
  return <div data-reply-frame="" className="relative space-y-2">
    <Bubble variant="ghost"><BubbleContent ref={body} tabIndex={onQuote && !streaming ? 0 : undefined}
      onKeyDown={onQuote && !streaming ? navigateReplySelection : undefined}
      aria-keyshortcuts={onQuote && !streaming ? "Shift+ArrowRight Shift+ArrowLeft" : undefined}
      data-reply-quote-origin={quoteTurnId} data-reply-quote-body={onQuote && !streaming ? "" : undefined} className="prose prose-sm dark:prose-invert min-w-0 max-w-full break-words">
      {worksheet ? <>{renderMarkdown(worksheet.before)}
        {worksheet.content && <div data-quote-exclude="" className="not-prose min-w-0">{worksheet.content}</div>}
        {renderMarkdown(worksheet.after)}</> : renderMarkdown(text)}
    </BubbleContent></Bubble>
    {sources.length > 0 && <ResearchSources sources={sources} />}
    {!streaming && <ReplyActions text={text}>
      {onQuote && <ReplyQuoteAction key={text} body={body} onQuote={onQuote} />}
    </ReplyActions>}
  </div>
}

function CodeBlock({ children, streaming }: { children: React.ReactNode; streaming: boolean }) {
  const [status, setStatus] = useState("")
  return <div className="max-w-full overflow-hidden">
    <pre className="overflow-x-auto">{children}</pre>
    {!streaming && <div data-quote-exclude="" className="select-none"><Button type="button" variant="ghost" size="sm" onClick={async event => {
      const text = event.currentTarget.parentElement?.previousElementSibling?.textContent
      if (text === undefined || text === null) return
      try { await navigator.clipboard.writeText(text); setStatus("Code copied.") }
      catch { setStatus("Copy failed.") }
    }}>Copy code</Button><span className="sr-only" role="status">{status}</span></div>}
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
