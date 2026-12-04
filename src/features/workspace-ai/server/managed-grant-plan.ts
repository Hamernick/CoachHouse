import "server-only"
import { z } from "zod"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import {
  grantPlanBindingSchema,
  grantPlanPlaceholder,
  grantCanvasPlanPlaceholder,
  grantWidgetPlaceholder,
  grantEmailPlaceholder,
  grantPlanningDocument,
  type GrantPlanBinding,
} from "@/lib/workspace/managed-grant-plan"
import {
  publicGrantsEvidenceSchema,
  publicGrantDeadline,
  officialGrantUrl,
} from "@/lib/workspace/managed-public-grants"
import { parseManagedWidget, type ManagedWidget } from "../lib/managed-widget"
import { fundraisingEmail } from "./managed-grant-email"
import { managedDocumentDraftSchema } from "../lib/managed-document-draft"
import type { ResearchResult } from "../research-types"
import { ResearchRecoveryError } from "./research-recovery"

type Scope = {
  user: { id: string }
  target: { organizationId: string }
  canvasId: string | null
}
const receipt = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("absent"), runId: z.uuid() }),
  z.strictObject({
    state: z.literal("ready"),
    runId: z.uuid(),
    binding: grantPlanBindingSchema,
    documentKind: z.literal("fundraising_email").optional(),
    evidence: publicGrantsEvidenceSchema,
  }),
])
async function read(context: Scope, id: string, action: "prepare" | "read") {
  const { data, error } = await createSupabaseAdminClient({
    actorId: context.user.id,
    requestTimeoutMs: 10000,
  }).rpc("manage_workspace_ai_grant_plan", {
    p_action: action,
    p_id: id,
    p_org_id: context.target.organizationId,
    p_actor_id: context.user.id,
    p_payload: { canvasId: context.canvasId },
  })
  const result = receipt.safeParse(data)
  if (error?.code === "40001" || error?.code === "42501")
    throw new ResearchRecoveryError("sources_changed")
  if (error || !result.success || result.data.runId !== id)
    throw new ResearchRecoveryError("verification_unavailable")
  return result.data
}
export async function prepareManagedGrantPlan(
  context: Scope,
  parentRunId: string
) {
  const current = await read(context, parentRunId, "prepare")
  if (current.state !== "ready")
    throw new ResearchRecoveryError("sources_changed")
  const binding = current.binding
  return {
    binding,
    verify: async () => {
      const latest = await read(context, parentRunId, "prepare")
      if (
        latest.state !== "ready" ||
        latest.binding.sourceRunId !== binding.sourceRunId ||
        latest.binding.digest !== binding.digest
      )
        throw new ResearchRecoveryError("sources_changed")
    },
  }
}
export type PreparedManagedGrantPlan = {
  binding: GrantPlanBinding
  verify: () => Promise<void>
}
export async function withManagedGrantPlan(
  context: Scope,
  id: string,
  result: ResearchResult
): Promise<ResearchResult> {
  if (
    (result.summary !== grantPlanPlaceholder &&
      result.summary !== grantCanvasPlanPlaceholder &&
      result.summary !== grantWidgetPlaceholder &&
      result.summary !== grantEmailPlaceholder) ||
    result.responseKind !== "answer"
  )
    return result
  if (
    result.runId !== id ||
    result.target.organizationId !== context.target.organizationId
  )
    throw new ResearchRecoveryError("scope_mismatch")
  const current = await currentGrantSources(context, id)
  if (!current) return result
  const { evidence, sources } = current
  if (result.summary === grantEmailPlaceholder) {
    if (current.documentKind !== "fundraising_email")
      throw new ResearchRecoveryError("invalid_result")
    return {
      ...result,
      summary: JSON.stringify(fundraisingEmail(evidence)),
      sources,
    }
  }
  if (result.summary === grantWidgetPlaceholder) {
    const widget: ManagedWidget = {
      type: "Card",
      children: [
        { type: "Title", value: "Grants.gov notices" },
        {
          type: "Caption",
          value: `Checked ${evidence.observedAt.slice(0, 10)}`,
        },
        ...evidence.notices.map((notice) => ({
          type: "Col" as const,
          children: [
            {
              type: "Text" as const,
              value:
                notice.title
                  .replace(/[\u0000-\u001f\u007f]+/g, " ")
                  .trim()
                  .slice(0, 120) || `Notice ${notice.externalId}`,
            },
            {
              type: "Badge" as const,
              label: notice.status === "posted" ? "Posted" : "Forecasted",
            },
            {
              type: "Caption" as const,
              value: publicGrantDeadline(notice),
            },
          ],
        })),
      ],
    }
    const summary = JSON.stringify(widget)
    if (!parseManagedWidget(summary) || summary.length > 1500)
      throw new ResearchRecoveryError("invalid_result")
    return { ...result, summary, sources }
  }
  if (result.summary === grantCanvasPlanPlaceholder) {
    const items: ResearchResult["items"] = []
    for (const [index, notice] of evidence.notices.entries()) {
      const prefix = `notice-${index + 1}`
      const label = notice.title.replace(/\s+/g, " ").trim().slice(0, 150)
      const evidenceIds = [sources[index].id]
      const add = (
        suffix: string,
        title: string,
        description: string,
        dependsOn: string[]
      ) =>
        items.push({
          key: `${prefix}-${suffix}`,
          kind: "note",
          title,
          description,
          dependsOn,
          evidenceIds,
          referenceId: null,
        })
      const deadline = publicGrantDeadline(notice)
      add(
        "screen",
        `Review eligibility for ${label}`,
        `Grants.gov status: ${notice.status}. ${deadline} Assign a lead to confirm applicant eligibility, eligible expenses, and matching requirements in the official notice. Record the decision and reasons.`,
        []
      )
      if (notice.status === "forecasted") {
        add(
          "monitor",
          `Monitor the forecast for ${label}`,
          "Assign someone to check for the posted notice, confirm the final deadline and application package, and revisit the eligibility decision before preparing a submission.",
          [`${prefix}-screen`]
        )
      } else {
        add(
          "prepare",
          `Prepare the application for ${label}`,
          "After a decision to pursue, assign narrative, budget, and attachments to named owners. Check the package against the official notice before review.",
          [`${prefix}-screen`]
        )
        add(
          "submit",
          `Review and submit ${label}`,
          `${deadline} Have an independent reviewer verify the package and the exact submission time in the notice. Assign the authorized submitter and retain the submission receipt.`,
          [`${prefix}-prepare`]
        )
      }
    }
    return {
      ...result,
      responseKind: "proposal",
      title: "Grant pursuit plan",
      summary: `Evaluate and pursue the selected Grants.gov opportunities using the notices checked ${evidence.observedAt.slice(0, 10)}. Review each step before adding the plan.`,
      sources,
      items,
    }
  }
  return {
    ...result,
    summary: JSON.stringify(
      managedDocumentDraftSchema.parse(grantPlanningDocument(evidence))
    ),
    sources,
  }
}

