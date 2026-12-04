"use client"

import { WorkspaceNoteExcerpt } from "@/components/workspace/workspace-note-excerpt"
import { WorkspaceParticleCaption } from "@/components/workspace/workspace-node-frame"
import { ParticleBody, ParticleFrame } from "./particle-frame"
import { ParticleFormHeader } from "./particle-form-header"
import { ParticleFormPreview } from "./particle-form-preview"
import { BudgetSheet } from "@/features/workspace-data-views/client"
import type { ReactNode } from "react"
import { planParticleWidth, projectPlanParticle, type PlanParticleItem } from "../lib/plan-particle"
import { planBudgetTotal } from "@/lib/workspace/managed-canvas-plan"

/** Draft content only. Source-backed rows retain their authorized summary. */
export function ParticlePlanPreview({ item, children }: { item: PlanParticleItem; children?: ReactNode }) {
  const preview = projectPlanParticle(item)
  if (!preview) return children
  const { title } = item
  return <div data-chat-plan-particle={preview.kind} className="mx-auto w-full min-w-0" style={{ maxWidth: planParticleWidth(preview.kind) }}>
    <ParticleFrame selected={false} kind={preview.kind} className="bg-muted">
      <ParticleBody>
        {preview.kind === "notes" && <WorkspaceNoteExcerpt content={preview.content} />}
        {preview.kind === "data_view" && <>
          <BudgetSheet title={title} rows={preview.rows} maxRows={preview.rows.length} maxColumns={2} fitContent />
          <p className="border-t border-border px-3 py-2 text-right text-xs font-medium tabular-nums">Total · ${planBudgetTotal(preview.rows)}</p>
        </>}
        {preview.kind === "form" && <>
          <ParticleFormHeader hideTitle count={preview.definition.questions.length} actions={null} />
          <ParticleFormPreview definition={preview.definition} description={preview.description} readOnly />
        </>}
      </ParticleBody>
    </ParticleFrame>
    <WorkspaceParticleCaption title={title} />
  </div>
}
