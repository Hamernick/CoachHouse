"use client"

import { useEffect, useRef } from "react"
import { recordPublicPageView } from "../view-actions"

export function PublicPageVisit({ organizationSlug, linkId }: { organizationSlug: string; linkId: string }) {
  const lastVisit = useRef<string | null>(null)

  useEffect(() => {
    function recordWhenVisible() {
      if (document.visibilityState !== "visible" || lastVisit.current === linkId) return
      lastVisit.current = linkId
      // Counting is best effort. The public content stays usable if it fails.
      void recordPublicPageView({ organizationSlug, linkId }).catch(() => {})
    }
    recordWhenVisible()
    document.addEventListener("visibilitychange", recordWhenVisible)
    return () => document.removeEventListener("visibilitychange", recordWhenVisible)
  }, [organizationSlug, linkId])

  return null
}
