import type { Node } from "@xyflow/react"
import {
  canvasParticleBodiesForKind,
  documentParticleKind,
  graphParticleKind,
  isCanvasParticleKind,
  type Particle,
  type ParticleBody,
} from "@/features/workspace-particles"

export type { CanvasParticleKind, ParticleBody } from "@/features/workspace-particles"
export { documentParticleKind }
export const CANVAS_PARTICLE_TYPE = "particle"

const sourceKinds = {
  "workspace-particle": (node) => {
    const particle = node.data.particle as Particle | undefined
    return particle?.data && graphParticleKind(particle)
  },
  workspace: (node) => node.data.cardId,
  workspaceDashboard: (node) => node.id,
  dashboardDocument: (node) => {
    const item = node.data.item as Parameters<typeof documentParticleKind>[0] | undefined
    return item && documentParticleKind(item)
  },
  "workspace-person": () => "person",
} satisfies Record<ParticleBody, (node: Node) => unknown>

function isParticleBody(type: unknown): type is ParticleBody {
  return typeof type === "string" && Object.hasOwn(sourceKinds, type)
}

export function particleBodyOf(node: Pick<Node, "type" | "data"> | undefined) {
  if (node?.type !== CANVAS_PARTICLE_TYPE) return node?.type
  const body = node.data.particleBody
  return isParticleBody(body) ? body : undefined
}

const projected = new WeakMap<Node, Node>()

// Ignore unregistered inputs at the rendering boundary. Their backing records
// remain untouched and registered items on the same board continue to render.
export function projectCanvasParticle(node: Node): Node | null {
  const existing = projected.get(node)
  if (existing) return existing
  const body = particleBodyOf(node)
  if (!isParticleBody(body)) return null

  const particleKind = sourceKinds[body](node)
  if (!isCanvasParticleKind(particleKind) || !canvasParticleBodiesForKind(particleKind).includes(body)) return null

  const placement = {
    ...node,
    type: CANVAS_PARTICLE_TYPE,
    data: { ...node.data, particleBody: body, particleKind },
    domAttributes: { ...node.domAttributes, "data-particle-kind": particleKind, "data-particle-body": body },
  }
  projected.set(node, placement)
  projected.set(placement, placement)
  return placement
}
