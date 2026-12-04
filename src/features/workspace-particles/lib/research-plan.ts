import { canvasDefaultPreset } from "@/lib/workspace-canvas/particle-presets"
import { planItemParticleKind } from "./plan-particle"
import { proposalFormEditOperations } from "./particle-plan-form-edits"
import { createParticle, particleRegistry } from "./particle-registry"
import type { Particle, ParticleGraph, ParticleOperation, ParticlePosition } from "../types"
import { planFromProposal, particlePlanProposalSchema } from "./particle-plan-schema"
import { bindResearch, researchViewBinding } from "@/features/workspace-ai"
import { validateParticleGraph } from "./graph-validation"
import type { ResearchResult } from "@/features/workspace-ai/client"
import { particleCreationPosition } from "./particle-creation-placement"

/** A self-contained draft only creates records. Its reviewed content stays pinned
 * while placement uses today's canvas; the server rechecks the prompt context
 * and takes an exact graph revision for the subsequent write. */
function createsIndependentPlan(result: ResearchResult) {
  const dependencies = result.dependencies
  if (result.responseKind !== "proposal" || !dependencies || result.sources.length || result.removeReferences?.length || result.formEdits?.length || result.noteEdits?.length)
    return false
  const hasOnlyPromptContext = Object.entries(dependencies).every(([key, value]) =>
    key === "contextFingerprint" || key === "version" || (Array.isArray(value) && value.length === 0))
  return hasOnlyPromptContext && result.items.length > 0 && result.items.every(item =>
    !item.referenceId && !item.evidenceIds.length && (item.kind === "note" || item.kind === "form" ||
      (item.kind === "data_view" && result.outputBindings?.some(binding =>
        binding.itemKey === item.key && binding.budgetRows && !binding.existingSource && item.dataView?.kind === "table" && item.dataView.sourceViewId === binding.viewId))))
}

