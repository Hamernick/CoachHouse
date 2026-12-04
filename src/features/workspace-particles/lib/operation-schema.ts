import { canvasResizeDisplacementSchema } from "@/lib/workspace-canvas/resize-displacement"
import { z } from "zod"
import { dashboardWidgetSizeSchema } from "../dashboard-widgets"
import { particlePlanCommandSchema } from "./particle-plan-command"
import {
  particleConnectionSchema,
  particleIdSchema,
  particlePositionSchema,
  particleRevisionSchema,
  particleSchema,
} from "./particle-schema"

const expected = particleRevisionSchema.nullable()
export const particleOperationSchema = z.discriminatedUnion("kind", [
  particlePlanCommandSchema,
  z.strictObject({
    kind: z.literal("put_particle"),
    particle: particleSchema,
    expectedRevision: expected,
  }),
  z.strictObject({
    kind: z.literal("remove_particle"),
    id: particleIdSchema,
    expectedRevision: particleRevisionSchema,
  }),
  z.strictObject({
    kind: z.literal("put_connection"),
    connection: particleConnectionSchema,
    expectedRevision: expected,
  }),
  z.strictObject({
    kind: z.literal("remove_connection"),
    id: particleIdSchema,
    expectedRevision: particleRevisionSchema,
  }),
  z.strictObject({
    kind: z.literal("move_particles"),
    mode: z.enum(["manual", "managed"]),
    positions: z
      .array(
        z.strictObject({
          id: particleIdSchema,
          expectedRevision: particleRevisionSchema,
          position: particlePositionSchema,
          resizeReturn: canvasResizeDisplacementSchema.optional(),
        })
      )
      .min(1)
      .max(250),
  }),
  z.strictObject({
    kind: z.literal("set_root"),
    expectedId: particleIdSchema.nullable(),
    id: particleIdSchema.nullable(),
  }),
])
const boardPositionSchema = z.strictObject({ x: z.number().finite(), y: z.number().finite() })
export const particleBoardMoveSchema = z.strictObject({
  id: z.string().min(1).max(180),
  groupId: z.string().min(1).max(180).nullable(),
  from: boardPositionSchema,
  to: boardPositionSchema,
  expectedResizeReturn: canvasResizeDisplacementSchema.optional(),
  resizeReturn: canvasResizeDisplacementSchema.optional(),
  widgetSize: z.strictObject({
    from: dashboardWidgetSizeSchema,
    to: dashboardWidgetSizeSchema,
  }).refine(({ from, to }) => from !== to, "Dashboard widget size must change.").optional(),
}).refine(({ from, to, widgetSize }) => from.x !== to.x || from.y !== to.y || widgetSize !== undefined,
  "Board change must move or resize the card.")

export const particleBatchSchema = z.strictObject({
  id: particleIdSchema,
  workspaceId: particleIdSchema,
  baseRevision: particleRevisionSchema,
  requireExactRevision: z.boolean().default(false),
  operations: z.array(particleOperationSchema).max(1000),
  boardMoves: z.array(particleBoardMoveSchema).min(1).max(250)
    .refine(moves => new Set(moves.map(move => move.id)).size === moves.length, "Board moves must use distinct cards.").optional(),
}).superRefine(({ operations, boardMoves, requireExactRevision }, context) => {
  if (!operations.length && !boardMoves?.length)
    context.addIssue({ code: "custom", path: ["operations"], message: "Add at least one workspace operation." })
  if (boardMoves?.length && !requireExactRevision)
    context.addIssue({ code: "custom", path: ["boardMoves"], message: "Board moves require an exact workspace revision." })
})
export async function fingerprintParticleBatch(value: unknown) {
  const encoded = new TextEncoder().encode(JSON.stringify(value))
  if (encoded.byteLength > 512_000)
    throw new Error("Particle operation exceeds the size limit.")
  const digest = await crypto.subtle.digest("SHA-256", encoded)
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("")
}
