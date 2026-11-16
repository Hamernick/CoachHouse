import "server-only"
import type { ManagedEventDiagnosticPort, ManagedSessionScope, ManagedUsageSnapshot } from "../managed-types"
import { isManagedTurnEvent } from "../managed-types"
import type { createManagedEvaluationHarness } from "./managed-boundary"
import { managedCancellationRequalification, isManagedFullEvaluation, managedEvaluation } from "./managed-evaluation"

type Harness = Pick<ReturnType<typeof createManagedEvaluationHarness>, "subscribe" | "cancel" | "observeUsage">
type Trigger = "terminal_event" | "deadline" | "transport_unavailable" | "operator_stop"
type ObservationEnd = "limit" | "window_closed" | "ticket_denied" | "read_failed" | "operator_stop"
type Input = {
  harness: Harness
  scope: ManagedSessionScope
  sessionId: string
  turnId: string
  attemptId: string
  /** Original trusted durable receipt, never a new timestamp on resume. */
  turnStartedAt: string
  /** Original first-ticket time when resuming an existing observation window. */
  observationStartedAt?: string
  /** Saved once by the evaluator; never replace these to retry a claimed effect. */
  cancelId: string
  observationIds: readonly string[]
  eventDiagnostics?: ManagedEventDiagnosticPort
  signal?: AbortSignal
}

function timestamp(value: string, now: number) {
  if (typeof value !== "string" || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) throw new Error("Original managed timestamp required")
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > now) throw new Error("Invalid original managed timestamp")
  return parsed
}

/** Owns its stream and watchdog, including a stream that resolves after timeout.
 * No stream content or provider exception text is returned to the evaluator. */
function waitForTurn(input: Input, remaining: number): Promise<Trigger> {
  if (input.signal?.aborted) return Promise.resolve("operator_stop")
  if (remaining <= 0) return Promise.resolve("deadline")
  return new Promise(resolve => {
    let finished = false
    let stream: Awaited<ReturnType<Harness["subscribe"]>> | undefined
    const finish = (trigger: Trigger) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      input.signal?.removeEventListener("abort", abort)
      stream?.controller.abort()
      resolve(trigger)
    }
    const abort = () => finish("operator_stop")
    const timer = setTimeout(() => finish("deadline"), remaining)
    input.signal?.addEventListener("abort", abort, { once: true })
    void (async () => {
      try {
        stream = await input.harness.subscribe(input.scope)
        if (finished) { stream.controller.abort(); return }
        for await (const event of stream) {
          if (finished) return
          if ((event.type === "agent.session.turn.completed" || event.type === "agent.session.turn.failed" || event.type === "agent.session.turn.cancelled")
            && event.session_id === input.sessionId && event.turn_id === input.turnId
            && event.turn.session_id === input.sessionId && isManagedTurnEvent(event, input.sessionId, input.turnId)) {
            input.eventDiagnostics?.({ phase: "observer_matched", type: event.type, eventId: event.event_id,
              sessionId: event.session_id, turnId: event.turn_id, root: true })
            finish("terminal_event")
            return
          }
          if (event.type === "agent.session.turn.completed" || event.type === "agent.session.turn.failed" || event.type === "agent.session.turn.cancelled")
            input.eventDiagnostics?.({ phase: "observer_rejected", type: event.type, eventId: event.event_id,
              sessionId: event.session_id, turnId: event.turn_id, root: event.turn.subagent_id === null })
        }
        finish("transport_unavailable")
      } catch { finish("transport_unavailable") }
    })()
  })
}

function delay(milliseconds: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false)
  if (milliseconds <= 0) return Promise.resolve(true)
  return new Promise(resolve => {
    const finish = (elapsed: boolean) => { clearTimeout(timer); signal?.removeEventListener("abort", abort); resolve(elapsed) }
    const abort = () => finish(false)
    const timer = setTimeout(() => finish(true), milliseconds)
    signal?.addEventListener("abort", abort, { once: true })
  })
}

/** M1a-only observation of an ALREADY admitted and durably bound synthetic turn.
 * Trusted server evaluator supplies receipt identities/times; this is not a route
 * or a source of authorization. It cannot start/continue a turn or execute tools.
 * SQL still owns cancellation claims, six retrieval tickets and retained liability.
 */
export async function observeManagedQualificationTurn(input: Input) {
  const wallStart = Date.now(), monotonicStart = performance.now()
  const now = () => wallStart + performance.now() - monotonicStart
  const started = timestamp(input.turnStartedAt, wallStart)
  const originalObservation = input.observationStartedAt === undefined ? undefined : timestamp(input.observationStartedAt, wallStart)
  const identity = /^[a-zA-Z0-9_-]{1,100}$/
  if ((!isManagedFullEvaluation(input.scope.configurationVersion) && input.scope.configurationVersion !== managedCancellationRequalification.version) || typeof input.attemptId !== "string" || !identity.test(input.attemptId)
    || typeof input.cancelId !== "string" || !identity.test(input.cancelId) || input.attemptId === input.cancelId
    || !Array.isArray(input.observationIds) || input.observationIds.length !== 6
    || input.observationIds.some(id => typeof id !== "string" || !identity.test(id)) || new Set(input.observationIds).size !== 6
    || !input.sessionId?.trim() || input.sessionId.length > 200 || !input.turnId?.trim() || input.turnId.length > 200
    || (originalObservation !== undefined && originalObservation < started)) throw new Error("Invalid managed qualification receipt")

  const trigger = await waitForTurn(input, started + managedEvaluation.turnDeadlineMs - now())
  let cancellation: "not_requested" | "accepted" | "unknown" = "not_requested"
  // M1a observer faults stop the disposable turn. This is NOT the separate
  // deliberate disconnect/retrieve scenario or a production reconnect policy.
  if (trigger !== "terminal_event") {
    try { await input.harness.cancel(input.scope, input.cancelId); cancellation = "accepted" }
    catch { cancellation = "unknown" } // A lost receipt never proves no effect or no expense.
  }
  const observationStart = originalObservation ?? now()
  const cutoff = observationStart + 60_000
  const observations: Array<{ observationId: string; snapshot: ManagedUsageSnapshot & { status: string }; completedAfterCutoff: boolean }> = []
  let observationEnd: ObservationEnd = "limit"
  for (const [index, seconds] of managedEvaluation.usageObservationSeconds.entries()) {
    if (input.signal?.aborted) { observationEnd = "operator_stop"; break }
    const due = observationStart + seconds * 1000
    if (now() >= cutoff || due >= cutoff) { observationEnd = "window_closed"; break }
    if (!await delay(Math.max(0, due - now()), input.signal)) { observationEnd = "operator_stop"; break }
    if (now() >= cutoff) { observationEnd = "window_closed"; break }
    try {
      const result = await input.harness.observeUsage(input.attemptId, input.turnId, input.observationIds[index])
      if (!result.retrieved || !result.snapshot) { observationEnd = "ticket_denied"; break }
      if (result.snapshot.sessionId !== input.sessionId || result.snapshot.turnId !== input.turnId) { observationEnd = "read_failed"; break }
      observations.push({ observationId: input.observationIds[index], snapshot: result.snapshot, completedAfterCutoff: now() >= cutoff })
    } catch { observationEnd = "read_failed"; break }
  }
  const last = observations.at(-1)?.snapshot
  return { trigger, cancellation, observationEnd, observations,
    terminalStatus: last && ["completed", "failed", "cancelled"].includes(last.status) ? last.status : null,
    interrupted: trigger === "transport_unavailable" || trigger === "operator_stop",
    reconciliationRequired: true as const }
}
