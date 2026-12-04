import { graphKindSizeSupport } from "./particle-size"
import type { FormDefinition } from "@/features/organization-forms"
import type { Particle, ParticleType } from "../types"
import type { CanvasParticleKind } from "./canvas-particle-kinds"
import { createParticle } from "./particle-registry"
import { particleSchema } from "./particle-schema"

export type PresetFields = {
  when: string
  body: string
  lines: string
  minutes: string
  total: string
  people: string
  currency: string
  options: string
  hex: string
  expression: string
  location: string
  guests: string
}
export type PresetField = {
  key: keyof PresetFields
  label: string
  input?: "datetime-local" | "number" | "textarea" | "text"
}
export type ParticlePreset = {
  id: string
  label: string
  hint: string
  type: ParticleType
  fields: readonly PresetField[]
}
type RegisteredParticlePreset = ParticlePreset & { kind: CanvasParticleKind }

export const PARTICLE_PRESETS: readonly RegisteredParticlePreset[] = [
  { id: "data_view", kind: "data_view", label: "Table", hint: "Save a source-backed table view", type: "activity", fields: [] },
  { id: "form", kind: "form", label: "Form", hint: "Build a private form draft", type: "activity", fields: [] },
  {
    id: "notes", kind: "notes",
    label: "Notes",
    hint: "Capture notes saved in Documents",
    type: "activity",
    fields: [{ key: "body", label: "Notes", input: "textarea" }],
  },
  {
    id: "image", kind: "image",
    label: "Image",
    hint: "Drop a photo or picture into an empty image card",
    type: "activity",
    fields: [],
  },
]
export const TOOLS_PARTICLE_PRESETS = PARTICLE_PRESETS

export const DEFAULT_PRESET_FIELDS: PresetFields = {
  when: "",
  body: "",
  lines: "",
  minutes: "25",
  total: "0",
  people: "2",
  currency: "USD",
  options: "Yes\nNot yet",
  hex: "#34a853",
  expression: "",
  location: "",
  guests: "",
}
export function particlePresetQuery(text: string): string | null {
  const value = text.trimStart()
  if (!value.startsWith("/")) return null
  const query = value.slice(1).trim()
  return /^(commands|particles)$/i.test(query) ? "" : query
}
export function filterParticlePresets(query: string, catalog: readonly ParticlePreset[] = PARTICLE_PRESETS) {
  const search = query.trim().toLowerCase()
  return catalog.filter((item) =>
    `${item.id} ${item.label} ${item.hint} ${item.type} ${item.id === "activity" ? "activities resources" : ""}`
      .toLowerCase()
      .includes(search)
  )
}
export function buildParticlePreset(
  preset: ParticlePreset,
  input: {
    id: string
    workspaceId: string
    now: string
    title: string
    description: string
    fields: PresetFields
    form?: FormDefinition
  }
): Particle {
  const registered = PARTICLE_PRESETS.find(item => item.id === preset.id && item.type === preset.type)
  if (!registered) {
    throw new Error("This particle preset is unavailable.")
  }
  const base = {
    ...createParticle(preset.type, input),
    title: input.title.trim(),
    description: input.description,
  }
  if (base.type === "activity") base.size = graphKindSizeSupport(registered.kind).defaultSize
  if (preset.id === "data_view" && base.type === "activity")
    return particleSchema.parse({ ...base, data: { ...base.data, widget: { kind: "data_view", viewId: base.id } } })
  if (preset.id === "form" && base.type === "activity")
    return particleSchema.parse({ ...base, data: { ...base.data, widget: { kind: "form", definition: input.form ?? { questions: [] } } } })
  if (preset.id === "image" && base.type === "activity")
    return particleSchema.parse({
      ...base,
      data: { ...base.data, widget: { kind: "image_placeholder" } },
    })
  if (preset.id === "notes" && base.type === "activity")
    return particleSchema.parse({
      ...base,
      data: {
        ...base.data,
        widget: {
          kind: "notes",
          source: { kind: "workspace", content: input.fields.body },
        },
      },
    })
  return particleSchema.parse(base)
}
