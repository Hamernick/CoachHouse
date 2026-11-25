"use client"

import { useLayoutEffect, type ComponentProps, type ReactNode } from "react"
import { WorkspaceResearch } from "./workspace-research"
import type { ResearchTarget } from "../research-types"

export function WorkspaceChatKitReview({ runId, userId, target, disabled, onProposal, onStatus, onBusy }: {
  runId: string
  userId: string
  target: ResearchTarget
  onProposal?: ComponentProps<typeof WorkspaceResearch>["onProposal"]
  disabled: boolean
  onStatus: (id: string, status: string) => void
  onBusy: (busy: boolean) => void
}) {
  return <WorkspaceResearch backgroundReview restoreRunId={runId} target={target} userId={userId} stale={disabled}
    onProposal={onProposal && (async (result, draft, placement) => {
      const applied = await onProposal(result, draft, placement)
      if (applied) onStatus(runId, "applied")
      return applied
    })} onRunChange={onStatus} onClose={() => {}}>
    {review => <ReviewPanel blocked={Boolean(review.navigationBlocked)} onBusy={onBusy}>{review.panel}</ReviewPanel>}
  </WorkspaceResearch>
}

function ReviewPanel({ blocked, onBusy, children }: { blocked: boolean; onBusy: (busy: boolean) => void; children: ReactNode }) {
  useLayoutEffect(() => {
    onBusy(blocked)
    return () => onBusy(false)
  }, [blocked, onBusy])
  return children && <section aria-label="Planning review" className="max-h-[55%] shrink-0 overflow-y-auto overscroll-contain px-2">
    {children}
  </section>
}
