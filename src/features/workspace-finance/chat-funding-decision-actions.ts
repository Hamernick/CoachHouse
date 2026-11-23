"use server"

import { decideChatFundingMatch } from "./server/chat-funding-decision"

export async function saveChatFundingDecision(input: unknown) {
  try { return await decideChatFundingMatch(input) }
  catch (error) { return { error: error instanceof Error ? error.message : "The funding decision could not be saved." } }
}