/** One revision-checked pending proposal; accepted work stays untouched until owner review. */
export function researchPlanOperations(graph:ParticleGraph,result:ResearchResult,actorId:string,now:string,uuid:()=>string, placement?: ParticlePosition):ParticleOperation[] {
  if (result.responseKind === "answer" || result.responseKind === "clarify") throw new Error("Chat replies cannot create board operations.")
  if (result.target.mode === "new_objective") {
    if (graph.workspaceId !== result.target.organizationId) throw new Error("Workspace unavailable.")
    // The durable origin survives expired graph receipts and reviewed proposals.
    if (graph.particles.some(p => p.type === "objective" &&
      [...(p.data.planning?.plans ?? []), ...(p.data.planning?.proposals ?? [])].some(plan => plan.researchRunId === result.runId))) return []
    if (graph.revision !== result.target.revision && (graph.revision < result.target.revision || !createsIndependentPlan(result)))
      throw new Error("Workspace changed. Research again before adding this proposal.")
    const objective = createParticle("objective", { id: uuid(), workspaceId: graph.workspaceId, title: result.title, now })
    objective.description = result.summary
    objective.position = particleCreationPosition(graph, objective, undefined, [], placement)
    objective.positionMode = placement ? "manual" : "managed"
    // In-memory validation only. The canonical writer commits this objective and
    // every proposed member together; admission/generation never save a placeholder.
    const operations = researchPlanOperations({ ...graph, particles: [...graph.particles, objective] },
      { ...result, target: { organizationId: graph.workspaceId, objectiveId: objective.id, revision: objective.revision } }, actorId, now, uuid)
    return operations.map(operation => operation.kind === "put_particle" && operation.particle.id === objective.id
      ? { ...operation, expectedRevision: null } : operation)
  }
  const objective=graph.particles.find(p=>p.id===result.target.objectiveId)
  if(objective?.type!=="objective" || graph.workspaceId!==result.target.organizationId) throw new Error("Objective unavailable.")
  if(objective.data.planning?.proposals.some(p=>p.researchRunId===result.runId) || objective.data.planning?.plans.some(p=>p.researchRunId===result.runId)) return []
  if(objective.revision!==result.target.revision) throw new Error("Objective changed. Research again from the current objective before adding this proposal.")
  const accepted=result.target.plan?objective.data.planning?.plans.find(plan=>plan.id===result.target.plan!.id):undefined
  const previous=result.target.proposalId ? objective.data.planning?.proposals.find(value=>value.id===result.target.proposalId) : undefined
  if(result.target.proposalId && (!previous || previous.status!=="pending" || previous.authorId!==actorId || previous.planId!==result.target.plan?.id ||
    (accepted?.revision??null)!==previous.baseRevision)) throw new Error("This pending proposal changed. Reopen the current proposal.")
  const plan=previous?planFromProposal(previous):accepted
  if(result.target.plan && (!plan || plan.revision!==result.target.plan.revision)) throw new Error("Plan changed. Research again from the current plan.")
  const noteEdits = (result.noteEdits ?? []).map(edit => {
    const particleId = edit.referenceId.slice(9)
    const particle = graph.particles.find(item => item.id === particleId)
    if (!plan?.particleIds.includes(particleId) || particle?.type !== "activity" ||
        particle.data.widget?.kind !== "notes" || particle.data.widget.source.kind !== "workspace" ||
        particle.data.widget.source.html !== undefined || particle.data.widget.source.content.length > 6000 ||
        particle.revision !== edit.expectedRevision)
      throw new Error("This note changed or requires its rich-text editor. Reopen the current note before proposing edits.")
    return { particleId, expectedRevision: edit.expectedRevision, content: edit.content }
  })
  const formEdits = (result.formEdits ?? []).map(({ referenceId, ...edit }) => {
    const particleId = referenceId.slice(9)
    if (!plan?.particleIds.includes(particleId) || !result.items.some(item => item.kind === "reference" && item.referenceId === referenceId && !item.dependsOn.length) ||
        !result.sources.some(source => source.kind === "workspace" && source.id === referenceId && source.revision === String(edit.expectedRevision)))
      throw new Error("Form revisions require an existing, current plan member.")
    return { ...edit, particleId }
  })
  proposalFormEditOperations(graph, { formEdits })
  const removed=new Set((result.removeReferences??[]).map(id=>id.slice(9)))
  if(removed.size && (!plan || [...removed].some(id=>!plan.particleIds.includes(id)))) throw new Error("Research removes an unavailable plan member.")
  // Saved runs from before declared branches used the registry’s unselected defaults.
  if(result.decisions===undefined) result={...result,decisions:result.items.filter(item=>item.kind==="decision").map(item=>({itemKey:item.key,
    outcomes:particleRegistry.decision.defaults().outcomes.map(outcome=>({key:outcome.id,label:outcome.label,next:[]}))}))}
  const {sources,target,runId,dependencies:_dependencies,outputBindings:_outputBindings,formEdits:_formEdits,...generated}=result
  bindResearch(JSON.stringify({...generated,decisions:result.decisions??[],removeReferences:result.removeReferences??[]}),sources,target,runId,
    new Map(graph.particles.flatMap(particle=>particle.type==="decision"?[[`particle:${particle.id}`,particle.data.outcomes] as const]:[])))
  if(!result.items.length && !removed.size && !plan) throw new Error("Answer the research questions before adding a plan.")
  const byKey=new Map<string,string>(), created:Particle[]=[], revealed:Particle[]=[], seen=new Set<string>()
  for(const item of result.items) {
    const existing=item.referenceId?.startsWith("particle:")?graph.particles.find(p=>`particle:${p.id}`===item.referenceId):undefined
    if(item.referenceId?.startsWith("particle:") && !existing) throw new Error("Research references an unavailable workspace item.")
    if(existing) {
      if(existing.type==="objective") throw new Error("An objective cannot be a plan member.")
      if(seen.has(existing.id)) throw new Error("Research repeats a workspace item.")
      if(existing.canvasHidden && !previous && ![...noteEdits, ...formEdits].some(edit => edit.particleId === existing.id))revealed.push({...existing,canvasHidden:false})
      seen.add(existing.id);byKey.set(item.key,existing.id);continue
    }
    const id=uuid(),person=item.referenceId?.startsWith("person:")?item.referenceId.slice(7):null
    const particle=createParticle(person?"people":item.kind==="decision"?"decision":"activity",{id,workspaceId:graph.workspaceId,title:item.title,now})
    const sources=result.sources.filter(source=>item.evidenceIds.includes(source.id)||source.id===item.referenceId)
    particle.description=[item.description,...sources.map(source=>`${source.title}: ${source.href}`)].join("\n\n").slice(0,10000)
    particle.positionMode="managed"
    if(particle.type === "decision") {
      const decision = result.decisions?.find(value=>value.itemKey===item.key)
      if(decision) particle.data={criteria:[],outcomes:decision.outcomes.map(outcome=>({id:outcome.key,label:outcome.label})),selectedOutcome:null}
    }
    if(person && particle.type==="people") particle.data={personIds:[person],presentation:"person",segment:""}
    if(particle.type==="activity") {
      const kind = planItemParticleKind(item.kind)
      if (kind) particle.size = canvasDefaultPreset(kind)
      if(kind==="data_view") { particle.data.widget={kind,viewId:researchViewBinding(result.outputBindings,item.key).viewId} }
      else if(kind==="form" && item.form) particle.data.widget={kind,definition:structuredClone(item.form)}
      else if(item.referenceId?.startsWith("document:")) particle.data.widget={kind:"document",source:{kind:"roadmap",sectionId:item.referenceId.slice(9)},format:"roadmap",name:item.title}
      else if(item.referenceId?.startsWith("opportunity:")) particle.data.widget={kind:"opportunity",organizationId:graph.workspaceId,opportunityId:item.referenceId.slice(12)}
      else if(item.referenceId?.startsWith("file:")) {
        const file=result.sources.find(source=>source.id===item.referenceId)?.file
        if(!file)throw new Error("This file format cannot be placed on the canvas yet.")
        particle.data.widget={kind:"document",fileId:item.referenceId.slice(5),name:item.title,size:file.size,format:file.format}
      }
      else if(item.referenceId?.startsWith("calendar:")) particle.data.source={kind:"calendar_event",id:item.referenceId.slice(9)}
      else if(item.kind==="event") particle.data.widget={kind:"event",startsAt:null}
      else particle.data.widget={kind:"notes",source:{kind:"workspace",content:particle.description ?? item.description}}
    }
    created.push(particle);byKey.set(item.key,id)
  }
  const links=result.items.flatMap(item=>item.dependsOn.map(parent=>({source:byKey.get(parent)!,target:byKey.get(item.key)!})))
  const decisionLinks=(result.decisions ?? []).flatMap(decision=>decision.outcomes.flatMap(outcome=>outcome.next.map(target=>({source:byKey.get(decision.itemKey)!,target:byKey.get(target)!,outcome:outcome.key}))))
  // Body-only references preserve every existing relationship. They cannot
  // quietly reset incoming dependencies merely by appearing in the proposal.
  const noteIds = new Set([...noteEdits, ...formEdits].map(edit => edit.particleId))
  const replacedDependencies=new Set([...byKey.values()].filter(id => !noteIds.has(id)))
  const replacedDecisions=new Set((result.decisions??[]).map(decision=>byKey.get(decision.itemKey)!))
  const preservedLinks=(plan?.links??[]).filter(link=>!removed.has(link.source)&&!removed.has(link.target)&&
    (link.outcome?!replacedDecisions.has(link.source):!replacedDependencies.has(link.target)))
  const combinedSources=[...new Map([...(plan?.sources??[]),...result.sources].map(source=>[source.id,source])).values()]
  if(combinedSources.length>40) throw new Error("This revision exceeds the plan’s 40-source limit. Narrow the research before adding it.")
  const proposal=particlePlanProposalSchema.parse({id:uuid(),planId:plan?.id??uuid(),baseRevision:previous ? previous.baseRevision : plan?.revision??null,title:result.title,
    ...(previous ? {supersedesProposalId:previous.id} : {}),
    particleIds:[...new Set([...(plan?.particleIds??[]).filter(id=>!removed.has(id)),...byKey.values()])],links:[...preservedLinks,...links,...decisionLinks],
    ...(plan?.optionalParticleIds ? { optionalParticleIds: plan.optionalParticleIds.filter(id => !removed.has(id)) } : {}),
    ...(plan?.assignments ? { assignments: plan.assignments.filter(item => !removed.has(item.particleId)) } : {}),
    authorId:actorId,createdAt:now,status:"pending",researchRunId:result.runId,summary:result.summary,
    sources:combinedSources,
    ...((previous?.formEdits?.length || formEdits.length) ? { formEdits:
      [...new Map([...(previous?.formEdits ?? []).filter(edit => !removed.has(edit.particleId)), ...formEdits].map(edit => [edit.particleId, edit])).values()] } : {}), ...((previous?.noteEdits?.length || noteEdits.length) ? { noteEdits:
      [...new Map([...(previous?.noteEdits??[]).filter(edit=>!removed.has(edit.particleId)),...noteEdits].map(edit=>[edit.particleId,edit])).values()] } : {})})
  const updated={...objective,data:{...objective.data,planning:{plans:objective.data.planning?.plans??[],proposals:[...(objective.data.planning?.proposals??[]).map(value=>value.id===previous?.id ? {...value,status:"superseded" as const,supersededBy:proposal.id,supersededAt:now} : value),proposal]}}}
  // Persist a collision-free fallback before browser measurement/ELK. Existing
  // and referenced cards remain fixed, including manual and locked positions.
  let scene = { ...graph, particles: graph.particles.map(item => item.id === updated.id ? updated : revealed.find(value => value.id === item.id) ?? item) }
  const unplaced = new Set(created.map(item => item.id))
  while (unplaced.size) {
    const next = created.find(item => unplaced.has(item.id) &&
      !proposal.links?.some(link => link.target === item.id && unplaced.has(link.source)))
    if (!next) throw new Error("Research dependencies cannot be placed safely.")
    next.position = particleCreationPosition(scene, next, { objective: updated, plan: proposal })
    scene = { ...scene, particles: [...scene.particles, next] }
    unplaced.delete(next.id)
  }
  const error=validateParticleGraph({...graph,particles:[...graph.particles.map(particle=>particle.id===objective.id?updated:particle),...created]})
  if(error) throw new Error(error)
  return [...revealed.map(particle=>({kind:"put_particle" as const,particle,expectedRevision:particle.revision})),...created.map(particle=>({kind:"put_particle" as const,particle,expectedRevision:null})),{kind:"put_particle",particle:updated,expectedRevision:objective.revision}]
}
