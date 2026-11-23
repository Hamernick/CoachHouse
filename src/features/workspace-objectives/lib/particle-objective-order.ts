import type { Particle, ParticleOperation } from "@/features/workspace-particles/client"

type Objective = Extract<Particle, { type: "objective" }>
type Activity = Extract<Particle, { type: "activity" }>
type OpportunityWidget = Extract<Activity["data"]["widget"], { kind: "opportunity" }>
type WorkOpportunity = Activity & {
  data: Activity["data"] & { widget: OpportunityWidget & { work: NonNullable<OpportunityWidget["work"]> } }
}

export function isWorkItem(particle: Particle): particle is Objective | WorkOpportunity {
  if (particle.type === "objective") return true
  return particle.type === "activity" && !particle.canvasHidden && particle.data.widget?.kind === "opportunity" && Boolean(particle.data.widget.work)
}

function savedOrder(particle: Objective | WorkOpportunity) {
  return particle.type === "objective" ? particle.data.listOrder : particle.data.widget.work.listOrder
}

export function orderedObjectives(particles: readonly Particle[]): Objective[] {
  return particles.filter((particle): particle is Objective => particle.type === "objective")
    .sort((a, b) => (a.data.listOrder ?? Infinity) - (b.data.listOrder ?? Infinity))
}

export function orderedWorkItems(particles: readonly Particle[]) {
  return particles.filter(isWorkItem).sort((a, b) => (savedOrder(a) ?? Infinity) - (savedOrder(b) ?? Infinity))
}

function reorder(ordered: (Objective | WorkOpportunity)[], id: string, targetId: string): ParticleOperation[] {
  const from = ordered.findIndex(item => item.id === id)
  const to = ordered.findIndex(item => item.id === targetId)
  if (from < 0 || to < 0 || from === to) return []
  const [moved] = ordered.splice(from, 1)
  ordered.splice(to, 0, moved)
  return ordered.flatMap((particle, listOrder) => savedOrder(particle) === listOrder ? [] : [{
    kind: "put_particle" as const,
    particle: particle.type === "objective" ? { ...particle, data: { ...particle.data, listOrder } }
      : { ...particle, data: { ...particle.data, widget: { ...particle.data.widget, work: { listOrder } } } },
    expectedRevision: particle.revision,
  }])
}

export function reorderObjectiveOperations(particles: readonly Particle[], id: string, targetId: string) {
  return reorder(orderedObjectives(particles), id, targetId)
}

export function reorderWorkOperations(particles: readonly Particle[], id: string, targetId: string) {
  return reorder(orderedWorkItems(particles), id, targetId)
}
