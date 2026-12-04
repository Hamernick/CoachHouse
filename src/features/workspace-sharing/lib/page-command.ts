import { z } from "zod"
import { workspacePageDraftSchema } from "./page-schema"

const publicExpiresAt = z.iso.datetime({ offset: true }).nullable().optional()

const identity = {
  pageId: z.uuid(),
  canvasId: z.uuid().nullable().optional(),
  expectedRevision: z.int().min(0).max(2147483646),
}
export const workspacePageReviewInputSchema = z.strictObject({
  ...identity,
  cardWorkspaceId: z.uuid().optional(),
  publicExpiresAt,
  draft: workspacePageDraftSchema,
})
const request = { ...identity, operationId: z.uuid() }
export const workspacePageCommandSchema = z.discriminatedUnion("intent", [
  z.strictObject({ ...request, intent: z.literal("save_draft"), draft: workspacePageDraftSchema }),
  z.strictObject({ ...request, intent: z.literal("publish"), publicExpiresAt, draft: workspacePageDraftSchema,
    reviewToken: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.strictObject({ ...request, intent: z.literal("share_with_guests"), draft: workspacePageDraftSchema,
    reviewToken: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.strictObject({ ...request, intent: z.literal("make_private"), expectedRevision: z.int().min(1).max(2147483646) }),
])
export type WorkspacePageCommand = z.infer<typeof workspacePageCommandSchema>
export type WorkspacePageReviewInput = z.infer<typeof workspacePageReviewInputSchema>
