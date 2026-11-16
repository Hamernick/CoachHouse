import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { AgentSessionEvent } from "openai/resources/beta/agents/agents"
import { observeManagedQualificationTurn } from "../../src/features/workspace-ai/server/managed-qualification"
import { managedDocumentedQualification, managedEvaluation } from "../../src/features/workspace-ai/server/managed-evaluation"

vi.mock("server-only", () => ({}))
type Input = Parameters<typeof observeManagedQualificationTurn>[0]
type Harness = Input["harness"]
const epoch = Date.parse("2026-11-14T00:00:00Z")
const scope = { organizationId: "11111111-1111-4111-8111-111111111111", actorId: "22222222-2222-4222-8222-222222222222",
  conversationId: "33333333-3333-4333-8333-333333333333", runId: "44444444-4444-4444-8444-444444444444",
  configurationVersion: managedEvaluation.version, accessRevision: "access-1" }
const terminal = (sessionId = "sess_1", turnId = "turn_1", subagentId: string | null = null): AgentSessionEvent => ({
  type: "agent.session.turn.completed", event_id: "event_1", session_id: sessionId, turn_id: turnId, usage: null,
  turn: { id: turnId, session_id: sessionId, subagent_id: subagentId, status: "completed" },
} as AgentSessionEvent)

function fixture() {
  const controller = new AbortController()
  const queue: IteratorResult<AgentSessionEvent>[] = []
  let pending: ((value: IteratorResult<AgentSessionEvent>) => void) | undefined
  let closed = false
  const deliver = (value: IteratorResult<AgentSessionEvent>) => {
    if (pending) { const resolve = pending; pending = undefined; resolve(value) } else queue.push(value)
  }
  const close = () => { if (!closed) { closed = true; deliver({ done: true, value: undefined }) } }
  controller.signal.addEventListener("abort", close, { once: true })
  const stream = { controller, async *[Symbol.asyncIterator]() {
    try {
      while (true) {
        const item = queue.length ? queue.shift()! : closed ? { done: true as const, value: undefined }
          : await new Promise<IteratorResult<AgentSessionEvent>>(resolve => { pending = resolve })
        if (item.done) return
        yield item.value
      }
    } finally { close() }
  } }
  const snapshot = () => ({ sessionId: "sess_1", turnId: "turn_1", retrievedAt: new Date().toISOString(),
    status: "completed", usage: null, certainty: "unknown" as const })
  const subscribe = vi.fn<Harness["subscribe"]>(async () => stream)
  const cancel = vi.fn<Harness["cancel"]>(async () => {})
  const observeUsage = vi.fn<Harness["observeUsage"]>(async () => ({ retrieved: true, snapshot: snapshot() }))
  const input: Input = { harness: { subscribe, cancel, observeUsage }, scope, sessionId: "sess_1", turnId: "turn_1", attemptId: "turn-attempt-1",
    turnStartedAt: new Date(epoch).toISOString(), cancelId: "cancel-1", observationIds: ["obs-1", "obs-2", "obs-3", "obs-4", "obs-5", "obs-6"] }
  return { input, stream, subscribe, cancel, observeUsage, snapshot, close, emit: (event = terminal()) => deliver({ done: false, value: event }) }
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] }); vi.setSystemTime(epoch) })
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

