export function isWorkspaceAccessUuid(value: unknown): value is string {
  return typeof value === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)
}

export function parseWorkspaceAccessRevision(data: unknown, error: { code: string; message: string } | null) {
  if (error?.code === "PGRST202" && error.message.includes("public.read_workspace_access_revision(")) return undefined
  return !error && isWorkspaceAccessUuid(data) ? data : null
}

/** A Realtime event is an invalidation hint, never a source of authority. */
export interface WorkspaceAccessRevisionTransport {
  read(): Promise<string | null | undefined>
  subscribe(onRevision: (revision: string) => void, onReconnect: () => void): () => void
}
const initialRevision = "00000000-0000-0000-0000-000000000000"
export function observeWorkspaceAccessRevision(transport: WorkspaceAccessRevisionTransport, invalidate: () => void) {
  let active = true
  let current: string | null | undefined
  let generation = 0
  let unsubscribe: (() => void) | undefined
  let connecting = false
  let subscriptionGeneration = 0
  function hint(revision: string) {
    if (!active || current === revision) return
    generation++
    current = revision
    invalidate()
  }
  async function reconcile() {
    const ticket = ++generation
    const result = await transport.read().catch(() => null)
    if (!active || generation !== ticket) return
    // Before deployment, access-controlled reads still use their original server authorization.
    // Once a revision has been observed, loss of the RPC also withdraws cached results.
    if (result === undefined && current === undefined) return
    const revision = result ?? null
    const before = current
    current = revision
    if (revision === null) {
      subscriptionGeneration++
      unsubscribe?.()
      unsubscribe = undefined
      if (before !== null) invalidate()
      return
    }
    if ((before !== undefined && before !== revision) || (before === undefined && revision !== initialRevision)) invalidate()
    if (!unsubscribe && !connecting) {
      connecting = true
      try {
        const subscription = ++subscriptionGeneration
        unsubscribe = transport.subscribe(
          value => { if (subscription === subscriptionGeneration) hint(value) },
          () => { if (active && subscription === subscriptionGeneration) void reconcile() },
        )
      } catch {
        // The foreground metadata read remains available if the socket cannot open.
      } finally {
        connecting = false
      }
    }
  }
  void reconcile()
  return {
    reconcile,
    close() {
      active = false
      generation++
      unsubscribe?.()
      unsubscribe = undefined
    },
  }
}
