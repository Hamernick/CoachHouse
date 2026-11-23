"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { WorkspacePageLoading } from "@/components/workspace/workspace-page-loading"
import { subscribeWorkspaceAccessChanged } from "@/lib/workspace/access-events"
import { revalidateWorkspaceCanvasAccess } from "../canvas-access-actions"
import { useWorkspaceManagement } from "./workspace-management-context"

import { CanvasSourceContext } from "@/components/workspace/workspace-canvas-source-context"
import { emptyCanvasSourceReferences, mergeCanvasSourceReferences, type CanvasSourceReferences } from "@/lib/workspace/canvas-source-references"

type Scope = { orgId: string; canvasId: string | null; viewerId: string; role: string; canEdit: boolean }

export function WorkspaceCanvasAccessBoundary({ children, initialSources, ...scope }: Scope & { children: ReactNode; initialSources?: CanvasSourceReferences }) {
  // New scope gets a new admission session; an old response cannot reveal it.
  return <CanvasAccessSession key={JSON.stringify(scope)} {...scope} initialSources={initialSources}>{children}</CanvasAccessSession>
}

function CanvasAccessSession({ children, orgId, canvasId, viewerId, role, canEdit, initialSources }: Scope & { children: ReactNode; initialSources?: CanvasSourceReferences }) {
  const [state, setState] = useState<"checking" | "ready" | "recovering" | "retired">("checking")
  const management = useWorkspaceManagement()
  const beginScope = management?.beginScope
  const setScope = management?.setScope
  const setAccessRequest = management?.setAccessRequest
  const sources = useRef(initialSources ?? emptyCanvasSourceReferences())
  const recheck = useRef<(() => void) | null>(null)
  const register = useCallback((next: CanvasSourceReferences, reopen = false) => {
    const merged = mergeCanvasSourceReferences(sources.current, next)
    if (merged === sources.current && !reopen) return
    sources.current = merged
    recheck.current?.()
  }, [])
  const retry = useRef<(() => void) | null>(null)
  const recovery = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    beginScope?.(orgId, canvasId, viewerId)
    setAccessRequest?.(null)
  }, [orgId, canvasId, viewerId, beginScope, setAccessRequest])
  useEffect(() => {
    let active = true, retired = false, inFlight = false, epoch = 0
    let admitted = false, failures = 0
    let timeout: ReturnType<typeof setTimeout> | undefined
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    const suspend = () => {
      setScope?.(null)
      setAccessRequest?.(null)
      setState("recovering")
    }
    const check = (supersede = false) => {
      if (!active || retired || (inFlight && !supersede)) return
      clearTimeout(retryTimer)
      if (document.visibilityState === "hidden" || !navigator.onLine) return
      const version = ++epoch
      clearTimeout(timeout)
      inFlight = true
      const finish = (result: Awaited<ReturnType<typeof revalidateWorkspaceCanvasAccess>>, transportFailed = false) => {
        if (!active || version !== epoch || retired) return
        clearTimeout(timeout)
        inFlight = false
        epoch++
        if (transportFailed || (!result.allowed && "retryable" in result && result.retryable)) {
          suspend()
          failures++
          // Bound automatic retries. Focus, reconnect and Retry can resume later.
          if (failures <= 3) retryTimer = setTimeout(() => check(), 1000 * 2 ** (failures - 1))
          return
        }
        if (!result.allowed || result.viewerId !== viewerId || result.role !== role || result.canEdit !== canEdit) {
          retired = true
          setScope?.(null)
          setAccessRequest?.(null)
          setState("retired")
        } else {
          admitted = true
          failures = 0
          setState("ready")
        }
      }
      timeout = setTimeout(() => finish({ allowed: false }, true), admitted ? 15000 : 45000)
      void revalidateWorkspaceCanvasAccess({ orgId, canvasId, sources: sources.current }).then(finish, () => finish({ allowed: false }, true))
    }
    const focus = () => check()
    const invalidate = () => check(true)
    const pause = () => {
      epoch++
      inFlight = false
      clearTimeout(timeout)
      clearTimeout(retryTimer)
    }
    const offline = () => { pause(); if (!retired) suspend() }
    const visibility = () => {
      if (document.visibilityState === "hidden") pause()
      else check()
    }
    recheck.current = invalidate
    retry.current = () => { failures = 0; check() }
    const unsubscribe = subscribeWorkspaceAccessChanged(orgId, invalidate)
    window.addEventListener("focus", focus)
    window.addEventListener("online", focus)
    window.addEventListener("offline", offline)
    window.addEventListener("pagehide", pause)
    window.addEventListener("pageshow", focus)
    document.addEventListener("visibilitychange", visibility)
    check()
    return () => {
      recheck.current = null
      retry.current = null
      active = false
      epoch++
      clearTimeout(timeout)
      clearTimeout(retryTimer)
      unsubscribe()
      window.removeEventListener("focus", focus)
      window.removeEventListener("online", focus)
      window.removeEventListener("offline", offline)
      window.removeEventListener("pagehide", pause)
      window.removeEventListener("pageshow", focus)
      document.removeEventListener("visibilitychange", visibility)
    }
  }, [orgId, canvasId, viewerId, role, canEdit, setScope, setAccessRequest])
  useEffect(() => { if (state === "retired") recovery.current?.focus() }, [state])
  if (state === "retired") return <div className="flex flex-1 items-center justify-center">
    <p ref={recovery} role="status" tabIndex={-1} className="text-sm text-muted-foreground">Workspace unavailable. Refresh to check access again.</p>
  </div>
  return <>
    {state === "checking" && <WorkspacePageLoading embedded />}
    {state === "recovering" && <div role="status" className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
      Reconnecting to workspace…
      <Button variant="link" size="sm" onClick={() => retry.current?.()}>Retry</Button>
    </div>}
    {state === "ready" && <CanvasSourceContext.Provider value={register}>{children}</CanvasSourceContext.Provider>}
  </>
}
