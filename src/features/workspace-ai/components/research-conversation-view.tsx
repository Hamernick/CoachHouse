"use client"

import { ParticlePlanPreview } from "@/features/workspace-particles/client"
import { chatPlanWidgetClass, chatPlanWidgetStyle } from "./chat-plan-widget"
import { ResearchChatReply } from "./research-chat-response"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import { Button } from "@/components/ui/button"
import { useLayoutEffect, useRef, type ReactNode } from "react"
import { Message, MessageContent } from "@/components/ui/message"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { MessageScrollerProvider, MessageScroller, MessageScrollerViewport, MessageScrollerContent, MessageScrollerItem, MessageScrollerButton } from "@/components/ui/message-scroller"
import type { ResearchConversationTurn } from "../lib/research-conversation"
import type { useResearchConversation } from "./use-research-conversation"

export function ResearchConversationView({ conversation, currentId, currentPrompt, pendingId, pending, panel, turnReview, onOpenPlan, renderReply, renderPrompt, renderActivity }: {
  turnReview?: { id: string; content: ReactNode }
  renderActivity?: (turn: ResearchConversationTurn) => ReactNode
  renderPrompt?: (prompt: string, turn: ResearchConversationTurn) => ReactNode
  renderReply?: (turn: ResearchConversationTurn) => ReactNode
  onOpenPlan?: (id: string) => void
  conversation: ReturnType<typeof useResearchConversation>; currentId?: string; pendingId?: string; currentPrompt: string; pending: boolean; panel: ReactNode
}) {
  const latest = conversation.turns.at(-1)
  const current = currentId ?? (pending ? undefined : latest?.id)
  const reviewedTurnId = turnReview?.id ?? (!renderReply && panel ? current : undefined)
  const viewport = useRef<HTMLDivElement>(null)
  const scrollingHistory = useRef(false)
  const scroll = useRef<{ height: number; top: number; root: string | null } | null>(null)
  const earlier = () => {
    const node = viewport.current
    if (!scrollingHistory.current || !node || node.scrollTop > 48 || !conversation.beforeTurn || conversation.loadingEarlier || conversation.loading) return
    scrollingHistory.current = false
    scroll.current = { height: node.scrollHeight, top: node.scrollTop, root: conversation.rootId }
    void conversation.loadEarlier()
  }
  useLayoutEffect(() => {
    const saved = scroll.current, node = viewport.current
    if (saved && node && !conversation.loadingEarlier) {
      if (saved.root === conversation.rootId) node.scrollTop = saved.top + node.scrollHeight - saved.height
      scroll.current = null
    }
  }, [conversation.turns, conversation.loadingEarlier, conversation.rootId])
  return <MessageScrollerProvider autoScroll>
    <MessageScroller role="region" aria-label="Chat conversation">
      <MessageScrollerViewport ref={viewport} onScroll={earlier} onPointerDown={() => { scrollingHistory.current = true }}
        onWheel={event => { if (event.deltaY < 0) { scrollingHistory.current = true; earlier() } }}
        onKeyDown={event => { if (["Home", "PageUp", "ArrowUp"].includes(event.key)) { scrollingHistory.current = true; earlier() } }}>
        <MessageScrollerContent className="gap-5 p-3" aria-busy={conversation.loadingEarlier}>
        <div role="list" aria-label="Conversation" className="flex flex-col gap-5">
          {conversation.turns.filter(turn => !turn.unavailable).map(turn => <MessageScrollerItem key={turn.id} messageId={turn.id} scrollAnchor role="listitem">
            <div className="flex flex-col gap-3">
                <Message align="end"><MessageContent><Bubble variant="muted"><BubbleContent className="whitespace-pre-wrap">{renderPrompt ? renderPrompt(turn.prompt, turn) : turn.prompt}</BubbleContent></Bubble></MessageContent></Message>
                {!turn.summary && (turn.status === "failed" || turn.status === "canceled") && <p role="status" className="text-sm text-muted-foreground">
                  {turn.status === "canceled" ? "Response stopped. No reply was saved." : "The response failed before a reply was saved."}
                </p>}
                {(renderReply || turn.id !== current) && turn.summary && <Message><MessageContent>{turn.status === "canceled" && <p className="text-xs text-muted-foreground">Stopped · partial reply</p>}{renderActivity?.(turn)}{renderReply ? renderReply(turn) : <ResearchChatReply text={turn.summary} sources={turn.sources} />}</MessageContent></Message>}
                {(turn.savedPlan || (turn.originalPlanItems && (turn.applied || reviewedTurnId !== turn.id))) && <Message><MessageContent className={turn.originalPlanItems ? chatPlanWidgetClass : undefined} style={turn.originalPlanItems ? chatPlanWidgetStyle : undefined}>
                  {turn.originalPlanItems && (turn.applied || reviewedTurnId !== turn.id) && <>
                    {turn.title && <p className="text-sm font-medium">{turn.title}</p>}
                    <ul aria-label="Original plan items" className="space-y-2 text-sm">{turn.originalPlanItems.map(item => <li key={item.key}>
                      <ParticlePlanPreview item={item}>
                        <p className="font-medium">{item.title}</p>
                        <p className="whitespace-pre-wrap break-words">{item.description}</p>
                      </ParticlePlanPreview>
                    </li>)}</ul>
                  </>}
                  {turn.savedPlan && <div className="flex flex-wrap items-center gap-2">
                    <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <CheckIcon aria-hidden className="size-4 shrink-0" />
                      {turn.savedPlan.onCanvas === false ? "Plan saved." : "Plan added to canvas."}
                    </p>
                    {turn.savedPlan.onCanvas !== false && <Button variant="outline" className="h-auto max-w-full justify-start rounded-xl px-3 py-2 text-left font-normal shadow-none"
                      aria-label={`Open ${turn.savedPlan.title} on board`} disabled={!onOpenPlan}
                      onClick={() => onOpenPlan?.(turn.savedPlan!.id)}>
                      <span className="min-w-0 whitespace-normal">Open {turn.savedPlan.title}</span>
                    </Button>}
                  </div>}
                </MessageContent></Message>}
                {turnReview?.id === turn.id && <Message><MessageContent>{turnReview.content}</MessageContent></Message>}
            </div>
          </MessageScrollerItem>)}
        {pending && currentPrompt && (pendingId ? !conversation.turns.some(turn => turn.id === pendingId) : latest?.prompt !== currentPrompt) && <MessageScrollerItem messageId="pending-user" scrollAnchor role="listitem">
          <Message align="end"><MessageContent><Bubble variant="muted"><BubbleContent className="whitespace-pre-wrap">{currentPrompt}</BubbleContent></Bubble></MessageContent></Message>
        </MessageScrollerItem>}
        </div>
        {panel && <MessageScrollerItem messageId={current ? `${current}-response` : "active-response"}><Message><MessageContent>{panel}</MessageContent></Message></MessageScrollerItem>}
      </MessageScrollerContent></MessageScrollerViewport>
      <MessageScrollerButton className="rounded-full shadow-none motion-reduce:transition-none" />
    </MessageScroller>
  </MessageScrollerProvider>
}
