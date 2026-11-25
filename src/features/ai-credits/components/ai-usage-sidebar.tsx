"use client"

import { useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useSidebar } from "@/components/ui/sidebar"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useAiUsage } from "./ai-usage-provider"
import { creditSummary } from "../lib/usage-summary"

function UsageRow({ label, value, help }: { label: string; value: ReactNode; help: string }) {
  return <Tooltip delayDuration={200}><TooltipTrigger asChild><div tabIndex={0} className="flex min-h-9 items-center justify-between gap-6 rounded-lg px-2 text-sm outline-none hover:bg-foreground/5 focus-visible:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring">
    <span>{label}</span><span className="shrink-0 tabular-nums">{value}</span>
  </div></TooltipTrigger><TooltipContent side="right" sideOffset={8} showArrow={false} className="max-w-64 rounded-xl border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-none">{help}</TooltipContent></Tooltip>
}

export function AiUsageSidebar() {
  const usage = useAiUsage()
  const { state, isMobile } = useSidebar()
  const [open, setOpen] = useState(false)
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const showTooltip = state === "collapsed" && !isMobile && !open
  const content = useRef<HTMLDivElement>(null)
  if (!usage) return null
  const summary = usage.data ? creditSummary(usage.data.account) : null
  const staging = usage.quote?.billingMode === "staging_allowance" ? usage.quote.stagingAllowance : undefined
  const quote = staging ? usage.quote : usage.quote?.organizationId === usage.data?.organizationId ? usage.quote : null
  const label = staging ? "Staging trial · no member charge" : usage.error ? "Usage unavailable" : summary ? summary.percent === null ? `${summary.available.toLocaleString()} credits available` : `Included · ${summary.percent}% left` : "Loading usage…"
  const amount = staging ? `${staging.remainingSubmissions} of ${staging.maximumSubmissions} trial turns left` : summary && !usage.error
    ? `${summary.available.toLocaleString()} credits left` : label
  return <div data-ai-usage-sidebar>
    <Popover open={open} onOpenChange={next => { setOpen(next); if (next) usage.refresh() }}>
      <Tooltip delayDuration={150} open={showTooltip && tooltipOpen} onOpenChange={next => setTooltipOpen(showTooltip && next)}><TooltipTrigger asChild><PopoverTrigger asChild>
        <Button variant="ghost" aria-label={`AI usage: ${amount}`} className="h-10 w-fit min-w-0 max-w-full justify-start gap-2 rounded-lg has-[>svg]:px-2 group-data-[collapsible=icon]:w-full group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:has-[>svg]:px-0">
          <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true" className="size-7 shrink-0 text-foreground/75">
            <circle cx="14" cy="14" r="11" fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="2" />
            <circle cx="14" cy="14" r="11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={`${(staging ? staging.remainingSubmissions / staging.maximumSubmissions * 100 : summary?.percent ?? (summary?.available ? 100 : 0)) * .69115} 69.115`} transform="rotate(-90 14 14)" />
            <rect x="10.5" y="10.5" width="7" height="7" rx="1.5" fill="currentColor" opacity=".55" transform="rotate(45 14 14)" />
          </svg>
          <span className="truncate text-xs tabular-nums text-muted-foreground group-data-[collapsible=icon]:hidden">{amount}</span>
        </Button>
      </PopoverTrigger></TooltipTrigger>{showTooltip && <TooltipContent side="right" sideOffset={8}>{amount}</TooltipContent>}</Tooltip>
      <PopoverContent ref={content} onOpenAutoFocus={event => { event.preventDefault(); content.current?.focus() }} aria-label="AI usage" side="top" align="start" sideOffset={8} className="w-72 max-w-[calc(100vw-24px)] rounded-2xl p-2 text-left shadow-none">
        <p className="px-2 py-2 text-sm text-muted-foreground">Usage source: {staging ? "Staging trial" : "Workspace credits"}</p>
        <div className="my-1 border-t" />
        {staging ? <>
          <UsageRow label="Turns available at quote" value={`${staging.remainingSubmissions} of ${staging.maximumSubmissions}`} help="The server checks the remaining staging allowance before every submission." />
          <UsageRow label="Expires" value={new Date(staging.expiresAt).toLocaleString()} help="This staging allowance is available until this time." />
          <p className="px-2 py-2 text-sm text-muted-foreground">No member charge.</p>
        </> : summary ? <>
          <UsageRow label="Included credits" value={summary.percent === null ? summary.included.toLocaleString() : `${summary.percent}% left`} help={summary.expires ? `Expires ${new Date(summary.expires).toLocaleString()}` : `${summary.included.toLocaleString()} included credits available.`} />
          <UsageRow label="Credits" value={`${summary.purchased.toLocaleString()} credits`} help="Additional credits can be used when your included allowance runs out." />
          {summary.reserved > 0 && <UsageRow label="Reserved" value={summary.reserved.toLocaleString()} help="Credits reserved for requests that are still running." />}
          {quote && <UsageRow label="This request" value={`Up to ${quote.maximumCredits}`} help={[quote.provider, quote.model].filter(Boolean).join(" · ") || "Maximum credits for the request currently being reviewed."} />}
        </> : <p role="status" className="px-2 py-2 text-sm text-muted-foreground">{usage.error ?? "Loading usage…"}</p>}
        {!staging && usage.error && <Button variant="ghost" size="sm" className="w-full justify-start font-normal" onClick={usage.refresh}>Retry loading usage</Button>}
        <div className="my-1 border-t" />
        <Button variant="ghost" className="h-9 w-full justify-start rounded-lg px-2 font-normal" onClick={() => { setOpen(false); usage.openManage() }}>Manage usage</Button>
      </PopoverContent>
    </Popover>
  </div>
}
