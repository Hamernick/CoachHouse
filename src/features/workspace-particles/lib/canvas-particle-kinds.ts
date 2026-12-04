import type { Particle, ParticleType } from "../types"

type Widget = NonNullable<Extract<Particle, { type: "activity" }>["data"]["widget"]>
type ComponentKind = Extract<Widget, { kind: "canvas_component" }>["component"]
type GraphKind = ParticleType | Exclude<Widget["kind"], "image_placeholder" | "canvas_component"> | ComponentKind | "person" | "email"
const graph = ["workspace-particle"] as const
const board = ["workspace"] as const
const dashboard = ["workspaceDashboard"] as const
const graphAndFiles = ["workspace-particle", "dashboardDocument"] as const

// Source bodies select the existing editor and persistence owner for a placement.
// The public kind identifies its content independently of how it reached the canvas.
const sourcesByKind = {
  data_view: graph,
  form: graph,
  image: graph,
  notes: graphAndFiles,
  document: graphAndFiles,
  email: graphAndFiles,
  person: ["workspace-particle", "workspace-person"],
  "organization-overview": board,
  programs: board,
  deck: board,
  "fiscal-sponsorship": board,
  "dashboard-team": dashboard,
  "dashboard-objectives": dashboard,
  "dashboard-activity": dashboard,
  "dashboard-files": dashboard,
} as const

export type CanvasParticleKind = keyof typeof sourcesByKind
/** Standalone chat Particles must also support persistent board placement. */
export type GraphCanvasParticleKind = {
  [K in CanvasParticleKind]: "workspace-particle" extends (typeof sourcesByKind)[K][number] ? K : never
}[CanvasParticleKind]

export type ParticleBody = (typeof sourcesByKind)[CanvasParticleKind][number]
export const CANVAS_PARTICLE_KINDS: readonly CanvasParticleKind[] =
  Object.freeze(Object.keys(sourcesByKind) as CanvasParticleKind[])

export function isCanvasParticleKind(value: unknown): value is CanvasParticleKind {
  return typeof value === "string" && Object.hasOwn(sourcesByKind, value)
}

export function canvasParticleBodiesForKind(kind: CanvasParticleKind): readonly ParticleBody[] {
  return sourcesByKind[kind]
}

export function graphParticleKind(particle: Particle): GraphKind {
  if (particle.type === "people" && particle.data.presentation === "person") return "person"
  if (particle.type !== "activity") return particle.type
  const widget = particle.data.widget
  if (!widget) return particle.data.template === "event" ? "event" : "activity"
  if (widget.kind === "canvas_component") return widget.component
  if (widget.kind === "image_placeholder") return "image"
  if (widget.kind === "document") {
    if (widget.particleKind === "email" && widget.source?.kind === "roadmap") return "email"
    if (widget.format === "image") return "image"
    if (widget.source?.kind === "workspace_note" || widget.source?.kind === "module_note") return "notes"
  }
  return widget.kind
}

export function documentParticleKind(item: {
  fileType?: string
  note?: unknown
  row?: { source: string; section?: { particleKind?: string; driveSource?: unknown } }
}) {
  if (item.fileType === "image") return "image"
  if (item.row?.source === "roadmap" && item.row.section?.particleKind === "email" && !item.row.section.driveSource) return "email"
  return item.note ? "notes" : "document"
}

export function isCanvasGraphParticle(particle: Particle) {
  const kind = graphParticleKind(particle)
  return isCanvasParticleKind(kind) && canvasParticleBodiesForKind(kind).includes("workspace-particle")
}
