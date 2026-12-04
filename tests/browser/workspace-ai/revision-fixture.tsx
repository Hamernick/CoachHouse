import { WorkspaceToolsPanel } from "@/features/workspace-tools"
import type { ComponentProps } from "react"
import { ThemeProvider } from "../../../src/components/providers/theme-provider"
import { SidebarProvider } from "../../../src/components/ui/sidebar"
import { WorkspaceChatNavigationProvider, WorkspaceChatSidebarSlot } from "../../../src/features/workspace-ai/components/chat-sidebar"
import { useResearchPlacement } from "../../../src/features/workspace-particles/hooks/use-research-placement"
import { particlePlacementBounds } from "../../../src/features/workspace-particles/lib/particle-creation-placement"
import { WorkspaceCanvasChat, WorkspaceCanvasChatContext } from "../../../src/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-chat"
import { ReactFlow, ReactFlowProvider, useReactFlow } from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { ResearchBoardDropProvider } from "../../../src/features/workspace-ai/components/research-board-drop"
import type { ResearchPlacement } from "../../../src/features/workspace-ai/lib/research-placement"
import { ParticleComposer } from "../../../src/features/workspace-particles/components/particle-composer"
import { ParticleLibraryDragProvider, ParticleResponsibilityPeople } from "@/features/workspace-particles/client"
import { ParticleNode } from "../../../src/features/workspace-particles/components/particle-node"
import { useParticleCreate } from "../../../src/features/workspace-particles/hooks/use-particle-create"
import { AiUsageProvider } from "../../../src/features/ai-credits/client"
import { ParticleChatManualCreation } from "../../../src/features/workspace-particles/components/particle-chat-manual-creation"
import { PlanningComposerProvider } from "../../../src/components/workspace/planning-composer-context"
import { AppShellCalendarAction } from "@/components/app-shell/components/app-shell-calendar-action"
import { CalendarComposerProvider } from "@/components/app-shell/calendar-composer-slot"
import { WorkspaceChatPanelsProvider, WorkspaceCanvasTopTabs } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-top-tabs"
import { WorkspaceChatPanel } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-chat-panel"
import { WorkspaceRetainedPanel } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-retained-panel"
import { NuqsAdapter } from "nuqs/adapters/react"
import { DocumentsTab } from "@/components/organization/org-profile-card/tabs/documents-tab"
import { Tabs } from "@/components/ui/tabs"
import { WorkComposerContext, useWorkObjectiveCommand } from "../../../src/components/workspace/work-composer-context"
import { WorkspaceChatKit } from "../../../src/features/workspace-ai/components/workspace-chatkit"
import { WorkspaceNewPlan } from "../../../src/features/workspace-ai/components/workspace-new-plan"
import { useRef, useState } from "react"
import { PlanParticleList } from "../../../src/features/workspace-objectives/components/plan-particle-list"
import { Button } from "../../../src/components/ui/button"
import { ParticleObjectiveCard } from "../../../src/features/workspace-objectives/components/particle-objective-card"
import { useParticlePlans, type PlanningControls } from "../../../src/features/workspace-objectives/hooks/use-particle-plans"
import { particleGraphSchema } from "../../../src/features/workspace-particles/lib/particle-schema"
import { createParticle } from "../../../src/features/workspace-particles/lib/particle-registry"
import { emptyParticleGraph } from "../../../src/features/workspace-particles/lib/graph-validation"
import { applyParticleBatch } from "../../../src/features/workspace-particles/lib/graph-operations"
import { particlePlanningPermissionError } from "../../../src/features/workspace-particles/lib/particle-plan-authority"
import { applyResearchDraft, type ResearchDraft } from "../../../src/features/workspace-ai/lib/research-draft"
import { researchPlanOperations } from "../../../src/features/workspace-particles/lib/research-plan"
import type { ParticleGraph, ParticleOperation } from "../../../src/features/workspace-particles/types"
import type { ResearchResult } from "../../../src/features/workspace-ai/research-types"
import { creditOrg } from "./credit-actions"
import { scope } from "./fixture-data"

