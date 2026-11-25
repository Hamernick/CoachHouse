"use client"

import { useEffect, useState } from "react"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import FileCheckIcon from "lucide-react/dist/esm/icons/file-check"
import { ReplyAction, ReplyActions } from "./reply-actions"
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
  return <><section aria-label="Form revision" className="space-y-2 rounded-xl border bg-background p-3 text-sm">
    {review?.title && <strong>{review.title}</strong>}<p>{question}</p>
    {(error || review?.error) && <p role="status">{error || review?.error}</p>}
  </section>
  <ReplyActions text={[review?.title, question].filter(Boolean).join("\n")}>
    <ReplyAction label={applied ? "Applied" : "Apply revision"} disabled={!canvas?.editable || !review?.revision || busy || applied} onClick={() => void apply()}>
      {applied ? <CheckIcon aria-hidden /> : <FileCheckIcon aria-hidden />}
    </ReplyAction>
  </ReplyActions></>
}