async function currentGrantSources(context: Scope, id: string) {
  const current = await read(context, id, "read")
  if (current.state === "absent") return null
  const evidence = current.evidence
  const sources = evidence.notices.map((notice) => ({
    kind: "web" as const,
    id: `web:grants-gov:${notice.externalId}`,
    title: notice.title.slice(0, 240),
    href: officialGrantUrl(notice.externalId),
    revision: notice.sourceRevision,
    checkedAt: evidence.observedAt,
  }))
  return {
    binding: current.binding,
    evidence,
    sources,
    documentKind: current.documentKind,
  }
}

/** Rebuild a grant document from its currently authorized evidence for explicit Save. */
export async function currentPublicGrantDocument(context: Scope, id: string) {
  const current = await currentGrantSources(context, id)
  if (!current) return null
  if (current.documentKind === "fundraising_email") {
    const email = fundraisingEmail(current.evidence)
    const draft = managedDocumentDraftSchema.parse({
      kind: "document_draft",
      title: email.subject,
      body: email.body,
    })
    return {
      binding: current.binding,
      draft,
      summary: JSON.stringify(email),
      documentKind: current.documentKind,
      sources: current.sources,
    }
  }
  const draft = managedDocumentDraftSchema.parse(
    grantPlanningDocument(current.evidence)
  )
  return {
    binding: current.binding,
    draft,
    summary: JSON.stringify(draft),
    documentKind: "grant_plan" as const,
    sources: current.sources,
  }
}
