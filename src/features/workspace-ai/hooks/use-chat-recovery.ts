"use client"

import { useEffect, useEffectEvent } from "react"

/** Read existing receipts while the chat is visible. Never submit or cancel a turn. */
export function useChatRecovery(enabled: boolean, read: () => Promise<unknown>) {
  const latest = useEffectEvent(read)
  useEffect(() => {
    if (!enabled) return
    let stopped = false, reading = false, delay = 2000
    let timer: ReturnType<typeof setTimeout>
    function schedule() {
      clearTimeout(timer)
      if (!stopped && !reading && document.visibilityState === "visible" && navigator.onLine) {
        timer = setTimeout(refresh, delay)
      }
    }
    async function refresh() {
      reading = true
      try { await latest() } catch { /* A transient read failure keeps the same receipt. */ }
      finally { reading = false; delay = Math.min(delay * 2, 30000); schedule() }
    }
    function resume() { delay = 2000; schedule() }
    schedule()
    document.addEventListener("visibilitychange", resume)
    window.addEventListener("online", resume)
    window.addEventListener("offline", resume)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", resume)
      window.removeEventListener("online", resume)
      window.removeEventListener("offline", resume)
    }
  }, [enabled])
}
