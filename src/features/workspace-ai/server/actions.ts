"use server"

import { z } from "zod"
import { readAiAccount, readAiRun, cancelAiRun } from "@/features/ai-credits"
import { loadAiDocument, requireAiActor, resolveAiSelectionActor } from "./document-context"
import { assertAiDocumentSources } from "./document-source-access"
import { workspaceAiConfig } from "./config"
import { aiRunProposal } from "../lib"
import type { AiDocumentTarget } from "../types"

export async function quoteWorkspaceAi(target: AiDocumentTarget) {
  const actor = await loadAiDocument(target)
  const config = workspaceAiConfig(actor.organizationId)
  const account = await readAiAccount(actor.organizationId,actor.userId)
  if (!account.enabled) throw new Error("AI assistance is not enabled for this organization.")
  return { maximumCredits: config.maxCredits, tariffVersion: config.tariff.version, account }
}
export async function readWorkspaceAiProposal(id: string,target: AiDocumentTarget) {
  z.uuid().parse(id)
  const actor = await requireAiActor(target)
  const run = await readAiRun(id,actor.organizationId,actor.userId)
  if (!run) throw new Error("This AI request is unavailable.")
  const proposal=aiRunProposal(run)
  if (proposal.target.sectionId !== target.sectionId || proposal.target.userId !== actor.userId ||
    proposal.target.organizationId !== actor.organizationId) throw new Error("This AI request belongs to another document.")
  // Use the stored target, never a client claim that this was selected text.
  await assertAiDocumentSources(id, proposal.target, Boolean(proposal.selection), actor)
  return proposal
}
export async function cancelWorkspaceAi(id: string,target: AiDocumentTarget) {
  z.uuid().parse(id)
  const actor = await requireAiActor(target)
  const run=await readAiRun(id,actor.organizationId,actor.userId)
  if (!run || aiRunProposal(run).target.sectionId !== target.sectionId)
    throw new Error("This AI request belongs to another document.")
  return cancelAiRun(id,actor.organizationId,actor.userId)
}

export async function quoteWorkspaceAiSelection() {
  const actor = await resolveAiSelectionActor()
  const config = workspaceAiConfig(actor.organizationId)
  const account = await readAiAccount(actor.organizationId, actor.userId)
  if (!account.enabled) throw new Error("AI assistance is not enabled for this organization.")
  return { maximumCredits: config.maxCredits, tariffVersion: config.tariff.version, account,
    scope: { userId: actor.userId, organizationId: actor.organizationId } }
}
