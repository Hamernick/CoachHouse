import { afterEach, describe, expect, it, vi } from "vitest"
import { calendarRequest, googleFetch, exchangeCalendarCode, refreshCalendarToken } from "@/features/google-calendar/server/google-api"

vi.mock("@/features/google-calendar/server/config", () => ({
  calendarConfig: () => ({ clientId: "fixture", clientSecret: "fixture", redirectUri: "http://localhost/callback" }),
  hasCalendarReadScopes: () => true,
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function abortingFetch() {
  let receivedSignal: AbortSignal | null | undefined
  const fetch = vi.fn((_url: string, init?: RequestInit) => {
    receivedSignal = init?.signal
    return new Promise<Response>((_resolve, reject) => {
      if (receivedSignal?.aborted) reject(receivedSignal.reason)
      else receivedSignal?.addEventListener("abort", () => reject(receivedSignal?.reason), { once: true })
    })
  })
  vi.stubGlobal("fetch", fetch)
  return { fetch, signal: () => receivedSignal }
}

describe("Calendar provider transport", () => {
  it("refuses an already canceled request without contacting Google", async () => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    const controller = new AbortController()
    controller.abort()
    await expect(calendarRequest("token", "calendars/selected/events", { signal: controller.signal }))
      .rejects.toMatchObject({ code: "canceled", status: 499 })
    expect(fetch).not.toHaveBeenCalled()
  })

  it("propagates caller cancellation into an in-flight request without retry", async () => {
    const transport = abortingFetch()
    const controller = new AbortController()
    const request = calendarRequest("token", "calendars/selected/events", { signal: controller.signal })
    const rejected = expect(request).rejects.toMatchObject({ code: "canceled", status: 499 })
    expect(transport.signal()?.aborted).toBe(false)
    controller.abort()
    await rejected
    expect(transport.signal()?.aborted).toBe(true)
    expect(transport.fetch).toHaveBeenCalledTimes(1)
  })

  it("retains provider-unavailable semantics for the transport timeout", async () => {
    const timeout = new AbortController()
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal)
    const transport = abortingFetch()
    const request = googleFetch("https://www.googleapis.com/calendar/v3/calendars/selected/events")
    const rejected = expect(request).rejects.toMatchObject({ code: "provider_unavailable", status: 503 })
    timeout.abort(new DOMException("Timed out", "TimeoutError"))
    await rejected
    expect(transport.fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["Headers", new Headers({ "If-Match": '"reviewed-v1"', "x-request-id": "operation", authorization: "untrusted", "content-type": "text/plain" })],
    ["tuple array", [["If-Match", '"reviewed-v1"'], ["x-request-id", "operation"], ["authorization", "untrusted"], ["content-type", "text/plain"]] as [string, string][]],
    ["object", { "If-Match": '"reviewed-v1"', "x-request-id": "operation", authorization: "untrusted", "content-type": "text/plain" }],
  ])("preserves %s headers while enforcing credentials, JSON, no-store and redirect refusal", async (_name, headers) => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "existing" })))
    vi.stubGlobal("fetch", fetch)
    await expect(calendarRequest("server-token", "calendars/selected/events/existing", {
      method: "PATCH", headers, body: JSON.stringify({ summary: "Reviewed title" }), cache: "force-cache", redirect: "follow",
    })).resolves.toEqual({ id: "existing" })
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit]
    expect(url).toBe("https://www.googleapis.com/calendar/v3/calendars/selected/events/existing")
    expect(init).toMatchObject({ method: "PATCH", cache: "no-store", redirect: "error" })
    const sent = new Headers(init.headers)
    expect(sent.get("if-match")).toBe('"reviewed-v1"')
    expect(sent.get("x-request-id")).toBe("operation")
    expect(sent.get("authorization")).toBe("Bearer server-token")
    expect(sent.get("content-type")).toBe("application/json")
    expect(new Headers(headers).get("authorization")).toBe("untrusted")
  })

  it.each([
    [401, undefined, "reconnect_required", 409],
    [403, "forbidden", "calendar_unavailable", 403],
    [403, "userRateLimitExceeded", "rate_limited", 429],
    [403, "quotaExceeded", "rate_limited", 429],
    [429, undefined, "rate_limited", 429],
    [404, undefined, "google_404", 404],
    [410, undefined, "google_410", 410],
    [409, undefined, "google_409", 409],
    [412, undefined, "google_412", 412],
    [500, undefined, "provider_unavailable", 503],
  ])("preserves provider status %s (%s) without retry", async (status, reason, code, expectedStatus) => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { errors: reason ? [{ reason }] : [] } }), { status }))
    vi.stubGlobal("fetch", fetch)
    await expect(calendarRequest("token", "calendars/selected/events/existing", { method: "PATCH", body: "{}" }))
      .rejects.toMatchObject({ code, status: expectedStatus })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("maps non-JSON successful responses to unavailable without another request", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("<html>unexpected proxy response</html>", { status: 200 }))
    vi.stubGlobal("fetch", fetch)
    await expect(calendarRequest("token", "calendars/selected/events/existing"))
      .rejects.toMatchObject({ code: "provider_unavailable", status: 503 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("retains empty 204 responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
    await expect(calendarRequest("token", "calendars/selected/events/existing", { method: "DELETE" }))
      .resolves.toBeUndefined()
  })
})


