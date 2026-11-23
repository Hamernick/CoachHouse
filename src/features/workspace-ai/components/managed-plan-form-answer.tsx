"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { ParticleButton, ParticleSelect } from "@/components/ui/particle-ui"
import { accessManagedPlanFormStep } from "../managed-plan-form-actions"
import type { PlanFormAddress, PlanFormExecution } from "../lib/managed-plan-form-step"

export function ManagedPlanFormAnswer({ address, title, question, options, sourceRevision, stepTitle, onSaved, onFocus }: {
  address: PlanFormAddress; title: string; question: string; options: string[]; sourceRevision: string
  stepTitle: (id: string) => string | undefined
  onSaved: (placementId: string, execution: PlanFormExecution | null) => void
  onFocus: (id: string) => void
}) {
  const stableAddress = JSON.stringify(address)
  const command = useMemo(() => JSON.parse(stableAddress) as PlanFormAddress, [stableAddress])
  const [saved, setSaved] = useState<PlanFormExecution | null>(null)
  const [answer, setAnswer] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const epoch = useRef(0)
  const attempt = useRef<{ answer: string; revision: number; operationId: string } | null>(null)
  useEffect(() => {
    const id = ++epoch.current
    setLoading(true); setError(""); setSaved(null); setAnswer("")
    onSaved(command.placementId, null)
    void accessManagedPlanFormStep({ ...command, action: "read" }).then(result => {
      if (epoch.current !== id) return
      if ("error" in result || result.execution.sourceRevision !== sourceRevision) {
        setError("error" in result ? result.error : "Form changed. Reload the canvas.")
        return
      }
      const { execution } = result
      setSaved(execution); setAnswer(execution.answer ?? ""); onSaved(command.placementId, execution)
    }).catch(() => { if (epoch.current === id) setError("Unable to read this answer.") })
      .finally(() => { if (epoch.current === id) setLoading(false) })
    return () => { epoch.current = id + 1 }
  }, [command, reload, sourceRevision, onSaved])
  const save = async () => {
    if (!saved || loading || !options.includes(answer)) return
    const id = epoch.current
    setLoading(true); setError("")
    if (attempt.current?.revision !== saved.revision || attempt.current.answer !== answer)
      attempt.current = { answer, revision: saved.revision, operationId: crypto.randomUUID() }
    try {
      const result = await accessManagedPlanFormStep({ ...command, action: "answer", expectedSourceRevision: sourceRevision, ...attempt.current })
      if (id !== epoch.current) return
      if ("error" in result) { setError(result.error); return }
      const { execution } = result
      setSaved(execution); setAnswer(execution.answer ?? ""); onSaved(command.placementId, execution)
      if (execution.nextStepId) onFocus(execution.nextStepId)
      attempt.current = null
    } catch { if (id === epoch.current) setError("Unable to confirm. Retry this answer.") }
    finally { if (id === epoch.current) setLoading(false) }
  }
  return <section className="nodrag nopan mx-2 mb-2 space-y-1 rounded-xl border p-2 text-sm" aria-label={title}>
    <strong>{title}</strong>
    <label>{question}<ParticleSelect aria-label={question} value={answer} disabled={loading || !saved} onChange={e => setAnswer(e.target.value)}>
      <option value="">Choose an answer</option>{options.map(value => <option key={value}>{value}</option>)}
    </ParticleSelect></label>
    <ParticleButton color="primary" size="sm" type="button" disabled={loading || !saved || !answer || answer === saved.answer} onClick={() => void save()}>Save answer</ParticleButton>
    {saved?.nextStepId && <p role="status">Next step <ParticleButton color="secondary" size="sm" variant="ghost" type="button" onClick={() => onFocus(saved.nextStepId!)}>{stepTitle(saved.nextStepId) ?? "Open step"}</ParticleButton></p>}
    {error && <div role="alert">{error} <ParticleButton color="secondary" type="button" size="sm" variant="ghost" onClick={() => setReload(i => i+1)}>Reload answer</ParticleButton></div>}
  </section>
}
