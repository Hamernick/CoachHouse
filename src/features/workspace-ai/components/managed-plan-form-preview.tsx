"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ReplyAction, ReplyActions } from "./reply-actions"
import SaveIcon from "lucide-react/dist/esm/icons/save"
import SquarePlusIcon from "lucide-react/dist/esm/icons/square-plus"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import { z } from "zod"
import { useReactFlow } from "@xyflow/react"
import { ParticleButton, ParticleInput, ParticleSelect } from "@/components/ui/particle-ui"
import { createParticle, type ParticleGraph } from "@/features/workspace-particles"
import { placeParticleBesideChat } from "@/features/workspace-particles/client"
import { usePlanFormCanvas, useResearchBoardDrag } from "./research-board-drop"
import { attachManagedPlanForm, readManagedPlanForm, saveManagedPlanForm } from "../managed-plan-form-actions"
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
  draft: managedPlanFormConfigSchema, baseRevision: z.string().nullable().optional(), step: z.string().max(120), routes:z.array(z.string().max(48)).max(6), attempt:attemptSchema.nullable(),
})
function formText(form: ManagedPlanFormConfig) {
  return [form.title, form.question, ...form.options].join("\n")
}

type Props = { runId: string; organizationId: string; canvasId: string | null; summary: string }
export function ManagedPlanFormPreview(props: Props) {
  const generated = useMemo(() => parseManagedPlanFormPreview(props.summary), [props.summary])
  const canvas = usePlanFormCanvas()
  if (!generated) return null
  if (!canvas?.editable) return <><section aria-label={generated.title} className="space-y-1 rounded-xl border bg-background p-3 text-sm">
    <strong>{generated.title}</strong><p>{generated.question}</p>
    <ul className="list-inside list-disc">{generated.options.map(option => <li key={option}>{option}</li>)}</ul>
  </section><ReplyActions text={formText(generated)} /></>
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
  const choices = useMemo(() => canvas.owner ? planDecisions(canvas.graph) : [], [canvas.owner, canvas.graph])
  const [step, setStep] = useState("")
  const selected = choices.find(item => item.key === step)
  const [routeKeys, setRoutes] = useState<string[]>([])
  const [editing, setEditing] = useState(false)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const [message, setMessage] = useState("")
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const [source, setSource] = useState<{ formId: string; revision: string; config: ManagedPlanFormConfig } | null>(null)
  const attempt = useRef<z.infer<typeof attemptSchema> | null>(null)
  const scope = useMemo(() => ({ organizationId, canvasId, runId }), [organizationId, canvasId, runId])

  useEffect(() => {
    let active = true
    setReady(false)
    const reopen = async () => {
      const result = await readManagedPlanForm(scope)
      if (!active) return
      if ("error" in result) { setMessage(result.error); return }
      const current = result.saved
      let content = current?.config ?? generated
      try {
        const restored = previewStateSchema.safeParse(JSON.parse(sessionStorage.getItem(key) ?? "null"))
        if (restored.success) {
          const cached = restored.data
          const sameRevision = (cached.baseRevision ?? null) === (current?.revision ?? null)
          const sameContent = JSON.stringify(cached.draft) === JSON.stringify(content)
          if (sameRevision || sameContent) {
            content = cached.draft
            setStep(cached.step)
            setRoutes(cached.routes)
            attempt.current = cached.attempt
          }
        }
      } catch { /* The canonical form is available without browser storage. */ }
      setSource(current)
      update(content)
      setReady(true)
      setMessage("")
    }
    void reopen().catch(() => { if (active) setMessage("Unable to load the current form.") })
    return () => { active = false }
  }, [key, scope, generated])

  const baseRevision = source?.revision ?? null
  const persist = useCallback((placement: typeof attempt.current) => {
    try { sessionStorage.setItem(key, JSON.stringify({ draft, baseRevision, step, routes: routeKeys, attempt: placement })) }
    catch { /* The server also rejects duplicate placements. */ }
  }, [key, draft, baseRevision, step, routeKeys])
  useEffect(() => {
    if (ready) persist(attempt.current)
  }, [ready, persist])
  const parsed = managedPlanFormConfigSchema.safeParse(draft)
  const saved = Boolean(parsed.success && source && JSON.stringify(source.config) === JSON.stringify(parsed.data))
  const sourcePlacements = source && canvas.graph?.particles.flatMap(particle => {
    const widget = particle.type === "activity" ? particle.data.widget : undefined
    return widget?.kind === "form" && widget.source?.id === source.formId ? [widget] : []
  })
  const save = async () => {
    if (!ready || !canvas.editable || !parsed.success || busy.current || saved) return
    busy.current = true
    setPending(true)
    setMessage("")
    try {
      const result = await saveManagedPlanForm({ ...scope, config: parsed.data, expectedRevision: baseRevision })
      if ("error" in result) { setMessage(result.error); return }
      setSource(result.saved)
      update(result.saved.config)
      setEditing(false)
      if (sourcePlacements?.length && !await canvas.refresh().catch(() => false)) {
        setMessage("Form saved. Reopen the canvas to see the update.")
      }
    } catch { setMessage("Could not confirm the form was saved.") }
    finally { busy.current = false; setPending(false) }
  }
  const routes = draft.options.flatMap((answer,index) => {
    const edge = selected?.edges.find(item => item.outcome === routeKeys[index])
    return edge ? [{ answer, outcome: edge.outcome, nextStepId: edge.nextStepId }] : []
  })
  const destination = selected?.key ?? "canvas"
  const valid = Boolean(ready && canvas.editable && canvas.graph && parsed.success && (selected
    ? routes.length === draft.options.length && new Set(routes.map(r => r.nextStepId)).size >= 2
    : canvas.placeManagedForm))
  const hasPlacement = sourcePlacements?.some(widget => {
    const binding = widget.planStep
    return selected
      ? binding?.objectiveId === selected.objectiveId && binding.planId === selected.planId && binding.stepId === selected.stepId
      : !binding
  })
  const payload = JSON.stringify([destination, parsed.success ? parsed.data : null, routes])
  const recoveringPlacement = attempt.current?.payload === payload
  const placed = confirmed === destination || Boolean(hasPlacement && !recoveringPlacement)
  useEffect(() => {
    if (confirmed === destination && hasPlacement) setConfirmed(null)
  }, [confirmed, destination, hasPlacement])
  const place = async (position?: ResearchPlacement) => {
    if (!valid || !canvas.graph || !parsed.success || busy.current || placed) return
    busy.current = true
    setPending(true)
    try {
      if (attempt.current?.payload !== payload) {
        const placeholder = createParticle("activity", { id: runId, workspaceId: organizationId, title: parsed.data.title, now: new Date().toISOString() })
        attempt.current = { payload, operationId: crypto.randomUUID(), layout: {
          position: position ?? placeParticleBesideChat(flow, canvas.graph, placeholder), positionMode: position ? "manual" : "managed", locked: false,
        } }
      }
      persist(attempt.current)
      if (source && !saved) {
        const result = await saveManagedPlanForm({ ...scope, config: parsed.data, expectedRevision: source.revision })
        if ("error" in result) { setMessage(result.error); return }
        setSource(result.saved)
      }
      const { operationId, layout } = attempt.current
      const input = { ...scope, config: parsed.data, layout, operationId }
      const result = selected
        ? await attachManagedPlanForm({ ...input, objectiveId: selected.objectiveId, planId: selected.planId, stepId: selected.stepId, routes })
        : await canvas.placeManagedForm?.(input)
      if (!result) return
      if ("error" in result) { setMessage(result.error); return }
      setConfirmed(destination)
      setEditing(false)
      const [current, refreshed] = await Promise.all([
        readManagedPlanForm(scope).catch(() => null),
        canvas.refresh().catch(() => false),
      ])
      if (current && "saved" in current && current.saved) {
        setSource(current.saved)
        update(current.saved.config)
      }
      setMessage(refreshed ? (selected ? "Added to plan." : "Added to canvas.") : "Form added. Reopen the canvas to see it.")
      attempt.current = null
      persist(null)
    } catch { setMessage("Unable to confirm placement. Retry this draft.") }
    finally { busy.current = false; setPending(false) }
  }
  const placementLabel = selected ? { action: "Add to plan", completed: "Added to plan" } : { action: "Add to canvas", completed: "Added to canvas" }
  const drag = useResearchBoardDrag(place, !valid || pending || placed || editing)
  return <><section aria-label={draft.title} className="nodrag nopan space-y-2 rounded-xl border bg-background p-3 text-sm" {...drag}>
    <div className="flex items-center justify-between gap-2">
      <strong className="min-w-0 break-words">{draft.title}</strong>
      <ParticleButton color="secondary" type="button" disabled={!ready || pending} size="sm" variant="ghost" onClick={() => setEditing(!editing)}>{editing ? "Done" : "Edit"}</ParticleButton>
    </div>
    {editing ? <fieldset disabled={pending} className="space-y-2">
      <label>Form title<ParticleInput value={draft.title} maxLength={40} onChange={e => update({ ...draft, title: e.target.value })} /></label>
      <label>Question<ParticleInput value={draft.question} maxLength={100} onChange={e => update({ ...draft, question: e.target.value })} /></label>
      {draft.options.map((answer, i) => <label key={i}>Answer {i+1}<ParticleInput value={answer} maxLength={60} onChange={e => update({ ...draft, options: draft.options.map((v,j) => i===j ? e.target.value : v) })} /></label>)}
    </fieldset> : <div><p>{draft.question}</p><ul className="list-inside list-disc">{draft.options.map((item,i) => <li key={i}>{item}</li>)}</ul></div>}
    {choices.length > 0 && <fieldset className="space-y-2" disabled={!ready || pending}>
      <label>Plan step<ParticleSelect aria-label="Plan step" value={step} onChange={e => {setStep(e.target.value);setRoutes([]);setMessage("")}}>
        <option value="">Canvas only</option>{choices.map(item => <option key={item.key} value={item.key}>{item.title}</option>)}
      </ParticleSelect></label>
      {selected && draft.options.map((answer,i) => <label key={i}>Next step for {answer}
        <ParticleSelect aria-label={`Next step for ${answer}`} value={routeKeys[i] ?? ""} onChange={e => { const keys = [...routeKeys]; keys[i] = e.target.value; setRoutes(keys) }}>
          <option value="">Choose a route</option>{selected.edges.map(edge => <option key={edge.outcome} value={edge.outcome}>{edge.label} — {edge.title}</option>)}
        </ParticleSelect></label>)}
    </fieldset>}
    {message && <p role="status">{message}</p>}
  </section>
  <ReplyActions text={formText(draft)}>
    <ReplyAction label={saved ? "Saved" : "Save"} disabled={!ready || !parsed.success || pending || saved} onClick={() => void save()}>
      {saved ? <CheckIcon aria-hidden /> : <SaveIcon aria-hidden />}
    </ReplyAction>
    {(selected || canvas.placeManagedForm) && <ReplyAction label={placed ? placementLabel.completed : placementLabel.action}
      disabled={!valid || pending || placed} onClick={() => void place()}>
      {placed ? <CheckIcon aria-hidden /> : <SquarePlusIcon aria-hidden />}
    </ReplyAction>}
  </ReplyActions></>
}
