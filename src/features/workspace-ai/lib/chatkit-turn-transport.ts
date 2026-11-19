// Native Stop aborts the open fetch and ends the ChatKit response. A completed
// body and a failed network read can also end the response. Track them separately.
export type ChatKitTurnTransport = { interrupted: boolean; ended: boolean }

export function observeChatKitStream(response: Response, signal: AbortSignal, turn: ChatKitTurnTransport) {
  if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
    turn.ended = true
    return response
  }
  const reader = response.body.getReader()
  const abort = () => { if (!turn.ended) turn.interrupted = true }
  signal.addEventListener("abort", abort, { once: true })
  if (signal.aborted) abort()
  function end() {
    turn.ended = true
    signal.removeEventListener("abort", abort)
  }
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const part = await reader.read()
        if (part.done) { end(); controller.close() }
        else controller.enqueue(part.value)
      } catch (error) {
        end()
        controller.error(error)
      }
    },
    cancel(reason) { end(); return reader.cancel(reason) },
  })
  return new Response(stream, { headers: response.headers, status: response.status, statusText: response.statusText })
}
