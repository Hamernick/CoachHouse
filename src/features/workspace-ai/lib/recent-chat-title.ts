import { readSubmittedFile, splitQuotedPrompt } from "./chat-prompt"
import type { ResearchConversationTurn } from "./research-conversation"

export function recentChatTitle(opening: Pick<ResearchConversationTurn, "savedPlan" | "title" | "prompt">) {
  if (opening.savedPlan) return opening.savedPlan.title
  const title = opening.title?.trim()
  if (title && !/^(answer|clarification|reply|untitled(?: chat)?)$/i.test(title)) return title

  const file = readSubmittedFile(opening.prompt)
  const prompt = file?.message ?? opening.prompt
  const message = (splitQuotedPrompt(prompt)?.message ?? prompt).trim()
  const text = (message || file?.attachedText.name || "").replace(/\s+/g, " ")
  if (!text) return null

  const topic = text.replace(/^(?:(?:can|could|would) you (?:please )?(?:help me )?|please )/i, "").replace(/[?.!]+$/, "").trim() || text
  const label = topic.charAt(0).toLocaleUpperCase() + topic.slice(1)
  const characters = Array.from(label)
  if (characters.length <= 72) return label
  const prefix = characters.slice(0, 71).join("")
  const boundary = prefix.lastIndexOf(" ")
  return (characters[71] !== " " && boundary > 0 ? prefix.slice(0, boundary) : prefix.trimEnd()) + "…"
}
