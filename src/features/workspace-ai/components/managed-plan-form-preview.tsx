"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { z } from "zod"
import { useReactFlow } from "@xyflow/react"
import { ParticleButton, ParticleInput, ParticleSelect } from "@/components/ui/particle-ui"
import { createParticle, type ParticleGraph } from "@/features/workspace-particles"
import { placeParticleBesideChat } from "@/features/workspace-particles/client"
import { usePlanFormCanvas, useResearchBoardDrag } from "./research-board-drop"
import { attachManagedPlanForm } from "../managed-plan-form-actions"
import { managedPlanFormConfigSchema, parseManagedPlanFormPreview, type ManagedPlanFormConfig } from "../lib/managed-plan-form-preview"
import type { ResearchPlacement } from "../lib/research-placement"

function planDecisions(graph: ParticleGraph | null) {
  return graph?.particles.flatMap(objective => objective.type === "objective" && !objective.canvasHidden
    ? (objective.data.planning?.plans ?? []).flatMap(plan => plan.particleIds.flatMap(stepId => {
      const step = graph.particles.find(p => p.id === stepId && !p.canvasHidden)
      if (step?.type !== "decision") return []
      const edges = step.data.outcomes.flatMap(outcome => {
        const links = plan.links?.filter(link => link.source === stepId && link.outcome === outcome.id)
        const target = links?.length === 1 && graph.particles.find(p => p.id === links[0].target && !p.canvasHidden && plan.particleIds.includes(p.id))
        return target ? [{ outcome: outcome.id, label: outcome.label, nextStepId: target.id, title: target.title }] : []
      })
      return new Set(edges.map(edge => edge.nextStepId)).size < 2 ? [] : [{
        key: [objective.id,plan.id,stepId].join("/"), objectiveId: objective.id, planId: plan.id, stepId,
        title: [objective.title,plan.title,step.title].join(" / "), edges,
      }]
    })) : []) ?? []
}

const attemptSchema = z.strictObject({
  payload: z.string(), operationId: z.uuid(), layout: z.strictObject({ position: z.strictObject({ x:z.number(), y:z.number() }), positionMode:z.enum(["manual","managed"]),locked:z.literal(false) }),
})
const previewStateSchema = z.strictObject({
  draft: managedPlanFormConfigSchema, step: z.string().max(120), routes:z.array(z.string().max(48)).max(6), attempt:attemptSchema.nullable(),
})
type Props = { runId: string; organizationId: string; canvasId: string | null; summary: string }
export function ManagedPlanFormPreview(props: Props) {
  const generated = parseManagedPlanFormPreview(props.summary)
  const canvas = usePlanFormCanvas()
  if (!generated) return null
  if (!canvas) return <section aria-label={generated.title} className="space-y-1 rounded-xl border bg-background p-3 text-sm">
    <strong>{generated.title}</strong><p>{generated.question}</p>
    <ul className="list-inside list-disc">{generated.options.map(option => <li key={option}>{option}</li>)}</ul>
  </section>
  return <FormPreview key={[canvas.actorId,props.organizationId,props.canvasId,props.runId].join("/")}
    {...props} generated={generated} canvas={canvas} />
}

