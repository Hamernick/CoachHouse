"use client"

import { useEffect, useState } from "react"

export function usePublicLinkDeadline(expiry?: string | null) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!expiry) return
    const deadline = Date.parse(expiry)
    let timer: ReturnType<typeof setTimeout>
    function refresh() {
      const current = Date.now()
      setNow(current)
      if (deadline > current) timer = setTimeout(refresh, Math.min(deadline - current, 2_147_483_647))
    }
    refresh()
    return () => clearTimeout(timer)
  }, [expiry])
  return {
    expired: Boolean(expiry && Date.parse(expiry) <= now),
    formatted: expiry ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(expiry)) : null,
  }
}
