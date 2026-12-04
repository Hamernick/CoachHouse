import type { FormDefinition } from "@/features/organization-forms"
import type { ResearchResult } from "@/features/workspace-ai/client"
import type { GraphCanvasParticleKind } from "./canvas-particle-kinds"
import { canvasParticleSizePolicy } from "./canvas-particle-size"

type PlanItemKind = ResearchResult["items"][number]["kind"]

/** Translate the saved plan vocabulary once, at the Particle boundary. */
const planKinds = {
  note: "notes",
  data_view: "data_view",
  form: "form",
} as const satisfies Partial<Record<PlanItemKind, GraphCanvasParticleKind>>

export function planItemParticleKind(kind: PlanItemKind) {
  return Object.hasOwn(planKinds, kind) ? planKinds[kind as keyof typeof planKinds] : null
}

export function planParticleWidth(kind: (typeof planKinds)[keyof typeof planKinds]) {
  const sizing = canvasParticleSizePolicy(kind, "workspace-particle")
  return sizing.dimensions[sizing.defaultSize].width
}

const planParticleCollectionWidth = Math.max(...Object.values(planKinds).map(planParticleWidth))

export const planParticleCollectionStyle = { maxWidth: `calc(${planParticleCollectionWidth}px + var(--plan-inset) + var(--plan-inset))` }

export type PlanParticleItem = {
  kind: PlanItemKind
  title: string
  description: string
  questions?: FormDefinition["questions"]
  budgetRows?: NonNullable<ResearchResult["outputBindings"]>[number]["budgetRows"]
}

export function projectPlanParticle(item: PlanParticleItem) {
  const kind = planItemParticleKind(item.kind)
  switch (kind) {
    case "notes": return { kind, content: item.description }
    case "form": return item.questions ? { kind, definition: { questions: item.questions }, description: item.description } : null
    case "data_view": return item.budgetRows ? { kind, rows: item.budgetRows } : null
    case null: return null
  }
}
