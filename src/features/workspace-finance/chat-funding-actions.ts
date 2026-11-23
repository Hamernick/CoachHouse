"use server"

import { loadChatFundingComparison, refreshSavedChatFundingComparison } from "./server/chat-funding-comparison"

export async function readChatFundingComparison(input: unknown) {
  try {
    return await loadChatFundingComparison(input)
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Funding comparison unavailable." }
  }
}

export async function refreshChatFundingComparison(input: unknown) {
  try {
    return await refreshSavedChatFundingComparison(input)
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The official notices could not be refreshed." }
  }
}
