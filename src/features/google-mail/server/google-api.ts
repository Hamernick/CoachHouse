import "server-only"
import { GoogleMailError, type MailProviderMessage } from "../types"

const API = "https://gmail.googleapis.com/gmail/v1/users/me/"
const MIME_LIMIT = 8 * 1024 * 1024
const JSON_LIMIT = 12 * 1024 * 1024
const ID = /^[a-zA-Z0-9_-]{1,200}$/
const invalid = () => new GoogleMailError("invalid_request")
const unavailable = () => new GoogleMailError("provider_unavailable", 503)
const unknownSend = () => new GoogleMailError("send_unknown", 409)
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function id(value: unknown): string {
  if (typeof value !== "string" || !ID.test(value)) throw invalid()
  return value
}
function boundedText(value: unknown, max: number): string {
  if (typeof value !== "string" || value.length > max || /[\x00-\x1f\x7f]/.test(value)) throw invalid()
  return value
}
function rawBytes(raw: unknown): number {
  if (typeof raw !== "string" || !raw) throw invalid()
  if (raw.length > Math.ceil(MIME_LIMIT / 3) * 4)
    throw new GoogleMailError("message_too_large", 413)
  if (!/^[a-zA-Z0-9_-]+={0,2}$/.test(raw) || raw.replace(/=+$/, "").length % 4 === 1)
    throw invalid()
  const bytes = Buffer.from(raw, "base64url")
  if (bytes.toString("base64url") !== raw.replace(/=+$/, "") || (raw.includes("=") && raw.length % 4 !== 0)) throw invalid()
  if (bytes.length > MIME_LIMIT) throw new GoogleMailError("message_too_large", 413)
  return bytes.length
}

/** Read the complete response or fail; never parse a truncated message. */
async function boundedJson(response: Response, signal: AbortSignal): Promise<unknown> {
  const length = response.headers.get("content-length")
  if (length && (!/^\d+$/.test(length) || Number(length) > JSON_LIMIT)) {
    await response.body?.cancel()
    throw new GoogleMailError("message_too_large", 413)
  }
  if (!response.body) throw unavailable()
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener("abort", cancel, { once: true })
  try {
    signal.throwIfAborted()
    for (;;) {
      const result = await reader.read()
      signal.throwIfAborted()
      if (result.done) break
      size += result.value.byteLength
      if (size > JSON_LIMIT) {
        await reader.cancel()
        throw new GoogleMailError("message_too_large", 413)
      }
      parts.push(result.value)
    }
    return JSON.parse(Buffer.concat(parts, size).toString("utf8")) as unknown
  } finally {
    signal.removeEventListener("abort", cancel)
    reader.releaseLock()
  }
}

async function request(token: string, path: string, caller?: AbortSignal, body?: object): Promise<unknown> {
  if (!token || token.length > 8192 || /[^\x21-\x7e]/.test(token)) throw invalid()
  if (caller?.aborted) throw new GoogleMailError("canceled", 499)
  const signal = AbortSignal.any([AbortSignal.timeout(10000), ...(caller ? [caller] : [])])
  const sending = body !== undefined
  try {
    const response = await fetch(API + path, {
      method: sending ? "POST" : "GET",
      headers: { authorization: "Bearer " + token, accept: "application/json", ...(sending ? { "content-type": "application/json" } : {}) },
      ...(sending ? { body: JSON.stringify(body) } : {}),
      cache: "no-store", redirect: "error", signal,
    })
    if (!response.ok) {
      await response.body?.cancel()
      if (sending) throw unknownSend()
      if (response.status === 401) throw new GoogleMailError("reconnect_required", 409)
      if (response.status === 403) throw new GoogleMailError("permission_required", 403)
      if (response.status === 429) throw new GoogleMailError("rate_limited", 429)
      if (response.status === 404) throw new GoogleMailError("message_unavailable", 404)
      throw unavailable()
    }
    return await boundedJson(response, signal)
  } catch (error) {
    // A dispatched write has no documented Gmail idempotency key. Even a lost
    // error/response or interrupted body read may hide an accepted message.
    if (sending) throw unknownSend()
    if (caller?.aborted) throw new GoogleMailError("canceled", 499)
    if (error instanceof GoogleMailError) throw error
    throw unavailable()
  }
}

