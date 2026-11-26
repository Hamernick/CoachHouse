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

export async function budgetIdentity(kind: "particle" | "view" | "create" | "place", organizationId: string, runId: string) {
  const bytes = new TextEncoder().encode(JSON.stringify(["chat-budget-table-v1", kind, organizationId.toLowerCase(), runId.toLowerCase()]))
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")
  return [hash.slice(0, 8), hash.slice(8, 12), "8" + hash.slice(13, 16), "a" + hash.slice(17, 20), hash.slice(20, 32)].join("-")
}
