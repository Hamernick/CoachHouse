import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
import { listMailMessages, readMailMessage, readMailThread, sendMailMessage } from "@/features/google-mail/server/google-api"

const token = "private-access-token"
const mime = "From: sender@example.test\r\nTo: first@example.test\r\nCc: copy@example.test\r\nBcc: blind@example.test\r\nSubject: Résumé\r\nMessage-ID: <approved@example.test>\r\nReferences: <original@example.test>\r\nIn-Reply-To: <original@example.test>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nBody: £20 and 日本語\r\n--b\r\nContent-Type: application/octet-stream\r\nContent-Disposition: attachment; filename=bytes.bin\r\nContent-Transfer-Encoding: base64\r\n\r\nAP+A\r\n--b--\r\n"
const raw = Buffer.from(mime).toString("base64url")
const mail = (id = "a1", threadId = "b1", encoded = raw) => ({ id, threadId, raw: encoded, labelIds: ["SENT"] })
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } })
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>()
  vi.stubGlobal("fetch", fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe("Gmail bounded provider transport", () => {
  it("sends the reviewed MIME bytes, recipient headers, attachment and thread unchanged in one attempt", async () => {
    fetchMock.mockResolvedValue(json({ id: "a1", threadId: "b1" }))
    expect(await sendMailMessage(token, raw, "b1")).toEqual({ id: "a1", threadId: "b1" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/send")
    expect(init).toMatchObject({ method: "POST", redirect: "error", cache: "no-store", headers: { authorization: "Bearer " + token } })
    expect(JSON.parse(String(init?.body))).toEqual({ raw, threadId: "b1" })
    expect(Buffer.from(JSON.parse(String(init?.body)).raw, "base64url").toString()).toBe(mime)
  })

  it("reads the complete raw MIME rather than snippet/parsed payload", async () => {
    fetchMock.mockResolvedValue(json({ ...mail(), snippet: "truncated", payload: { body: { data: "other" } } }))
    expect(await readMailMessage(token, "a1")).toEqual(mail())
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/a1?format=raw")
  })

  it("preserves pagination and encodes search data without altering the API host/path", async () => {
    fetchMock.mockResolvedValue(json({ messages: [{ id: "a1", threadId: "b1" }], nextPageToken: "next-page" }))
    const query = "rfc822msgid:<approved@example.test> & redirect=https://evil.test"
    expect(await listMailMessages(token, query, "previous&token")).toEqual({ messages: [{ id: "a1", threadId: "b1" }], nextPageToken: "next-page" })
    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.origin + url.pathname).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages")
    expect(url.searchParams.get("q")).toBe(query)
    expect(url.searchParams.get("pageToken")).toBe("previous&token")
    expect(url.searchParams.get("maxResults")).toBe("50")
  })

  it("returns a complete thread in provider order, fetching every raw message", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: "b1", messages: [{ id: "a2", threadId: "b1" }, { id: "a1", threadId: "b1" }] }))
      .mockResolvedValueOnce(json(mail("a2"))).mockResolvedValueOnce(json(mail()))
    expect(await readMailThread(token, "b1")).toEqual({ messages: [mail("a2"), mail()] })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it.each([[401, "reconnect_required"], [403, "permission_required"], [429, "rate_limited"], [404, "message_unavailable"]])("maps read refusal %s without leaking the response", async (status, code) => {
    fetchMock.mockResolvedValue(json({ error: token }, Number(status)))
    await expect(readMailMessage(token, "a1")).rejects.toMatchObject({ code })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([400, 401, 403, 429, 500, 502, 503])("never retries a dispatched send after HTTP %s", async status => {
    fetchMock.mockResolvedValue(json({ error: token }, status))
    await expect(sendMailMessage(token, raw)).rejects.toMatchObject({ code: "send_unknown", status: 409, message: "send_unknown" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([{}, { id: "a1" }, { id: "a1", threadId: "changed" }, { id: "../leak", threadId: "b1" }])("treats malformed or changed-thread acknowledgment as unknown", async response => {
    fetchMock.mockResolvedValue(json(response))
    await expect(sendMailMessage(token, raw, "b1")).rejects.toMatchObject({ code: "send_unknown" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("does not mistake a lost successful response for safe retry", async () => {
    fetchMock.mockRejectedValue(new Error("network failure " + token))
    await expect(sendMailMessage(token, raw)).rejects.toMatchObject({ code: "send_unknown", message: "send_unknown" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("blocks a caller already canceled before any dispatch", async () => {
    const controller = new AbortController(); controller.abort()
    await expect(sendMailMessage(token, raw, undefined, controller.signal)).rejects.toMatchObject({ code: "canceled" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("propagates cancellation to an in-flight send and records ambiguity", async () => {
    const controller = new AbortController()
    fetchMock.mockImplementation(async (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true })
    }))
    const result = sendMailMessage(token, raw, undefined, controller.signal)
    controller.abort()
    await expect(result).rejects.toMatchObject({ code: "send_unknown" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("cancels an incomplete response body and keeps send unknown", async () => {
    const controller = new AbortController()
    const cancel = vi.fn()
    fetchMock.mockResolvedValue(new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"id":')) }, cancel })))
    const result = sendMailMessage(token, raw, undefined, controller.signal)
    await new Promise(resolve => setTimeout(resolve, 0))
    controller.abort()
    await expect(result).rejects.toMatchObject({ code: "send_unknown" })
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it("sets a finite request deadline and composes caller cancellation", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout")
    fetchMock.mockResolvedValue(json(mail()))
    await readMailMessage(token, "a1", new AbortController().signal)
    expect(timeout).toHaveBeenCalledWith(10000)
    expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
    timeout.mockRestore()
  })

  it.each(["../messages/send", "https://evil.test", "a1?x", "a1\r\nAuthorization:x"]) ("rejects unsafe IDs before dispatch: %s", async value => {
    await expect(readMailMessage(token, value)).rejects.toMatchObject({ code: "invalid_request" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each(["not+base64", "a", "YQ===", "YQ=", "YR", "YQ\n"]) ("rejects noncanonical raw base64url before dispatch: %s", async value => {
    await expect(sendMailMessage(token, value)).rejects.toMatchObject({ code: "invalid_request" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("rejects oversized MIME before sending, without truncation", async () => {
    const huge = Buffer.alloc(8 * 1024 * 1024 + 1).toString("base64url")
    await expect(sendMailMessage(token, huge)).rejects.toMatchObject({ code: "message_too_large" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("bounds streamed responses even without Content-Length", async () => {
    const cancel = vi.fn()
    fetchMock.mockResolvedValue(new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(12 * 1024 * 1024 + 1)) }, cancel })))
    await expect(readMailMessage(token, "a1")).rejects.toMatchObject({ code: "message_too_large" })
    expect(cancel).toHaveBeenCalledTimes(1)
  })

  it("rejects oversized advertised response before reading and keeps writes unknown", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { headers: { "content-length": String(12 * 1024 * 1024 + 1) } }))
    await expect(sendMailMessage(token, raw)).rejects.toMatchObject({ code: "send_unknown" })
  })

  it.each([{ ...mail(), id: "other" }, { ...mail(), raw: "bad!" }, { ...mail(), labelIds: [null] }])("rejects malformed provider message instead of exposing partial content", async value => {
    fetchMock.mockResolvedValue(json(value))
    await expect(readMailMessage(token, "a1")).rejects.toMatchObject({ code: "provider_unavailable" })
  })

  it("refuses an oversized thread before fetching any bodies", async () => {
    fetchMock.mockResolvedValue(json({ id: "b1", messages: Array.from({ length: 101 }, (_, i) => ({ id: String(i), threadId: "b1" })) }))
    await expect(readMailThread(token, "b1")).rejects.toMatchObject({ code: "thread_too_large" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("fails the whole thread on a moved/mismatched source message", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: "b1", messages: [{ id: "a1", threadId: "b1" }] })).mockResolvedValueOnce(json(mail("a1", "b2")))
    await expect(readMailThread(token, "b1")).rejects.toMatchObject({ code: "provider_unavailable" })
  })

  it("rejects aggregate thread overflow without returning a partial thread", async () => {
    const part = Buffer.alloc(4 * 1024 * 1024 + 1).toString("base64url")
    fetchMock.mockResolvedValueOnce(json({ id: "b1", messages: [{ id: "a1", threadId: "b1" }, { id: "a2", threadId: "b1" }] }))
      .mockResolvedValueOnce(json(mail("a1", "b1", part))).mockResolvedValueOnce(json(mail("a2", "b1", part)))
    await expect(readMailThread(token, "b1")).rejects.toMatchObject({ code: "thread_too_large" })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it("rejects a truncated JSON acknowledgment as unknown", async () => {
    fetchMock.mockResolvedValue(new Response('{"id":"a1",'))
    await expect(sendMailMessage(token, raw)).rejects.toMatchObject({ code: "send_unknown" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("refuses credential header injection before network dispatch", async () => {
    await expect(listMailMessages("token\r\nX-Other: secret", "")).rejects.toMatchObject({ code: "invalid_request", message: "invalid_request" })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("does not silently truncate excess provider search results", async () => {
    fetchMock.mockResolvedValue(json({ messages: Array.from({ length: 51 }, (_, i) => ({ id: String(i), threadId: "b1" })) }))
    await expect(listMailMessages(token, "")).rejects.toMatchObject({ code: "provider_unavailable" })
  })

})