function FormPreview({ runId, organizationId, canvasId, generated, canvas }: Props & {
  generated: ManagedPlanFormConfig; canvas: NonNullable<ReturnType<typeof usePlanFormCanvas>>
}) {
  const flow = useReactFlow()
  const key = ["ch:plan-form", canvas.actorId, organizationId, canvasId ?? "default", runId].join(":")
  const [draft, update] = useState<ManagedPlanFormConfig>(generated)
  const [ready, setReady] = useState(false)
  const choices = useMemo(() => planDecisions(canvas.graph), [canvas.graph])
  const [step, setStep] = useState("")
  const selected = choices.find(item => item.key === step)
  const [routeKeys, setRoutes] = useState<string[]>([])
  const [editing, setEditing] = useState(false)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const [message, setMessage] = useState("")
  const [confirmed, setConfirmed] = useState("")
  const attempt = useRef<z.infer<typeof attemptSchema> | null>(null)
  useEffect(() => {
    try {
      const restored = previewStateSchema.safeParse(JSON.parse(sessionStorage.getItem(key) ?? "null"))
      if (restored.success) {
        update(restored.data.draft); setStep(restored.data.step); setRoutes(restored.data.routes); attempt.current = restored.data.attempt
      }
    } catch { /* This browser may not retain tab-scoped drafts. */ }
    setReady(true)
  }, [key])
  const persist = () => {
    try { sessionStorage.setItem(key, JSON.stringify({draft, step, routes:routeKeys, attempt:attempt.current})) }
    catch { /* The canonical writer also enforces one binding per step. */ }
  }
  useEffect(() => {
    if (ready) {
      try { sessionStorage.setItem(key, JSON.stringify({ draft, step, routes:routeKeys, attempt:attempt.current })) } catch { /* Storage is optional. */ }
    }
  }, [ready, key, draft, step, routeKeys])
  const parsed = managedPlanFormConfigSchema.safeParse(draft)
  const routes = draft.options.flatMap((answer,index) => {
    const edge = selected?.edges.find(item => item.outcome === routeKeys[index])
    return edge ? [{ answer, outcome: edge.outcome, nextStepId: edge.nextStepId }] : []
  })
  const valid = Boolean(ready && canvas.owner && selected && parsed.success && routes.length === draft.options.length && new Set(routes.map(r => r.nextStepId)).size >= 2)
  const place = async (position?: ResearchPlacement) => {
    if (!valid || !selected || !canvas.graph || !parsed.success || busy.current || confirmed === step) return
    const { objectiveId, planId, stepId } = selected
    const payload = JSON.stringify([selected.key, parsed.data, routes])
    busy.current = true
    setPending(true)
    try {
      if (attempt.current?.payload !== payload) {
        const placeholder = createParticle("activity", { id: runId, workspaceId: organizationId, title: parsed.data.title, now: new Date().toISOString() })
        attempt.current = { payload, operationId: crypto.randomUUID(), layout: {
          position: position ?? placeParticleBesideChat(flow, canvas.graph, placeholder), positionMode: position ? "manual" : "managed", locked: false,
        } }
      }
      persist()
      const { operationId, layout } = attempt.current
      const result = await attachManagedPlanForm({ runId, organizationId, canvasId, objectiveId, planId, stepId, config: parsed.data, routes, layout, operationId })
      if ("error" in result) { setMessage(result.error); return }
      const refreshed = await canvas.refresh()
      setConfirmed(step)
      setMessage(refreshed ? "Added to plan." : "Form saved to the plan. Reload the canvas to see it.")
      attempt.current = null
      persist()
    } catch { setMessage("Unable to confirm placement. Retry this draft.") }
    finally { busy.current = false; setPending(false) }
  }
  const drag = useResearchBoardDrag(place, !valid || pending || confirmed === step || editing)
  return <section aria-label={draft.title} className="nodrag nopan space-y-2 rounded-xl border bg-background p-3 text-sm" {...drag}>
    <div className="flex items-center justify-between gap-2">
      <strong className="min-w-0 break-words">{draft.title}</strong>
      <ParticleButton color="secondary" type="button" disabled={pending} size="sm" variant="ghost" onClick={() => setEditing(!editing)}>{editing ? "Done" : "Edit"}</ParticleButton>
    </div>
    {editing ? <fieldset disabled={pending} className="space-y-2">
      <label>Form title<ParticleInput value={draft.title} maxLength={40} onChange={e => update({ ...draft, title: e.target.value })} /></label>
      <label>Question<ParticleInput value={draft.question} maxLength={100} onChange={e => update({ ...draft, question: e.target.value })} /></label>
      {draft.options.map((answer, i) => <label key={i}>Answer {i+1}<ParticleInput value={answer} maxLength={60} onChange={e => update({ ...draft, options: draft.options.map((v,j) => i===j ? e.target.value : v) })} /></label>)}
    </fieldset> : <div><p>{draft.question}</p><ul className="list-inside list-disc">{draft.options.map((item,i) => <li key={i}>{item}</li>)}</ul></div>}
    {canvas.owner && <fieldset className="space-y-2" disabled={pending}>
      <label>Plan step<ParticleSelect aria-label="Plan step" value={step} onChange={e => {setStep(e.target.value);setRoutes([]);setMessage("")}}>
        <option value="">Choose a decision step</option>{choices.map(item => <option key={item.key} value={item.key}>{item.title}</option>)}
      </ParticleSelect></label>
      {!choices.length && <p>Connect a decision to two next steps in a plan to attach this form.</p>}
      {selected && draft.options.map((answer,i) => <label key={i}>Next step for {answer}
        <ParticleSelect aria-label={`Next step for ${answer}`} value={routeKeys[i] ?? ""} onChange={e => { const keys = [...routeKeys]; keys[i] = e.target.value; setRoutes(keys) }}>
          <option value="">Choose a route</option>{selected.edges.map(edge => <option key={edge.outcome} value={edge.outcome}>{edge.label} — {edge.title}</option>)}
        </ParticleSelect></label>)}
      <ParticleButton type="button" color="primary" disabled={!valid || confirmed === step} onClick={() => void place()}>Add to plan</ParticleButton>
    </fieldset>}
    <p role="status">{message}</p>
  </section>
}
