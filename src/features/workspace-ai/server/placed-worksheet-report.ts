import "server-only"
import { z } from "zod"
import type { ComposerContextItem, ComposerContextReference } from "@/lib/workspace/composer-context"
import { nativeTableViewDirectorySchema } from "@/features/workspace-data-views/lib/schema"
import { selectedVarianceFields } from "@/features/workspace-data-views/server/worksheet-variance"
import { worksheetVarianceRequest } from "@/lib/workspace/worksheet-variance-report"
import type { ResearchContext } from "./research-context"

const metadata = z.object({ workbookId:z.uuid(), viewId:z.uuid(), tableId:z.uuid(), viewRevision:z.int().positive(),
  columns:z.array(z.object({key:z.string(),label:z.string(),type:z.string()})).max(26) })
function visible(context: ResearchContext, query: string, ref?: ComposerContextReference) {
  return context.graph.particles.flatMap(particle => {
    const id = "particle:" + particle.id
    if (particle.type !== "activity" || particle.data.widget?.kind !== "data_view" || particle.canvasHidden ||
      context.inaccessibleParticleIds?.has(id) || (ref && (ref.id !== id || ref.revision !== String(particle.revision))) ||
      !particle.title.toLocaleLowerCase().includes(query.toLocaleLowerCase())) return []
    return [{id,revision:String(particle.revision),title:particle.title,view:particle.data.widget.viewId}]
  })
}

export async function worksheetReportSources(context: ResearchContext, query: string, ref?: ComposerContextReference): Promise<ComposerContextItem[]> {
  const cards = visible(context, query, ref)
  if (!cards.length) return []
  const allowed = new Set<string>()
  const deadline = AbortSignal.timeout(10000)
  let cursor: string | null = null
  do {
    const {data,error} = await context.supabase.rpc("list_native_table_views_in_context",{p_org:context.target.organizationId,p_canvas:context.canvasId ?? "default",p_after:cursor})
      .abortSignal(deadline)
    const page = nativeTableViewDirectorySchema.safeParse(data)
    if (error || !page.success || page.data.actorId !== context.user.id || page.data.organizationId !== context.target.organizationId) return []
    for (const view of page.data.views) allowed.add(view.viewId)
    if (cards.filter(card => allowed.has(card.view)).length >= 20 || cards.every(card => allowed.has(card.view))) break
    if (cursor && page.data.nextCursor && page.data.nextCursor <= cursor) return []
    cursor = page.data.nextCursor
  } while (cursor)
  return cards.filter(card => allowed.has(card.view)).slice(0,20).map(({view:_,...item}) => ({...item,available:true,group:"Particles",sourceKind:"native_worksheet"}))
}

export async function resolvePlacedWorksheetReport(context: ResearchContext, ref: ComposerContextReference, prompt: string) {
  const request = worksheetVarianceRequest(prompt)
  const [particle] = visible(context, "", ref)
  if (!particle || !request || !/\(budget=[^)]*,\s*actual=[^)]*,\s*currency=[^)]*,\s*period=[^)]*\)[.!?]?$/i.test(prompt.trim())) return null
  const {data,error} = await context.supabase.rpc("resolve_native_worksheet_report_fields", {p_org:context.target.organizationId,p_canvas:context.canvasId ?? "default",p_view:particle.view})
    .abortSignal(AbortSignal.timeout(10000))
  const parsed = metadata.safeParse(data)
  if (error || !parsed.success || parsed.data.viewId !== particle.view) return null
  const { columns: fields, ...address } = parsed.data
  return {...address,columns:selectedVarianceFields(request,fields)}
}
