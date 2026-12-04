import type { originalChatPlanItems } from "./original-chat-plan-items"
import { z } from "zod"
import { mergeResearchGoogleMailDependencies } from "./research-google-mail-contract"
import { researchTargetSchema, researchDependenciesSchema, type ResearchDependencies, type ResearchResult } from "../research-types"
import type { ConversationMessage } from "./conversation-messages"

export const chatRoleRequired = "Chat requires an owner, admin, or staff role in this organization."

export const researchConversationLinkSchema = z.strictObject({
  id: z.uuid(), parentId: z.uuid().nullable(), turn: z.number().int().min(1).max(2147483647),
  draftRevision: z.number().int().nonnegative(),
})
export type ResearchConversationLink = z.infer<typeof researchConversationLinkSchema>
export const conversationListCursorSchema = z.strictObject({
  pinned: z.boolean(), createdAt: z.iso.datetime({ offset: true }), id: z.uuid(),
})
export type ConversationListCursor = z.infer<typeof conversationListCursorSchema>

export const researchConversationEntrySchema = z.strictObject({
  responseKind: z.enum(["proposal", "answer", "clarify"]).optional(),
  target: researchTargetSchema.optional(),
  id: z.uuid(), rootId: z.uuid(), turn: z.number().int().min(1).max(2147483647),
  customTitle: z.string().nullable().optional(), pinned: z.boolean().optional(), metadataRevision: z.number().int().nonnegative().optional(),
  createdAt: z.string(), status: z.string(), title: z.string().nullable().optional(),
})
export type ResearchConversationEntry = z.infer<typeof researchConversationEntrySchema>
export { recentChatPage } from "./recent-chat-page"

export type ResearchConversationTurn = ResearchConversationEntry & {
  managedChat?: true
  deliveryState?: "unconfirmed" | "recoverable"
  messages?: ConversationMessage[]
  varianceReport?: ResearchResult["varianceReport"]
  sources?: ResearchResult["sources"]
  savedPlan?: {
    id: string; title: string; description: string | null
    onCanvas?: boolean
  }
  originalPlanItems?: ReturnType<typeof originalChatPlanItems>
  prompt: string; summary: string | null; title: string | null; applied: boolean; unavailable: boolean
}

/** Retain every observed field across turns; a newer read never erases a dependency. */
export function mergeConversationDependencies(values: ResearchDependencies[]) {
  const first = values[0]
  if (!first) throw new Error("Conversation dependencies unavailable")
  const googleMail = mergeResearchGoogleMailDependencies(values.map(value => value.googleMail))
  const records = new Map<string, ResearchDependencies["records"][number]>()
  const identities = new Map<string, ResearchDependencies["records"][number]>()
  const views = new Map<string, NonNullable<ResearchDependencies["dataViews"]>[number]>()
  const analyses = new Map<string, NonNullable<ResearchDependencies["tableAnalyses"]>[number]>()
  const contextParticleIds = new Set(values.flatMap(value => value.contextParticleIds ?? []))
  const nativeFileIds = new Set(values.flatMap(value => value.nativeFileIds ?? []))
  const memories = values.flatMap(value => value.personalMemory ? [value.personalMemory] : [])
  if (memories.some(value => value.organizationId !== memories[0].organizationId || value.userId !== memories[0].userId || value.revision !== memories[0].revision))
    throw new Error("Conversation memory changed")
  const sharedMemories = values.flatMap(value => value.organizationMemory ? [value.organizationMemory] : [])
  if (sharedMemories.some(value => value.organizationId !== sharedMemories[0].organizationId || value.actorId !== sharedMemories[0].actorId || value.revision !== sharedMemories[0].revision))
    throw new Error("Conversation organization memory changed")
  for (const value of values) {
    if (value.contextFingerprint !== first.contextFingerprint) throw new Error("Conversation context changed")
    for (const analysis of value.tableAnalyses ?? []) {
      const prior = analyses.get(analysis.request.id)
      // Match the tool's single declaration per source: neither a changed
      // calculation nor an inherited fingerprint may be silently overwritten.
      if (prior && (prior.fingerprint !== analysis.fingerprint || JSON.stringify(prior.request) !== JSON.stringify(analysis.request)))
        throw new Error("Conversation calculation changed")
      analyses.set(analysis.request.id, analysis)
    }
    for (const view of value.dataViews ?? []) {
      if (views.has(view.viewId) && views.get(view.viewId)!.fingerprint !== view.fingerprint) throw new Error("Conversation source changed")
      views.set(view.viewId, view)
    }
    for (const record of value.records) {
      const identity = identities.get(record.id)
      if (identity && (identity.kind !== record.kind || identity.fingerprint !== record.fingerprint)) throw new Error("Conversation source changed")
      identities.set(record.id, record)
      // PDF text fingerprints include the physical window. Keep each observed
      // window for canonical reread instead of comparing unrelated text origins.
      const key = JSON.stringify([record.id, record.pdfStartPage ?? null])
      const prior = records.get(key)
      if (prior?.detailFingerprint && record.detailFingerprint && prior.detailFingerprint !== record.detailFingerprint) throw new Error("Conversation source changed")
      const fields = new Map((prior?.contactFields ?? []).map(field => [field.field, field]))
      for (const field of record.contactFields ?? []) {
        if (fields.has(field.field) && fields.get(field.field)!.fingerprint !== field.fingerprint) throw new Error("Conversation contact changed")
        fields.set(field.field, field)
      }
      records.set(key, { ...prior, ...record, ...(fields.size ? { contactFields: [...fields.values()] } : {}) })
    }
  }
  return researchDependenciesSchema.parse({ ...first, ...(googleMail ? { googleMail } : {}), ...(values.some(value => value.contextParticleIds !== undefined) ? { contextParticleIds: [...contextParticleIds].sort() } : {}), records: [...records.values()], ...(views.size ? { dataViews: [...views.values()] } : {}),
    ...(analyses.size ? { tableAnalyses: [...analyses.values()] } : {}),
    ...(sharedMemories.length ? { organizationMemory: sharedMemories[0] } : {}),
    ...(memories.length ? { personalMemory: memories[0] } : {}),
    ...(nativeFileIds.size ? { nativeFileIds: [...nativeFileIds].sort() } : {}) })
}

export const chatMutationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), rootId: z.uuid(), revision: z.number().int().nonnegative(), title: z.string().trim().min(1).max(120) }),
  z.object({ action: z.literal("pin"), rootId: z.uuid(), revision: z.number().int().nonnegative(), pinned: z.boolean() }),
  z.object({ action: z.literal("delete"), rootId: z.uuid(), revision: z.number().int().nonnegative() }),
])
export type ChatMutation = z.infer<typeof chatMutationSchema>