describe("bounded M1a qualification observer", () => {
  it("observes the separately versioned full qualification without weakening root or usage checks", async () => {
    const f = fixture(); f.input = { ...f.input, scope: { ...scope, configurationVersion: managedDocumentedQualification.version } }
    const task = observeManagedQualificationTurn(f.input); f.emit()
    await vi.advanceTimersByTimeAsync(31_000)
    expect(await task).toMatchObject({ trigger: "terminal_event", terminalStatus: "completed", observationEnd: "limit", reconciliationRequired: true })
    expect(f.observeUsage).toHaveBeenCalledTimes(6); expect(f.cancel).not.toHaveBeenCalled()
    expect(f.stream.controller.signal.aborted).toBe(true)
  })
  it("cancels once at the original120s deadline and performs six serial delayed observations", async () => {
    const f = fixture(), observedAt: number[] = []
    f.observeUsage.mockImplementation(async () => { observedAt.push(Date.now() - epoch); return { retrieved: true, snapshot: f.snapshot() } })
    const task = observeManagedQualificationTurn(f.input)
    await vi.advanceTimersByTimeAsync(119_999)
    expect(f.cancel).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(f.cancel).toHaveBeenCalledExactlyOnceWith(scope, "cancel-1")
    expect(f.stream.controller.signal.aborted).toBe(true)
    await vi.advanceTimersByTimeAsync(31_000)
    const result = await task
    expect(observedAt).toEqual([120_000, 121_000, 122_000, 124_000, 128_000, 136_000])
    expect(f.observeUsage.mock.calls.map(call => call[2])).toEqual(f.input.observationIds)
    expect(result).toMatchObject({ trigger: "deadline", cancellation: "accepted", terminalStatus: "completed", reconciliationRequired: true, observationEnd: "limit" })
    expect(vi.getTimerCount()).toBe(0)
    expect(managedEvaluation).toMatchObject({ dispatchAllowed: false, authorizedMicrodollars: 0, maximumExposureMicrodollars: null })
  })

  it.each([undefined, "", "2026-11-14", "invalid", "2026-11-14T00:00:01Z"])("rejects missing, invalid or future start time %s before ports", async value => {
    const f = fixture()
    await expect(observeManagedQualificationTurn({ ...f.input, turnStartedAt: value! })).rejects.toThrow("timestamp")
    expect(f.subscribe).not.toHaveBeenCalled(); expect(f.cancel).not.toHaveBeenCalled(); expect(f.observeUsage).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it("does not reset the deadline on resume or extend it when the wall clock moves backward", async () => {
    const f = fixture()
    f.input.turnStartedAt = new Date(epoch - 119_000).toISOString()
    const task = observeManagedQualificationTurn(f.input)
    vi.setSystemTime(epoch - 60_000)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.cancel).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(31_000)
    expect((await task).observations).toHaveLength(6)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("ignores foreign and subagent terminal events, then closes the matching stream without cancel", async () => {
    const f = fixture(), task = observeManagedQualificationTurn(f.input)
    f.emit(terminal("foreign")); f.emit(terminal("sess_1", "other")); f.emit(terminal("sess_1", "turn_1", "child"))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.observeUsage).not.toHaveBeenCalled(); expect(f.stream.controller.signal.aborted).toBe(false)
    f.emit()
    await vi.advanceTimersByTimeAsync(31_000)
    expect(await task).toMatchObject({ trigger: "terminal_event", cancellation: "not_requested", terminalStatus: "completed" })
    expect(f.cancel).not.toHaveBeenCalled(); expect(f.stream.controller.signal.aborted).toBe(true); expect(vi.getTimerCount()).toBe(0)
  })

  it.each(["matching", "missing", "foreignTurn", "foreignSession", "child"])(
    "distinguishes cancelled metadata from a %s cancellation event", async variant => {
      const f = fixture(), diagnostics = vi.fn()
      f.input.eventDiagnostics = diagnostics
      f.observeUsage.mockImplementation(async () => ({ retrieved: true, snapshot: { ...f.snapshot(), status: "cancelled" } }))
      const task = observeManagedQualificationTurn(f.input)
      if (variant !== "missing") f.emit({ ...terminal(variant === "foreignSession" ? "other_session" : "sess_1",
        variant === "foreignTurn" ? "other_turn" : "turn_1", variant === "child" ? "child" : null),
        type: "agent.session.turn.cancelled" } as AgentSessionEvent)
      await vi.advanceTimersByTimeAsync(137_000)
      expect(await task).toMatchObject({ trigger: variant === "matching" ? "terminal_event" : "deadline",
        terminalStatus: "cancelled", observationEnd: "limit", reconciliationRequired: true })
      expect(f.cancel).toHaveBeenCalledTimes(variant === "matching" ? 0 : 1)
      if (variant === "missing") expect(diagnostics).not.toHaveBeenCalled()
      else expect(diagnostics).toHaveBeenCalledWith(expect.objectContaining({ phase: variant === "matching" ? "observer_matched" : "observer_rejected" }))
      expect(f.observeUsage).toHaveBeenCalledTimes(6); expect(f.stream.controller.signal.aborted).toBe(true)
    })

  it("keeps unknown cancellation and null/revised usage without claiming zero liability", async () => {
    const f = fixture()
    f.input.turnStartedAt = new Date(epoch - 120_000).toISOString()
    f.cancel.mockRejectedValue(new Error("Private transport error"))
    let revision = 0
    f.observeUsage.mockImplementation(async () => ({ retrieved: true, snapshot: { ...f.snapshot(), status: ++revision === 1 ? "in_progress" : "cancelled",
      usage: revision === 1 ? null : { input_tokens: revision, input_tokens_details: { cached_tokens: 0 }, output_tokens: 1,
        output_tokens_details: { reasoning_tokens: 0 }, total_tokens: revision + 1 }, certainty: revision === 1 ? "unknown" : "provisional" } }))
    const task = observeManagedQualificationTurn(f.input)
    await vi.advanceTimersByTimeAsync(31_000)
    const result = await task
    expect(result).toMatchObject({ cancellation: "unknown", terminalStatus: "cancelled", reconciliationRequired: true })
    expect(result.observations[0].snapshot.usage).toBeNull()
    expect(result.observations.at(-1)?.snapshot.usage?.input_tokens).toBe(6)
    expect(JSON.stringify(result)).not.toContain("Private transport error")
    expect(f.subscribe).not.toHaveBeenCalled(); expect(f.cancel).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0)
  })

  it.each(["disconnect", "revocation"])("closes %s transport and still uses only stop/usage ports", async reason => {
    const f = fixture()
    if (reason === "revocation") f.subscribe.mockRejectedValue(new Error("Private access revoked"))
    const task = observeManagedQualificationTurn(f.input)
    if (reason === "disconnect") f.close()
    await vi.advanceTimersByTimeAsync(31_000)
    expect(await task).toMatchObject({ trigger: "transport_unavailable", cancellation: "accepted", interrupted: true, observations: expect.any(Array) })
    expect(f.subscribe).toHaveBeenCalledTimes(1); expect(f.cancel).toHaveBeenCalledTimes(1); expect(f.observeUsage).toHaveBeenCalledTimes(6)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("never replaces stable IDs to bypass a duplicate claim or retrieval ticket", async () => {
    const f = fixture(), seen = new Set<string>()
    f.input.turnStartedAt = new Date(epoch - 120_000).toISOString()
    f.cancel.mockResolvedValueOnce(undefined).mockRejectedValue(new Error("Already claimed"))
    f.observeUsage.mockImplementation(async (_attempt, _turn, id) => {
      if (seen.has(id)) return { retrieved: false }
      seen.add(id); return { retrieved: true, snapshot: f.snapshot() }
    })
    const first = observeManagedQualificationTurn(f.input)
    await vi.advanceTimersByTimeAsync(31_000); await first
    const second = await observeManagedQualificationTurn({ ...f.input, observationStartedAt: new Date(epoch).toISOString() })
    expect(second).toMatchObject({ cancellation: "unknown", observationEnd: "ticket_denied", observations: [] })
    expect(f.cancel.mock.calls.map(call => call[1])).toEqual(["cancel-1", "cancel-1"])
    expect(f.observeUsage).toHaveBeenCalledTimes(7); expect(seen.size).toBe(6); expect(vi.getTimerCount()).toBe(0)
  })

  it("honors an exhausted original observation window on resume without a new GET", async () => {
    const f = fixture()
    f.input.turnStartedAt = new Date(epoch - 120_000).toISOString()
    f.input.observationStartedAt = new Date(epoch - 60_000).toISOString()
    expect(await observeManagedQualificationTurn(f.input)).toMatchObject({ observationEnd: "window_closed", observations: [], terminalStatus: null })
    expect(f.observeUsage).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0)
  })

  it("stops new dispatch at60s but reports an already in-flight read completing afterward", async () => {
    const f = fixture(), starts: number[] = []
    let inFlight = 0, maximum = 0
    f.observeUsage.mockImplementation(async () => {
      starts.push(Date.now() - epoch); maximum = Math.max(maximum, ++inFlight)
      await new Promise(resolve => setTimeout(resolve, 17_000)); inFlight--
      return { retrieved: true, snapshot: f.snapshot() }
    })
    const task = observeManagedQualificationTurn(f.input); f.emit()
    await vi.advanceTimersByTimeAsync(68_000)
    const result = await task
    expect(starts).toEqual([0, 17_000, 34_000, 51_000]); expect(maximum).toBe(1)
    expect(result.observationEnd).toBe("window_closed"); expect(result.observations.at(-1)?.completedAfterCutoff).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("uses the original observation start on resume, not a fresh delay sequence", async () => {
    const f = fixture(), observedAt: number[] = []
    f.input.turnStartedAt = new Date(epoch - 120_000).toISOString()
    f.input.observationStartedAt = new Date(epoch - 2_000).toISOString()
    f.observeUsage.mockImplementation(async () => { observedAt.push(Date.now() - epoch); return { retrieved: true, snapshot: f.snapshot() } })
    const task = observeManagedQualificationTurn(f.input)
    await vi.advanceTimersByTimeAsync(14_000)
    expect((await task).observations).toHaveLength(6)
    expect(observedAt).toEqual([0, 0, 0, 2_000, 6_000, 14_000])
    expect(vi.getTimerCount()).toBe(0)
  })

  it("cleans up a stream that arrives after its watchdog already expired", async () => {
    const f = fixture()
    let resolveStream!: (stream: typeof f.stream) => void
    f.subscribe.mockImplementation(() => new Promise(resolve => { resolveStream = resolve }))
    const task = observeManagedQualificationTurn(f.input)
    await vi.advanceTimersByTimeAsync(120_000)
    resolveStream(f.stream)
    await vi.advanceTimersByTimeAsync(31_000)
    await task
    expect(f.stream.controller.signal.aborted).toBe(true); expect(f.cancel).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0)
  })

  it("closes the watchdog on operator abort and preserves unconfirmed liability", async () => {
    const f = fixture(), abort = new AbortController()
    const task = observeManagedQualificationTurn({ ...f.input, signal: abort.signal })
    await vi.advanceTimersByTimeAsync(0); abort.abort()
    expect(await task).toMatchObject({ trigger: "operator_stop", cancellation: "accepted", observationEnd: "operator_stop", reconciliationRequired: true })
    expect(f.stream.controller.signal.aborted).toBe(true); expect(f.observeUsage).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0)
  })

  it("clears pending backoff on abort and stops after a usage read fails", async () => {
    const f = fixture(), abort = new AbortController()
    const task = observeManagedQualificationTurn({ ...f.input, signal: abort.signal }); f.emit()
    await vi.advanceTimersByTimeAsync(0); abort.abort()
    expect(await task).toMatchObject({ observationEnd: "operator_stop" }); expect(f.observeUsage).toHaveBeenCalledTimes(1)
    const other = fixture(); other.input.turnStartedAt = new Date(epoch - 120_000).toISOString()
    other.observeUsage.mockRejectedValue(new Error("Private usage failure"))
    const failed = await observeManagedQualificationTurn(other.input)
    expect(failed).toMatchObject({ observationEnd: "read_failed", terminalStatus: null, reconciliationRequired: true })
    expect(JSON.stringify(failed)).not.toContain("Private usage failure"); expect(other.observeUsage).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("rejects future observation timestamps and duplicated observation IDs before dispatch", async () => {
    const f = fixture()
    await expect(observeManagedQualificationTurn({ ...f.input, observationStartedAt: new Date(epoch + 1).toISOString() })).rejects.toThrow("timestamp")
    await expect(observeManagedQualificationTurn({ ...f.input, observationIds: Array(6).fill("same") })).rejects.toThrow("receipt")
    await expect(observeManagedQualificationTurn({ ...f.input, cancelId: undefined! })).rejects.toThrow("receipt")
    expect(f.subscribe).not.toHaveBeenCalled(); expect(f.cancel).not.toHaveBeenCalled(); expect(f.observeUsage).not.toHaveBeenCalled()
  })

  it("does not accept a usage snapshot for a foreign bound turn", async () => {
    const f = fixture(); f.input.turnStartedAt = new Date(epoch - 120_000).toISOString()
    f.observeUsage.mockResolvedValue({ retrieved: true, snapshot: { ...f.snapshot(), turnId: "foreign" } })
    expect(await observeManagedQualificationTurn(f.input)).toMatchObject({ observationEnd: "read_failed", observations: [], terminalStatus: null })
    expect(f.observeUsage).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0)
  })
})
