import { z } from "zod"

const submittedFile = z.strictObject({
  message: z.string(), attachedText: z.strictObject({ name: z.string(), content: z.string() }),
})

export function readSubmittedFile(prompt: string) {
  if (prompt.length > 2000 || !prompt.startsWith('{"message":')) return null
  try {
    return submittedFile.safeParse(JSON.parse(prompt)).data ?? null
  } catch {
    return null
  }
}

export function splitQuotedPrompt(prompt: string) {
  const match = /^((?:> [^\n]*\n)+)\n([\s\S]+)$/.exec(prompt)
  return match ? { passage: match[1].trimEnd().replace(/^> /gm, ""), message: match[2] } : null
}
