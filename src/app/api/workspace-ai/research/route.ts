import { addChatFundingOpportunityToWork } from "@/features/workspace-finance/server"
import { writeWorkspaceParticleBatch } from "@/app/(dashboard)/my-organization/_lib/workspace-particle-write"
import { handleWorkspaceResearch } from "@/features/workspace-ai/server"
export const runtime = "nodejs"
export const maxDuration = 120
export function POST(request: Request) {
  return handleWorkspaceResearch(request, input => addChatFundingOpportunityToWork(input, writeWorkspaceParticleBatch))
}
