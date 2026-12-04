// Consume only events produced by the application bridge. Stop and navigation are
// distinct actions. A dropped stream has no authority to settle or cancel a run.
export type ManagedChatDisplayEvent =
  | { kind: "partial"; text: string; proof: string }
  | { kind: "activity"; text: string }
  | { kind: "complete"; text: string }
  | { kind: "question" }
  | { kind: "denied"; reason: string }

export async function readManagedChatStream(response: Response, runId: string, display: (event: ManagedChatDisplayEvent) => void) {
  if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
    throw new Error("The reply was interrupted. Checking for a saved response…")
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = "", terminal = false
  function frame(raw: string) {
    const data = raw.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n")
    if (terminal || !data) return
    if (data === "[DONE]") throw new Error("The reply was interrupted. Checking for a saved response…")
    const event = JSON.parse(data)
    if (event.type === "client_effect" && event.data?.run === runId) {
      if (event.name === "interrupted_reply" && typeof event.data.delta === "string" && typeof event.data.proof === "string")
        display({ kind: "partial", text: event.data.delta, proof: event.data.proof })
      if (event.name === "questionnaire_ready") { terminal = true; display({ kind: "question" }) }
      if (event.name === "admission_denied" && typeof event.data.reason === "string") {
        terminal = true; display({ kind: "denied", reason: event.data.reason })
      }
    } else if (event.type === "progress_update" && typeof event.text === "string") {
      display({ kind: "activity", text: event.text })
    } else if (event.type === "thread.item.done" && event.item?.id === runId + ":assistant") {
      const content = event.item.content
      if (!Array.isArray(content) || !content.every(part => typeof part?.text === "string")) throw new Error("Invalid chat response.")
      terminal = true
      display({ kind: "complete", text: content.map(part => part.text).join("") })
    } else if (event.type === "error" && !terminal) throw new Error("The reply was interrupted. Checking for a saved response…")
  }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      buffer += value ?? ""
      let separator
      while ((separator = /\r?\n\r?\n/.exec(buffer))) {
        frame(buffer.slice(0, separator.index))
        if (terminal) return
        buffer = buffer.slice(separator.index + separator[0].length)
      }
      if (buffer.length > 100_000) throw new Error("Chat event exceeded its limit.")
      if (done) { if (buffer.trim()) frame(buffer); break }
    }
    if (!terminal) throw new Error("The reply was interrupted. Checking for a saved response…")
  } finally {
    // The application receipt ends the turn. A proxy may keep the transport
    // open or delay cancellation after the saved reply has arrived.
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