const date = "2026-10-24T12:00:00.000Z"
const fixtureTeam = [
  { id: "team-riley", name: "Riley Bennett" },
  { id: "team-jordan", name: "Jordan Ellis" },
  { id: "team-casey", name: "Casey Morgan", invited: true },
]
const placementNodeTypes = { particle: ParticleNode }
export const revisionIds = { objective:"00000000-0000-4000-8000-000000000101", first:"00000000-0000-4000-8000-000000000102", second:"00000000-0000-4000-8000-000000000103", kept:"00000000-0000-4000-8000-000000000104", removed:"00000000-0000-4000-8000-000000000105" }
function initialGraph(): ParticleGraph {
  const query = new URLSearchParams(window.location.search)
  if (query.has("new-objective")) return emptyParticleGraph(query.has("signed-plan-placement") ? query.get("ledger-owner") ?? scope.organizationId : scope.organizationId)
  const graph = emptyParticleGraph(scope.organizationId)
  const objective = createParticle("objective", {id:revisionIds.objective,workspaceId:scope.organizationId,title:"Community workshop",now:date})
  if(objective.type !== "objective") throw new Error("Invalid fixture")
  const kept = createParticle("activity", {id:revisionIds.kept,workspaceId:scope.organizationId,title:"Venue confirmed",now:date})
  kept.status="done";kept.description="Approved venue details must survive revision."
  const removed = createParticle("activity", {id:revisionIds.removed,workspaceId:scope.organizationId,title:"Old flyer",now:date})
  objective.data.planning={plans:[{id:revisionIds.first,title:"Workshop preparation",revision:0,particleIds:[kept.id,removed.id],links:[{source:kept.id,target:removed.id}]},{id:revisionIds.second,title:"Marketing",revision:0,particleIds:[kept.id],links:[]}],proposals:[]}
  graph.particles=[objective,kept,removed]
  return particleGraphSchema.parse(graph)
}
export function RevisionFixture() {
  const content = <SidebarProvider><WorkspaceChatNavigationProvider><aside className="fixed left-0 top-0 z-30 w-48 bg-background" aria-label="App sidebar"><WorkspaceChatSidebarSlot /></aside><ReactFlowProvider><RevisionSession /></ReactFlowProvider></WorkspaceChatNavigationProvider></SidebarProvider>
  return new URLSearchParams(location.search).has("usage-provider")
    ? <AiUsageProvider enabled scope="conversation-fixture">{content}</AiUsageProvider> : content
}
function WorkObjectiveShortcutFixture() {
  const startObjective = useWorkObjectiveCommand()
  return <Button type="button" onClick={startObjective}>Start Work objective</Button>
}
function RevisionSession() {
  const visiblePlacement = new URLSearchParams(window.location.search).has("visible-placement")
  const placementControl = useResearchPlacement()
  const flow = useReactFlow()
  const flowRef = useRef(flow)
  flowRef.current = flow
  const dirty = useRef(false)
  const [dropCanvas, setDropCanvas] = useState<HTMLDivElement | null>(null)
  const [graph,setGraph]=useState<ParticleGraph>(()=>JSON.parse(localStorage.getItem("revision-graph") ?? JSON.stringify(initialGraph())))
  const [browse,setBrowse]=useState("")
  const filesTabsRef = useRef<HTMLDivElement>(null)
  const [chatPanel, setChatPanel] = useState<"documents" | "tools" | "tasks" | "calendar" | "accelerator" | null>(null)
  const tab = chatPanel ?? "documents"
  const [plannerEnabled,setPlannerEnabled]=useState(true)
  const [error,setError]=useState<string|null>(null),[owner,setOwner]=useState(true)
  const current=useRef(graph);current.current=graph
  const save=(next:ParticleGraph)=>{current.current=next;localStorage.setItem("revision-graph",JSON.stringify(next));setGraph(next)}
  const commit=async(operations:ParticleOperation[])=>{
    const previous=current.current
    const reviewed=operations.flatMap(operation=>operation.kind==="put_particle"&&operation.particle.type==="objective"?operation.particle.data.planning?.proposals??[]:[]).find(proposal=>proposal.reviewedAt && !previous.particles.some(particle=>particle.type==="objective" && particle.data.planning?.proposals.some(old=>old.id===proposal.id && old.status===proposal.status)))
    const now=reviewed?.reviewedAt??new Date().toISOString()
    const applied=await applyParticleBatch(previous,{id:crypto.randomUUID(),workspaceId:graph.workspaceId,baseRevision:previous.revision,operations},now)
    if(!applied.ok){setError(applied.error);return false}
    const denied=particlePlanningPermissionError(previous,applied.value.graph,{userId:scope.userId,isOrganizationOwner:owner},now)
    if(denied){setError(denied);return false}
    save(applied.value.graph);setError(null);return true
  }
  const create = useParticleCreate({
    add: async (_type, _title, position, prepared) => Boolean(prepared && await commit([{ kind: "put_particle", expectedRevision: null, particle: { ...prepared, position } }])),
    dirty, getCurrentGraph: () => current.current, flow: flowRef,
  })
  const controls={graph,canEdit:true,pending:false,error,selectedId:revisionIds.objective,getCurrentGraph:()=>current.current,commit,
    edit:async(particle:ParticleGraph["particles"][number])=>commit([{kind:"put_particle",particle,expectedRevision:particle.revision}]),select:()=>true,focusCanvas:()=>true,flow:{current:null},layout:{run:async()=>true},
    applyResearch:async(runId:string, _target: unknown, draft?: ResearchDraft, placement?: ResearchPlacement)=>{
      if (new URLSearchParams(location.search).has("signed-plan-placement")) {
        const response = await fetch("/__fixture/signed-plan-placement", { method:"POST", headers:{"content-type":"application/json"},
          body:JSON.stringify({runId,target:_target,draft,placement}) })
        const receipt = await response.json()
        if (!receipt.ok) { setError(receipt.error); return null }
        save(receipt.value.graph)
        return receipt.value
      }
      if (localStorage.getItem("revision-fail-next-save")) { localStorage.removeItem("revision-fail-next-save"); return null }
      const result=JSON.parse(localStorage.getItem(`revision-result:${runId}`)??"null") as ResearchResult|null
      if(!result)throw new Error("Fixture research not found")
      const operations=researchPlanOperations(current.current,applyResearchDraft(result,draft),scope.userId,new Date().toISOString(),()=>crypto.randomUUID(),placement)
      return await commit(operations)?{graph:current.current,inverse:[],replayed:false}:null
    },
  } as unknown as PlanningControls
  const actions=useParticlePlans(scope,controls)
  const objective=graph.particles.find(particle=>particle.type==="objective")
  const params = new URLSearchParams(window.location.search)
  const newEntry = params.has("new-objective")
  const applyProposal: NonNullable<ComponentProps<typeof WorkspaceNewPlan>["onProposal"]> = async (result, draft, placement)=>{
    const before = current.current
    const position = placement ?? (visiblePlacement ? placementControl.prepare(before, result, scope.userId, draft) : undefined)
    const saved = await controls.applyResearch(result.runId,result.target.mode === "new_objective" ? result.target : result.target.objectiveId,draft,position)
    if (saved && visiblePlacement && !placement) await placementControl.reveal(saved.graph, saved.graph.particles.filter(item => !before.particles.some(old => old.id === item.id)).map(item => item.id))
    return Boolean(saved)
  }
  const canvas = <div ref={setDropCanvas} className={visiblePlacement ? "absolute inset-0" : "fixed left-0 top-0 h-[400px] w-[240px]"} data-testid="research-drop-canvas" data-workspace-canvas-flow-frame={visiblePlacement ? "true" : undefined}><ReactFlow minZoom={0.2} nodeTypes={placementNodeTypes} nodes={visiblePlacement ? graph.particles.map(item => ({ id: item.id, type: "particle", position: item.position, data: { particle: item, editable: false, onOpen: () => {}, onEdit: () => {} }, style: { width: particlePlacementBounds(item, true).width, height: particlePlacementBounds(item, true).height } })) : []} defaultViewport={{x:40,y:30,zoom:0.5}} /></div>
  if (["chatkit", "managed"].includes(params.get("chat") ?? "")) {
    const showContextPickers = params.has("context-pickers")
    const managedComposer = <><PlanningComposerProvider><WorkComposerContext value={showContextPickers || params.has("work-objective-command") ? {
      viewerId: scope.userId,
      fileLibraryScope: params.has("document-library-files") ? { ...scope, openDocuments: () => setChatPanel("documents") } : undefined,
      createObjective: title => create("objective", title, undefined, { fromChat: true, fromWork: true, inspect: false }),
      objectives: graph.particles.filter(item => item.type === "objective"),
      particles: graph.particles,
      itemActions: showContextPickers ? item => ({
        rename: title => controls.edit({ ...item, title }),
        duplicate: () => create("objective", item.title + " (copy)", undefined, { fromWork: true, inspect: false }),
        destinations: [],
        move: async () => false,
        remove: async () => { throw new Error("Unexpected delete") },
      }) : undefined,
    } : null}><ParticleChatManualCreation onBrowse={query => setBrowse(query || "All Particles")}
    onCreate={(type,title) => create(type,title,undefined,{fromChat:true,inspect:false})}>
    {commands => <WorkspaceChatKit onOpenPlan={params.has("review-handoff") ? undefined : id => controls.focusCanvas(id)} onProposal={params.has("review-handoff") ? undefined : applyProposal} {...scope} {...(params.get("chat") === "managed" ? { organizationId: params.get("ledger-owner") ?? creditOrg, userId: params.has("staff") ? scope.userId : (params.get("ledger-owner") ?? creditOrg) } : {})} canvasId={null} revision={graph.revision} disabled={false} commands={commands} />}
    </ParticleChatManualCreation>
    {params.has("work-objective-command") && <WorkObjectiveShortcutFixture />}

    </WorkComposerContext></PlanningComposerProvider><output data-testid="composer-search">{browse}</output></>
    const composer = params.has("document-library-files") ? <CalendarComposerProvider><AppShellCalendarAction placement="composer" /><WorkspaceChatPanelsProvider taskLibraryScope={scope} taskScope={scope.organizationId} activePanel={chatPanel} toggle={panel => setChatPanel(current => current === panel ? null : panel)}>
      <Tabs value={tab} activationMode="manual">
        <WorkspaceCanvasTopTabs tab={tab} drawerCollapsed={!chatPanel} tabsListRef={filesTabsRef}
          handleTabChange={value => { if (value === "tasks") setChatPanel(value) }}
          handleTabOpen={value => { if (value === "tasks") setChatPanel(current => current === value ? null : value) }} />
        <WorkspaceRetainedPanel activeTab={tab} value="accelerator" visible={chatPanel === "accelerator"}>
          <h2>Accelerator lessons</h2>
        </WorkspaceRetainedPanel>
        <WorkspaceChatPanel><ParticleLibraryDragProvider canvas={dropCanvas} workspaceId={scope.organizationId} scopeKey={scope.organizationId}
          onPlace={async () => { throw new Error("Unexpected canvas placement from chat attachment") }}><WorkspaceRetainedPanel activeTab={tab} value="documents" visible={Boolean(chatPanel)} className="min-h-0 flex-1 overflow-y-auto">
          <NuqsAdapter><DocumentsTab {...scope} documents={{}} policyEntries={[]} policyPeopleOptions={[]} policyProgramOptions={[]} roadmapSections={[]} canEdit editMode /></NuqsAdapter>
        </WorkspaceRetainedPanel></ParticleLibraryDragProvider>
        <WorkspaceRetainedPanel activeTab={tab} value="tools" visible={Boolean(chatPanel)}>
          <WorkspaceToolsPanel input={{ stripeConnection: { state: "not_configured" } }} />
        </WorkspaceRetainedPanel>
        </WorkspaceChatPanel>
      </Tabs><ParticleResponsibilityPeople value={fixtureTeam}>{managedComposer}</ParticleResponsibilityPeople>
    </WorkspaceChatPanelsProvider></CalendarComposerProvider> : managedComposer
    if (!visiblePlacement) return composer
    return <ThemeProvider><div className="workspace-layout-surface relative h-screen w-screen">
      {canvas}
      <WorkspaceCanvasChatContext.Provider value><WorkspaceCanvasChat docked>{composer}</WorkspaceCanvasChat></WorkspaceCanvasChatContext.Provider>
    </div></ThemeProvider>
  }
  return <div className={visiblePlacement ? "workspace-layout-surface relative h-screen w-screen" : "w-full"}><ResearchBoardDropProvider canvas={dropCanvas} enabled>{canvas}<main className={`mx-auto max-w-xl space-y-3 bg-background p-4 text-foreground ${new URLSearchParams(window.location.search).has("stacked-menu") ? "relative z-10" : ""}`}>
    <p>Fictional revision fixture. Simulated research and browser persistence; no live AI or production connection.</p>
    <div className="flex flex-wrap gap-2"><Button onClick={()=>setOwner(!owner)}>{owner?"Use member role":"Use owner role"}</Button><Button onClick={()=>{
      const latest=current.current.particles.find(particle=>particle.id===objective?.id)
      if(latest?.type!=="objective"||!latest.data.planning)return
      void commit([{kind:"put_particle",expectedRevision:latest.revision,particle:{...latest,data:{...latest.data,planning:{...latest.data.planning,plans:latest.data.planning.plans.map(plan=>plan.id===revisionIds.first?{...plan,summary:"Changed in the fixture"}:plan)}}}}])
    }}>Advance fixture plan revision</Button></div>
    {error&&<p role="alert">{error}</p>}
    {newEntry && <WorkspaceCanvasChatContext.Provider value={visiblePlacement}><WorkspaceCanvasChat><div className={visiblePlacement ? "relative z-20" : "fixed inset-x-0 bottom-4 z-20 mx-auto max-w-xl"}><WorkspaceNewPlan initialThread={params.get("thread") ?? (params.get("chat") === "workspace" ? null : undefined)} reviewDocumentProcessing={params.get("review") === "document-processing"} {...scope} canvasId={null} revision={graph.revision} disabled={false} enabled={plannerEnabled} onProposal={applyProposal}>{planner => <ParticleComposer planner={planner} disabled={false} pending={false} error={error} saved={false}
      onCreate={async (type, title) => visiblePlacement
        ? create(type, title, undefined, { fromChat: true, inspect: false })
        : commit([{ kind: "put_particle", expectedRevision: null, particle: createParticle(type, { id: crypto.randomUUID(), workspaceId: scope.organizationId, title, now: date }) }])}
      onBrowse={(query,open)=>setBrowse(open === false ? "" : query || "All Particles")}
      onRetry={()=>undefined} />}</WorkspaceNewPlan></div></WorkspaceCanvasChat></WorkspaceCanvasChatContext.Provider>}
    {newEntry && <><Button onClick={()=>setPlannerEnabled(value=>!value)}>Toggle planning availability</Button><output data-testid="composer-search">{browse}</output></>}
    {newEntry && <Button onClick={()=>void commit([{kind:"put_particle",expectedRevision:null,particle:createParticle("activity",{id:crypto.randomUUID(),workspaceId:scope.organizationId,title:"Concurrent note",now:date})}])}>Add unrelated note</Button>}
    <PlanParticleList label="Objectives list" particles={objective ? [objective] : []} disabled={false} onMove={()=>undefined}>{objective?.type === "objective" && <ParticleObjectiveCard objective={objective} controls={controls} actions={{...actions,owner:owner&&actions.owner}} userId={scope.userId}/>}</PlanParticleList>
    <output data-testid="revision-state" hidden>{JSON.stringify(graph)}</output>
  </main></ResearchBoardDropProvider></div>
}
