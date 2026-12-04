import "server-only"
import { isDeepStrictEqual } from "node:util"
import { z } from "zod"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import type { Json } from "@/lib/supabase"
import { plainTextToNarrativeHtml } from "@/lib/roadmap/organization-narratives"
import { updateRoadmapSection } from "@/lib/roadmap/mutations"
import { currentPublicGrantDocument } from "./managed-grant-plan"
import type { ResearchResult } from "../research-types"

type Scope = {
  organizationId: string
  userId: string
  canvasId: string | null
  runId: string
}
export async function verifiedPublicGrantDocument(
  scope: Scope,
  result: ResearchResult
) {
  if (
    result.runId !== scope.runId ||
    result.target.organizationId !== scope.organizationId ||
    result.responseKind !== "answer" ||
    !result.sources.length ||
    result.sources.some(
      (source) =>
        source.kind !== "web" || !source.id.startsWith("web:grants-gov:")
    )
  )
    return null
  const current = await currentPublicGrantDocument(
    {
      user: { id: scope.userId },
      target: { organizationId: scope.organizationId },
      canvasId: scope.canvasId,
    },
    scope.runId
  )
  if (
    !current ||
    current.summary !== result.summary ||
    !isDeepStrictEqual(current.sources, result.sources)
  )
    return null
  return current
}
type Current = NonNullable<
  Awaited<ReturnType<typeof verifiedPublicGrantDocument>>
>
const receipt = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("absent"), sectionId: z.string() }),
  z.strictObject({
    state: z.literal("saved"),
    sectionId: z.string(),
    updatedAt: z.string(),
  }),
])
export async function publicGrantDocumentReceipt(
  scope: Scope,
  current: Current,
  create?: {
    profile: Record<string, unknown>
    revision: string
    support: boolean
  }
) {
  const id = "chat-document-" + scope.runId
  let section: Json | null = null
  if (create) {
    const compiled = updateRoadmapSection(create.profile, id, {
      ...(current.documentKind === "fundraising_email" ? { particleKind: "email" as const } : {}),
      title: current.draft.title,
      content: plainTextToNarrativeHtml(current.draft.body),
      isPublic: false,
      status: "in_progress",
    })
    const sections = (
      compiled.nextProfile.roadmap as { sections: { id: string }[] }
    ).sections
    const serialized = sections.find((item) => item.id === id)
    if (!serialized) throw Error("Document unavailable")
    section = serialized as Json
  }
  const { data, error } = await createSupabaseAdminClient({
    actorId: scope.userId,
    requestTimeoutMs: 15000,
  }).rpc("manage_saved_public_grant_document", {
    p_action: create ? "create" : "read",
    p_run: scope.runId,
    p_org: scope.organizationId,
    p_actor: scope.userId,
    p_canvas: scope.canvasId,
    p_digest: current.binding.digest,
    p_support: create?.support ?? false,
    p_revision: create?.revision ?? null,
    p_section: section,
  })
  const parsed = receipt.safeParse(data)
  if (error || !parsed.success || parsed.data.sectionId !== id)
    throw Error("Document unavailable")
  return parsed.data
}
