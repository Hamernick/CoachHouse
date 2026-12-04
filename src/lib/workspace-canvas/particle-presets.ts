import type { CanvasParticleKind } from "@/features/workspace-particles"

export const PARTICLE_SIZE_NAMES = [
  "small",
  "medium",
  "large",
  "extra_large",
] as const
export type ParticleSize = (typeof PARTICLE_SIZE_NAMES)[number]
// Apple HIG, Widgets > Specifications. One Apple point is one shared canvas unit.
// Small–Large: 393 × 852 iPhone. Extra Large: 834 × 1194 iPad, Device target.
export const PARTICLE_SIZES = {
  small: { width: 158, height: 158, label: "Small" },
  medium: { width: 338, height: 158, label: "Medium" },
  large: { width: 338, height: 354, label: "Large" },
  extra_large: { width: 628, height: 300, label: "Extra large" },
} as const satisfies Record<ParticleSize, { width: number; height: number; label: string }>

const boardKeys = ["sm", "md", "lg"] as const
export type BoardCanvasSizeKey = (typeof boardKeys)[number]

// These values already exist on shared boards. Translate them at the canvas boundary.
const boardPresets = {
  "organization-overview": { sm: "medium", md: "large", lg: "extra_large" },
  programs: { sm: "medium", md: "large", lg: "extra_large" },
  deck: { sm: "medium", md: "large", lg: "extra_large" },
  "fiscal-sponsorship": { sm: "large", md: "extra_large" },
} as const satisfies Partial<Record<CanvasParticleKind, Partial<Record<BoardCanvasSizeKey, ParticleSize>>>>

const defaultPreset = {
  data_view: "large", form: "large", image: "large", notes: "large", email: "large", document: "large",
  person: "small", "organization-overview": "large", programs: "large", deck: "large",
  "fiscal-sponsorship": "large", "dashboard-team": "medium", "dashboard-objectives": "medium",
  "dashboard-activity": "medium", "dashboard-files": "large",
} as const satisfies Record<CanvasParticleKind, ParticleSize>

export function canvasDefaultPreset<K extends CanvasParticleKind>(kind: K): (typeof defaultPreset)[K] {
  return defaultPreset[kind]
}

export function canvasPresetDimensions(size: ParticleSize) {
  const { width, height } = PARTICLE_SIZES[size]
  return { width, height }
}

function boardPresetMap(kind: string): Partial<Record<BoardCanvasSizeKey, ParticleSize>> | undefined {
  return Object.hasOwn(boardPresets, kind) ? boardPresets[kind as keyof typeof boardPresets] : undefined
}

export function boardCanvasPreset(kind: string, storedSize: BoardCanvasSizeKey): ParticleSize | null {
  const presets = boardPresetMap(kind)
  return presets ? presets[storedSize] ?? defaultPreset[kind as keyof typeof boardPresets] : null
}

export function boardCanvasResizeChoices(kind: string) {
  const presets = boardPresetMap(kind)
  return boardKeys.flatMap(value => {
    const size = presets?.[value]
    return size ? [{ value, ...PARTICLE_SIZES[size] }] : []
  })
}

export const PERSON_CANVAS_PRESETS = ["small", "medium", "large"] as const

export function canvasSupportedPresets(kind: CanvasParticleKind): readonly ParticleSize[] {
  const board = boardPresetMap(kind)
  if (board) return Object.values(board)
  if (kind === "person") return PERSON_CANVAS_PRESETS
  return PARTICLE_SIZE_NAMES
}

export function canvasResizeChoices(kind: CanvasParticleKind) {
  return canvasSupportedPresets(kind).map(value => ({ value, ...PARTICLE_SIZES[value] }))
}
