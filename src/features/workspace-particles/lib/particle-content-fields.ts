import { z } from "zod"
import type { CanvasParticleKind } from "./canvas-particle-kinds"
import { particleSchema } from "./particle-schema"

const imageFields = z.strictObject({ title: particleSchema.options[0].shape.title })

export function particleContentFields(kind: CanvasParticleKind) {
  return kind === "image" ? imageFields : null
}
