import { createSupabaseBrowserClient } from "@/lib/supabase/client"
import { isWorkspaceAccessUuid, observeWorkspaceAccessRevision, parseWorkspaceAccessRevision } from "./access-revision"

const watched = new Map<string, { users: number; close: () => void }>()

/** One content-free metadata read per minute per visible organization and browser tab. */
export function watchWorkspaceAccessRevision(orgId: string, invalidate: () => void) {
  if (!isWorkspaceAccessUuid(orgId)) return () => {}
  let entry = watched.get(orgId)
  if (!entry) {
    const client = createSupabaseBrowserClient()
    const observer = observeWorkspaceAccessRevision({
      async read() {
        const { data, error } = await client.rpc("read_workspace_access_revision", { p_org: orgId })
          .abortSignal(AbortSignal.timeout(10000))
        return parseWorkspaceAccessRevision(data, error)
      },
      subscribe(hint, reconcile) {
        const channel = client.channel("workspace-access-" + orgId + "-" + crypto.randomUUID())
        const filter = { schema: "public", table: "workspace_access_revisions", filter: "org_id=eq." + orgId }
        function changed(event: { new: Record<string, unknown> }) {
          if (event.new.org_id === orgId && isWorkspaceAccessUuid(event.new.revision)) hint(event.new.revision)
        }
        channel.on("postgres_changes", { ...filter, event: "INSERT" }, changed)
          .on("postgres_changes", { ...filter, event: "UPDATE" }, changed)
          .subscribe(status => {
            if (status === "SUBSCRIBED") reconcile()
          })
        return () => { void client.removeChannel(channel) }
      },
    }, invalidate)
    const refresh = () => { if (document.visibilityState === "visible") void observer.reconcile() }
    const timer = setInterval(refresh, 60000)
    window.addEventListener("online", refresh)
    document.addEventListener("visibilitychange", refresh)
    entry = { users: 0, close() {
      clearInterval(timer)
      window.removeEventListener("online", refresh)
      document.removeEventListener("visibilitychange", refresh)
      observer.close()
    } }
    watched.set(orgId, entry)
  }
  entry.users++
  return () => {
    if (--entry.users === 0) { entry.close(); watched.delete(orgId) }
  }
}
