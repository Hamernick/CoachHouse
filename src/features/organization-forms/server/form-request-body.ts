import "server-only"
import { FormIntakeError } from "./intake-error"

export async function readFormRequestBody(request: Request, limit = 262144): Promise<unknown> {
  if (Number(request.headers.get("content-length")) > limit) throw new FormIntakeError(413, "Answers are too large.")
  const reader = request.body?.getReader()
  if (!reader) throw new FormIntakeError(400, "Enter your answers.")
  const chunks: Uint8Array[] = []; let size = 0
  let expired = false
  const timer = setTimeout(() => { expired = true; void reader.cancel() }, 10_000)
  let complete = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) { complete = true; break }
      size += value.byteLength
      if (size > limit) { await reader.cancel(); throw new FormIntakeError(413, "Answers are too large.") }
      chunks.push(value)
    }
    if (expired) throw new FormIntakeError(408, "Request timed out. Your answers were not submitted.")
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown
  } catch (error) {
    if (error instanceof FormIntakeError) throw error
    throw new FormIntakeError(400, "Invalid form request.")
  } finally { clearTimeout(timer); if (!complete) await reader.cancel().catch(() => {}); reader.releaseLock() }
}
