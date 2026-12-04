import { z } from "zod"

export const managedFundingToolName = "workspace_funding"
export const publicFundingToolName = "search_public_grants"
export const publicFundingToolArgumentsSchema = z.strictObject({})

export const managedFundingToolArgumentsSchema = z.strictObject({
  operation: z.enum(["compare", "pursue", "pass", "add"]),
  activity: z.string().trim().min(1).max(180).nullable(),
  notices: z.array(z.string().trim().min(1).max(200)).max(2),
  refresh: z.boolean(),
}).superRefine((args, context) => {
  if (new Set(args.notices.map(notice => notice.toLowerCase())).size !== args.notices.length
    || (args.operation !== "compare" && (args.notices.length > 1 || args.refresh))) {
    context.addIssue({ code: "custom", path: ["notices"], message: "Provide distinct notices and at most one notice for a decision or addition without refresh." })
  }
})

export type ManagedFundingToolArguments = z.infer<typeof managedFundingToolArgumentsSchema> | { operation: "search_public" }