describe("bounded Calendar response streams", () => {
  function oversized(status = 200, declaredLength?: string) {
    let pulls = 0
    const cancel = vi.fn()
    const response = new Response(new ReadableStream<Uint8Array>({
      pull(controller) { pulls++; controller.enqueue(new Uint8Array(64 * 1024).fill(32)) },
      cancel,
    }), { status, headers: declaredLength ? { "content-length": declaredLength } : {} })
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response))
    return { cancel, pulls: () => pulls }
  }
  it.each([undefined, "1"])("bounds decoded chunks without trusting content-length %s", async (length) => {
    const stream = oversized(200, length)
    await expect(calendarRequest("token", "calendars/selected/events")).rejects.toMatchObject({ code: "calendar_too_large", status: 422 })
    expect(stream.cancel).toHaveBeenCalledTimes(1)
    expect(stream.pulls()).toBeLessThanOrEqual(34)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it("rejects declared oversized bodies before consuming them", async () => {
    const stream = oversized(200, String(2 * 1024 * 1024 + 1))
    await expect(calendarRequest("token", "calendars/selected/events")).rejects.toMatchObject({ code: "calendar_too_large" })
    expect(stream.cancel).toHaveBeenCalledTimes(1)
    expect(stream.pulls()).toBeLessThanOrEqual(1)
  })
  it("bounds provider error bodies before parsing quota reasons", async () => {
    const stream = oversized(403)
    await expect(calendarRequest("token", "calendars/selected/events")).rejects.toMatchObject({ code: "calendar_too_large" })
    expect(stream.cancel).toHaveBeenCalledTimes(1)
    expect(stream.pulls()).toBeLessThanOrEqual(3)
  })
  it.each(["refresh", "exchange"])("bounds OAuth %s bodies before parsing", async (operation) => {
    const stream = oversized()
    await expect(operation === "refresh" ? refreshCalendarToken("fixture") : exchangeCalendarCode("fixture", "fixture"))
      .rejects.toMatchObject({ code: "calendar_too_large" })
    expect(stream.cancel).toHaveBeenCalledTimes(1)
    expect(stream.pulls()).toBeLessThanOrEqual(3)
  })
  it("parses valid UTF-8 split across chunks at the byte limit", async () => {
    const json = JSON.stringify({ text: "é" + "x".repeat(2 * 1024 * 1024 - 13) })
    const bytes = new TextEncoder().encode(json)
    expect(bytes.byteLength).toBe(2 * 1024 * 1024)
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new ReadableStream({ start(controller) {
      controller.enqueue(bytes.slice(0, 10)); controller.enqueue(bytes.slice(10)); controller.close()
    } }))))
    await expect(calendarRequest("token", "calendars/selected/events")).resolves.toEqual(JSON.parse(json))
  })
  it.each(["caller", "deadline"])("cancels a stalled body on %s abort after response headers", async (source) => {
    const caller = new AbortController(), deadline = new AbortController()
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal)
    const cancel = vi.fn()
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('{"partial":')) }, cancel }))))
    const result = calendarRequest("token", "calendars/selected/events", { signal: caller.signal })
    const rejected = expect(result).rejects.toMatchObject({ code: source === "caller" ? "canceled" : "provider_unavailable" })
    await Promise.resolve(); await Promise.resolve()
    ;(source === "caller" ? caller : deadline).abort()
    await rejected
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
