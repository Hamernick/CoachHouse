import type { AgentSessionTurnOutputTextDeltaEvent, AgentSessionTurnOutputTextDoneEvent } from "openai/resources/beta/agents/agents"

type Output = AgentSessionTurnOutputTextDeltaEvent | AgentSessionTurnOutputTextDoneEvent

/** A done event contains its complete content part, including any missed deltas. */
export class ManagedOutputText {
  private readonly parts = new Map<string, { text: string; done: boolean; output: number; content: number; itemId?: string }>()
  private readonly messages = new Map<string, boolean>()
  private readonly received = new Set<string>()
  constructor(private readonly prefix: string, private readonly limit: number) {}
  observeMessage(itemId: string, asAnswer: boolean) {
    // An explicit non-answer phase never becomes an answer merely because a
    // later partial update omitted its phase.
    this.messages.set(itemId, asAnswer && this.messages.get(itemId) !== false)
    if (!asAnswer) {
      for (const [key, part] of this.parts) if (part.itemId === itemId) this.parts.delete(key)
    }
  }
  value(live = false) {
    const sorted = Array.from(this.parts.values()).sort((a,b) => a.output - b.output || a.content - b.content)
    let text = this.prefix
    for (const part of sorted) {
      // A resumed stream can receive a keyed delta before its message metadata.
      // Wait until its phase is known; legacy unphased output settles at terminal.
      if (live && part.itemId && !this.messages.has(part.itemId)) break
      text += part.text
    }
    return text
  }
  get text() { return this.value() }
  accept(event: Output) {
    if (this.messages.get(event.item_id) === false || this.received.has(event.event_id)) return true
    if (this.received.size > this.limit * 2) return false
    this.received.add(event.event_id)
    const key = JSON.stringify([event.output_index, event.item_id, event.content_index])
    const previous = this.parts.get(key)
    const isDone = event.type === "agent.session.turn.output_text.done"
    if (previous?.done) return true
    const fragment = isDone ? event.text : event.delta
    if (typeof fragment !== "string") return false
    const text = isDone ? fragment : (previous?.text ?? "") + fragment
    if (this.text.length - (previous?.text.length ?? 0) + text.length > this.limit) return false
    this.parts.set(key, { text, done: isDone, output: event.output_index ?? 0, content: event.content_index ?? 0, itemId: event.item_id })
    return true
  }
}

// The negotiated message branch has two known keys. Reordered or unfamiliar
// valid envelopes still render through final schema validation.
const messageStart = /^\s*\{\s*"result"\s*:\s*\{\s*"kind"\s*:\s*"message"\s*,\s*"text"\s*:\s*"/
const plainStart = (text: string) => text.trimStart().length > 0 && !/^[{\[`<]/.test(text.trimStart())

export function managedProsePrefix(text: string, structured: boolean): string {
  if (!structured) return plainStart(text) ? text : ""
  const match = messageStart.exec(text)
  if (!match) return ""
  const raw = text.slice(match[0].length)
  // Consume only complete JSON string tokens. Keep unfinished escapes, quotes,
  // nested output and a split surrogate pair off the wire.
  const tokens = /^(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*/.exec(raw)![0]
  const tail = raw.slice(tokens.length)
  if (tail.startsWith('"') && !/^"\s*(?:\}\s*(?:\}\s*)?)?$/.test(tail)) return ""
  if (tail && !tail.startsWith('"') && !/^\\(?:u[0-9a-fA-F]{0,3})?$/.test(tail)) return ""
  const decoded = (JSON.parse('"' + tokens + '"') as string).trim().replace(/[\ud800-\udbff]$/, "")
  return decoded.length <= 1300 && plainStart(decoded) ? decoded : ""
}

export function hasAttachedText(prompt: string) {
  if (!prompt.trimStart().startsWith("{")) return false
  try {
    const value: unknown = JSON.parse(prompt)
    return typeof value === "object" && value !== null && "attachedText" in value
  } catch { return false }
}

/** Only provider-designated summaries can enter this path. */
export function conciseManagedSummary(text: string): string | null {
  const value = text.replace(/\s+/g, " ").trim()
  if (!value || value.length > 220 || /[{}<>`\u0000-\u001f]/.test(value)) return null
  return value
}
