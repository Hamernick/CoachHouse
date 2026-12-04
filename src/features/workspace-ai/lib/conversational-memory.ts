export type MemoryInstruction = { audience: "organization" | "personal"; value: string }

// Parse only the member's own standalone imperative. No model or transcript can
// nominate a memory, choose the shared audience, or manufacture author consent.
export function memoryInstruction(text: string): MemoryInstruction | "invalid" | null {
  const message = text.trim().replace(/^please\s+/i, "")
  const shared = /^(?:remember (?:this )?for (?:my|our|the) (?:organization|organisation|team)|save (?:this )?to (?:our |the )?(?:organization|organisation|shared|team) memory)\s*:\s*/i
  const personal = /^(?:remember (?:this )?(?:for me|in my personal memory)|save (?:this )?to (?:my )?personal memory|remember(?: this)?)\s*:\s*|^remember that\s+/i
  const prefix = message.match(shared) ?? message.match(personal)
  if (!prefix) return /^(?:remember\b|save (?:this )?to .{0,24}\bmemory\b)/i.test(message) ? "invalid" : null
  const value = message.slice(prefix[0].length).trim()
  if (!value || Array.from(value).length > 500) return "invalid"
  return { audience: shared.test(message) ? "organization" : "personal", value }
}
