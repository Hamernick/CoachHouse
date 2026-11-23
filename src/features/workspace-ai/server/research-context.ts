import { chatRoleRequired } from "../lib/research-conversation"
import { readWorkspaceBoardForProjection } from "@/lib/organization/particle-board-read"
import "server-only"
import { withResearchEditableForms } from "./research-form-edit-context"
import type { ResearchFormSource } from "../lib/research-form-edits"
import { researchSelectedPlan } from "./research-selected-plan"
import type { ComposableDataView } from "@/features/workspace-data-views"
import { withResearchDataViewSources } from "./research-data-view-sources"
import { resolveAuthenticatedAppContext } from "@/lib/auth/request-context"
import { canEditOrganization } from "@/lib/organization/active-org"
import { allWorkspaceStates } from "@/features/workspace-management"
import { readParticleGraph } from "@/features/workspace-particles"
import { researchTargetSchema, researchFormTargetSchema, type ResearchFormTarget, type ExistingResearchTarget, type ResearchTarget } from "../research-types"
import { runFormSource } from "@/features/organization-forms/server"
import type { FormSource } from "@/features/organization-forms"
import { authorizeResearchFileContext } from "./knowledge-particle-files"

type Actor = Awaited<ReturnType<typeof resolveAuthenticatedAppContext>>
type Graph = Extract<ReturnType<typeof readParticleGraph>, { ok: true }>['value']
type Objective = Extract<Graph['particles'][number], { type: "objective" }>
export type ResearchContextTarget = ResearchTarget | (ResearchFormTarget & { objectiveId?: never; plan?: never; proposalId?: never; revision?: never })
export type ResearchContext = Actor & { formSource?: FormSource; editableForms?: Map<string, ResearchFormSource>; graph: Graph; objective?: Objective; canvasId: string | null; target: ResearchContextTarget; dataViewSources?:ComposableDataView[]; inaccessibleParticleIds?: Set<string>; retainedParticleFiles?: Map<string, Set<string>> }
type ContextOptions = { includeDataViewSources?: boolean }
export function loadResearchContext(target: ExistingResearchTarget, requireRevision?: boolean, options?: ContextOptions): Promise<ResearchContext & { objective: Objective }>
export function loadResearchContext(target: ResearchFormTarget, requireRevision?: boolean, options?: ContextOptions): Promise<ResearchContext & { target: ResearchFormTarget }>
export function loadResearchContext(target: ResearchTarget, requireRevision?: boolean, options?: ContextOptions): Promise<ResearchContext>
export function loadResearchContext(target: ResearchContextTarget, requireRevision?: boolean, options?: ContextOptions): Promise<ResearchContext>
export async function loadResearchContext(target: ResearchContextTarget, requireRevision = true, options: ContextOptions = {}): Promise<ResearchContext> {
  const formTarget = researchFormTargetSchema.safeParse(target)
  if (!formTarget.success) researchTargetSchema.parse(target)
  const actor = await resolveAuthenticatedAppContext()
  if (actor.activeOrg.orgId !== target.organizationId) throw new Error("Open an editable workspace in your current organization.")
  if (!canEditOrganization(actor.activeOrg.role)) throw new Error(chatRoleRequired)
  const { data, error } = await readWorkspaceBoardForProjection(actor.supabase, target.organizationId, actor.user.id, AbortSignal.timeout(10000))
  if (error) throw new Error("Workspace could not be loaded.")
  const canvases = allWorkspaceStates(data?.state)
  if (formTarget.success) {
    const currentTarget = formTarget.data
    const matches = canvases.filter(canvas => canvas.id === currentTarget.canvasId)
    if (matches.length !== 1) throw new Error("Workspace unavailable.")
    const graph = readParticleGraph(matches[0].state.particleGraph, currentTarget.organizationId)
    if (!graph.ok) throw new Error("Workspace unavailable.")
    // A canvas projection/placement never grants source editing rights.
    const formSource = currentTarget.mode === "edit_form" ? await runFormSource(actor.user.id, {
      action: "read_form_source", organizationId: currentTarget.organizationId, formId: currentTarget.source.id,
    }) : undefined
    if (formSource && currentTarget.mode === "edit_form" && requireRevision && formSource.revision !== currentTarget.sourceRevision)
      throw new Error("This form changed. Reopen its current draft.")
    const context = await authorizeResearchFileContext({ ...actor, graph: graph.value, canvasId: matches[0].id, target: currentTarget, ...(formSource ? { formSource } : {}) })
    return options.includeDataViewSources === false ? context : withResearchDataViewSources(context)
  }
  // The strict legacy parse above proves this branch; form targets never create objectives.
  const legacyTarget = researchTargetSchema.parse(target)
  target = legacyTarget
  if (target.mode === "new_objective") {
    const matches = canvases.filter(canvas => canvas.id === target.canvasId)
    if (matches.length !== 1) throw new Error("Workspace unavailable. Reopen planning from the current workspace.")
    const graph = readParticleGraph(matches[0].state.particleGraph, target.organizationId)
    if (!graph.ok || (requireRevision && graph.value.revision !== target.revision))
      throw new Error("Workspace changed. Reopen planning from the current workspace.")
    const context = await authorizeResearchFileContext({ ...actor, graph: graph.value, canvasId: matches[0].id, target })
    return options.includeDataViewSources === false ? context : withResearchDataViewSources(context)
  }
  const matches = canvases.flatMap(canvas => {
    const parsed = readParticleGraph(canvas.state.particleGraph, target.organizationId)
    if (!parsed.ok) return []
    const objective = parsed.value.particles.find(item => item.id === target.objectiveId && item.type === "objective")
    return objective?.type === "objective" ? [{ graph: parsed.value, objective, canvasId: canvas.id }] : []
  })
  if (matches.length !== 1 || (requireRevision && matches[0].objective.revision !== target.revision)) throw new Error("This objective changed. Reopen research from the current objective.")
  const selectedPlan = requireRevision ? researchSelectedPlan({ ...actor, ...matches[0], target }) : undefined
  if (requireRevision && target.plan && (!selectedPlan || selectedPlan.revision !== target.plan.revision))
    throw new Error("This plan changed. Reopen research from the current plan.")
  const authorized = await authorizeResearchFileContext({ ...actor, ...matches[0], target })
  // History and durable retries may target an already reviewed/superseded proposal.
  const context = requireRevision ? await withResearchEditableForms(authorized) : authorized
  return options.includeDataViewSources === false ? context : withResearchDataViewSources(context)
}
