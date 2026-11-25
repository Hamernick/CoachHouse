import { z } from "zod"
import type { ParticleCommit, ParticleResult } from "@/features/workspace-particles"
import { managedBudgetTableSchema } from "./managed-budget-table"
import { researchPlacementSchema } from "./research-placement"

export const managedBudgetTablePlacementInputSchema = z.strictObject({
  organizationId: z.uuid().toLowerCase(),
  canvasId: z.uuid().toLowerCase().nullable(),
  runId: z.uuid().toLowerCase(),
  draft: managedBudgetTableSchema,
  position: researchPlacementSchema,
  positionMode: z.enum(["managed", "manual"]),
  audienceConfirmed: z.literal(true),
})
export type ManagedBudgetTablePlacementInput = z.infer<typeof managedBudgetTablePlacementInputSchema>

export type ManagedBudgetTablePlacementResult =
  | { ok: true; value: ParticleCommit & { particleId: string } }
  | Exclude<ParticleResult<ParticleCommit>, { ok: true }>
