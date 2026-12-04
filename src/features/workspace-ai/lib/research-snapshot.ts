import { isResearchReply, validateResearchResponse } from "./research-response"
import { z } from "zod"
import { researchHistorySchema, researchReadResultSchema, researchFormResultSchema, managedQuestionProjectionSchema } from "../research-types"
import { formSourceReferenceSchema, formSourceRevisionSchema } from "@/features/organization-forms"
import { researchProcessingSchema } from "./research-processing"

/** Same saved run state machine, with a source receipt instead of an objective.
 * Preview or attempted draft state is never proof of a canonical form write. */
export const researchFormSnapshotSchema = z.strictObject({
  version: z.literal(2), id: z.uuid(), status: researchHistorySchema.element.shape.status,
  credits: z.number().nonnegative().nullable(), processing: researchProcessingSchema.optional(),
  result: researchFormResultSchema.nullable(),
  appliedSource: z.strictObject({ source: formSourceReferenceSchema, sourceRevision: formSourceRevisionSchema }).optional(),
  resultRevision: z.literal(1).nullable(), applicability: z.enum(["unavailable", "review_required", "already_applied", "read_only"]),
}).superRefine((snapshot, context) => {
  const applied = Boolean(snapshot.appliedSource), result = snapshot.result
  if ((snapshot.status === "succeeded" ? Boolean(result) === applied : Boolean(result) || applied) ||
      (result && result.runId !== snapshot.id) || snapshot.resultRevision !== (snapshot.status === "succeeded" ? 1 : null) ||
      snapshot.applicability !== (applied ? "already_applied" : result ? result.responseKind === "proposal" ? "review_required" : "read_only" : "unavailable"))
    context.addIssue({ code: "custom", message: "Inconsistent saved form research state" })
})

// Only a validated, durable success can expose a proposal. Progress and terminal
// failure are never substitutes for a saved result or an application receipt.
export const researchSnapshotSchema = z.strictObject({
  version: z.literal(1),
  id: z.uuid(),
  status: researchHistorySchema.element.shape.status,
  credits: z.number().nonnegative().nullable(),
  processing: researchProcessingSchema.optional(),
  result: researchReadResultSchema.nullable(),
  appliedObjectiveId: z.uuid().optional(),
  // Durable waiting state is never a completed reply or an application receipt.
  pendingQuestion: managedQuestionProjectionSchema.optional(),
  // A run has one immutable saved result. Preview revision zero is never durable;
  // edits belong to a separate draft/proposal, not a new generation revision.
  resultRevision: z.literal(1).nullable(),
  applicability: z.enum(["unavailable", "review_required", "already_applied", "read_only"]),
}).superRefine((snapshot, context) => {
  if (snapshot.result) {
    try { validateResearchResponse(snapshot.result) } catch { context.addIssue({ code: "custom", message: "Invalid response disposition." }) }
  }
  const receipt = snapshot.appliedObjectiveId !== undefined
  if (snapshot.pendingQuestion && (!["running", "reconciling", "failed", "canceled"].includes(snapshot.status) || snapshot.result || receipt))
    context.addIssue({ code: "custom", message: "Waiting questions cannot replace a saved result." })
  const result = snapshot.result !== null
  if (snapshot.status === "succeeded" ? result === receipt : result || receipt)
    context.addIssue({ code: "custom", message: "Inconsistent saved research state." })
  if (snapshot.result && snapshot.result.runId !== snapshot.id)
    context.addIssue({ code: "custom", message: "Research result identity changed." })
  if (snapshot.resultRevision !== (snapshot.status === "succeeded" ? 1 : null) ||
    snapshot.applicability !== (receipt ? "already_applied" : result ? isResearchReply(snapshot.result) ? "read_only" : "review_required" : "unavailable"))
    context.addIssue({ code: "custom", message: "Inconsistent research revision or applicability." })
})