function message(value: unknown, expectedId: string): MailProviderMessage {
  try {
    if (!isObject(value) || id(value.id) !== expectedId || !Array.isArray(value.labelIds) || value.labelIds.length > 1000) throw invalid()
    const threadId = id(value.threadId)
    const labelIds = value.labelIds.map(label => boundedText(label, 256))
    rawBytes(value.raw)
    return { id: expectedId, threadId, labelIds, raw: value.raw as string }
  } catch (error) {
    if (error instanceof GoogleMailError && error.status === 413) throw error
    throw unavailable()
  }
}

export async function listMailMessages(token: string, query: string, pageToken?: string, signal?: AbortSignal): Promise<{ messages: { id: string; threadId: string }[]; nextPageToken?: string }> {
  const params = new URLSearchParams({ q: boundedText(query, 2048), maxResults: "50" })
  if (pageToken !== undefined) params.set("pageToken", boundedText(pageToken, 2048))
  const result = await request(token, "messages?" + params, signal)
  try {
    if (!isObject(result) || (result.messages !== undefined && !Array.isArray(result.messages))) throw invalid()
    const values = result.messages ?? []
    if (!Array.isArray(values) || values.length > 50) throw invalid()
    const messages = values.map(value => {
      if (!isObject(value)) throw invalid()
      return { id: id(value.id), threadId: id(value.threadId) }
    })
    const nextPageToken = result.nextPageToken === undefined ? undefined : boundedText(result.nextPageToken, 2048)
    if (nextPageToken === "") throw invalid()
    return { messages, ...(nextPageToken ? { nextPageToken } : {}) }
  } catch { throw unavailable() }
}

export async function readMailMessage(token: string, messageId: string, signal?: AbortSignal): Promise<MailProviderMessage> {
  const requestedId = id(messageId)
  return message(await request(token, "messages/" + requestedId + "?format=raw", signal), requestedId)
}

export async function readMailThread(token: string, threadId: string, caller?: AbortSignal): Promise<{ messages: MailProviderMessage[] }> {
  const requestedId = id(threadId)
  const signal = AbortSignal.any([AbortSignal.timeout(30000), ...(caller ? [caller] : [])])
  const result = await request(token, "threads/" + requestedId + "?format=minimal&fields=id,messages(id,threadId)", signal)
  let ids: string[]
  try {
    if (!isObject(result) || result.id !== requestedId || !Array.isArray(result.messages)) throw invalid()
    if (result.messages.length > 100) throw new GoogleMailError("thread_too_large", 413)
    ids = result.messages.map(value => {
      if (!isObject(value) || value.threadId !== requestedId) throw invalid()
      return id(value.id)
    })
    if (new Set(ids).size !== ids.length) throw invalid()
  } catch (error) {
    if (error instanceof GoogleMailError && error.status === 413) throw error
    throw unavailable()
  }
  const messages: MailProviderMessage[] = []
  let size = 0
  for (const messageId of ids) {
    const item = await readMailMessage(token, messageId, signal)
    if (item.threadId !== requestedId) throw unavailable()
    size += rawBytes(item.raw)
    if (size > MIME_LIMIT) throw new GoogleMailError("thread_too_large", 413)
    messages.push(item)
  }
  return { messages }
}

/** Exactly one transport attempt. Only a provider acknowledgment, not delivery. */
export async function sendMailMessage(token: string, raw: string, threadId?: string, signal?: AbortSignal): Promise<{ id: string; threadId: string }> {
  rawBytes(raw)
  if (threadId !== undefined) id(threadId)
  const result = await request(token, "messages/send", signal, { raw, ...(threadId ? { threadId } : {}) })
  try {
    if (!isObject(result)) throw invalid()
    const receipt = { id: id(result.id), threadId: id(result.threadId) }
    if (threadId !== undefined && receipt.threadId !== threadId) throw invalid()
    return receipt
  } catch { throw unknownSend() }
}
