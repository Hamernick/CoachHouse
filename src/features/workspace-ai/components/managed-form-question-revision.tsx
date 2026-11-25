"use client"

import { useEffect, useState } from "react"
import { ParticleButton } from "@/components/ui/particle-ui"
import { applyManagedFormRevision, inspectManagedFormRevision } from "../managed-form-revision-actions"
import { usePlanFormCanvas } from "./research-board-drop"

export function ManagedFormQuestionRevision({ organizationId, canvasId, runId, question }: {
  organizationId: string; canvasId: string | null; runId: string; question: string
}) {
  const canvas = usePlanFormCanvas()
  const [review, setReview] = useState<Awaited<ReturnType<typeof inspectManagedFormRevision>>>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    void inspectManagedFormRevision({ organizationId, canvasId, runId }).then(result => {
      if (active) setReview(result)
    }).catch(() => { if (active) setError("Unable to open the saved form.") })
    return () => { active = false }
  }, [organizationId, canvasId, runId])
  const applied = review?.current === question
  async function apply() {
    if (!review?.revision || busy) return
    setBusy(true)
    try {
      const result = await applyManagedFormRevision({ organizationId, canvasId, runId, expectedRevision: review.revision })
      if (result.error) { setError(result.error); return }
      setReview({ ...review, current: question })
      setError("")
      await canvas?.refresh()
    } catch { setError("Reopen the form to confirm this change.") }
    finally { setBusy(false) }
  }
  return <section aria-label="Form revision" className="space-y-2 rounded-xl border bg-background p-3 text-sm">
    {review?.title && <strong>{review.title}</strong>}<p>{question}</p>
    <ParticleButton type="button" color="primary" disabled={!canvas?.editable || !review?.revision || busy || applied} onClick={() => void apply()}>
      {applied ? "Applied" : "Apply revision"}
    </ParticleButton>
    {(error || review?.error) && <p role="status">{error || review?.error}</p>}
  </section>
}
