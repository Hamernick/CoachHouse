import { expect, it, vi } from "vitest"
import { observeWorkspaceAccessRevision, parseWorkspaceAccessRevision } from "@/lib/workspace/access-revision"

it("preserves ordinary history before migration and begins enforcing membership when the RPC appears", async () => {
  const missing = {code: "PGRST202", message: "Could not find the function public.read_workspace_access_revision(p_org) in the schema cache"}
  const revoked = {code: "42501", message: "Workspace unavailable"}
  const initial = "00000000-0000-0000-0000-000000000000"
  const read = vi.fn(async () => parseWorkspaceAccessRevision(null, missing))
  const close = vi.fn(), invalidate = vi.fn(), subscribe = vi.fn(() => close)
  const observer = observeWorkspaceAccessRevision({read, subscribe}, invalidate)
  await observer.reconcile()
  await observer.reconcile()
  expect(invalidate).not.toHaveBeenCalled()
  expect(subscribe).not.toHaveBeenCalled()
  read.mockResolvedValue(parseWorkspaceAccessRevision(initial, null))
  await observer.reconcile()
  expect(subscribe).toHaveBeenCalledOnce()
  expect(invalidate).not.toHaveBeenCalled()
  read.mockResolvedValue(parseWorkspaceAccessRevision(null, revoked))
  await observer.reconcile()
  expect(close).toHaveBeenCalledOnce()
  expect(invalidate).toHaveBeenCalledOnce()
  observer.close()
})

it("retires a suppressed membership subscription and ignores a late event from its previous authority", async () => {
  const close = vi.fn(), invalidate = vi.fn()
  const read = vi.fn<() => Promise<string | null>>().mockResolvedValue("00000000-0000-0000-0000-000000000000")
  let queued: ((revision: string) => void) | undefined
  const subscribe = vi.fn((change: (revision: string) => void) => { queued = change; return close })
  const observer = observeWorkspaceAccessRevision({read, subscribe}, invalidate)
  await vi.waitFor(() => expect(subscribe).toHaveBeenCalledOnce())
  read.mockResolvedValue(null)
  await observer.reconcile()
  expect(close).toHaveBeenCalledOnce()
  expect(invalidate).toHaveBeenCalledOnce()
  queued?.("withdrawn")
  await observer.reconcile()
  expect(invalidate).toHaveBeenCalledOnce()
  read.mockResolvedValue("restored")
  await observer.reconcile()
  expect(invalidate).toHaveBeenCalledTimes(2)
  expect(subscribe).toHaveBeenCalledTimes(2)
  observer.close()
})
