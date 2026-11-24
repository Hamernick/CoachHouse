import { reorderWorkOperations } from "@/features/workspace-objectives/lib/particle-objective-order"
import { recentChatPage, type ResearchConversationTurn } from "@/features/workspace-ai/lib/research-conversation"
import { applyParticleBatch } from "@/features/workspace-particles/lib/graph-operations"
import { emptyParticleGraph } from "@/features/workspace-particles/lib/graph-validation"
import { createParticle } from "@/features/workspace-particles/lib/particle-registry"
import { particleGraphSchema } from "@/features/workspace-particles/lib/particle-schema"
import type { Particle } from "@/features/workspace-particles"
import { budgetDemo } from "./work-item-demo-budget"
import { fundingDemo } from "./work-item-demo-funding"
import { researchDemo } from "./work-item-demo-research"

export const examples = [researchDemo, budgetDemo, fundingDemo]
export type DemoKey = typeof examples[number]["key"]
const id = (number: number) => `00000000-0000-4000-8000-ee000000${String(number).padStart(4, "0")}`
export const demoOrg = id(1)
export const demoActor = id(2)
export const demoOpportunityId = id(3)
export const demoRoot = id(4)
export const graphChanged = "work-item-demo:graph"
const root = "/work-item-demo/work-item-demo.html"
const now = "2026-11-23T16:00:00.000Z"
const storage = () => new URLSearchParams(location.search).has("empty") ? "work-item-demo:replay:v1" : "work-item-demo:prepared:v1"

const demoSources = [
  ...researchDemo.sourcePages.map((source, index) => ({ ...source, key: `research-${index}`, original: source.href })),
  ...fundingDemo.sources.map((source, index) => ({ ...source, key: `funding-${index}`, original: source.url })),
]
export const reviewSources = demoSources.map(source => ({ ...source, href: `${root}?source=${source.key}` }))
const cite = (text: string) => reviewSources.reduce((result, source) => result.replaceAll(source.original, source.href), text)
const fundingSources = reviewSources.filter(source => source.key.startsWith("funding"))

type DemoState = {
  graph: ReturnType<typeof emptyParticleGraph>
  turns: ResearchConversationTurn[]
}
const fresh = (): DemoState => ({ graph: emptyParticleGraph(demoOrg), turns: [] })
export function getDemoState(): DemoState {
  const raw = localStorage.getItem(storage())
  if (!raw) return fresh()
  const state = JSON.parse(raw) as DemoState
  const graph = particleGraphSchema.parse(state.graph)
  return graph.workspaceId === demoOrg && Array.isArray(state.turns) ? { graph, turns: state.turns } : fresh()
}

function keep(state: DemoState) {
  localStorage.setItem(storage(), JSON.stringify(state))
  window.dispatchEvent(new Event(graphChanged))
}

export function rowId(key: DemoKey) {
  return id(10 + examples.findIndex(example => example.key === key))
}
function replyFor(example: typeof examples[number]) {
  if (example.key === "funding") return cite(example.chatReply.replace("an editable application draft", "an application draft")) + "\n\n" + cite(example.draft.body)
  return cite(example.chatReply)
}
function promptFor(example: typeof examples[number]) {
  return example.key === "budget" ? JSON.stringify({ message: example.prompt, attachedText: example.file }) : example.prompt
}

function append(state: DemoState, run: string, rootId: string, prompt: string, summary: string) {
  if (state.turns.some(turn => turn.id === run)) return
  const turn = state.turns.filter(item => item.rootId === rootId).length + 1
  state.turns.push({ id: run, rootId, turn, prompt, summary, status: "succeeded", responseKind: "answer",
    title: "Workshop examples", createdAt: new Date(Date.parse(now) + state.turns.length * 1000).toISOString(), applied: false, unavailable: false })
}

export function makeDemoParticles(key: DemoKey) {
  const item = examples.find(example => example.key === key)!
  const workId = rowId(key)
  if (key === "funding") {
    const particle = createParticle("activity", { id: workId, workspaceId: demoOrg, title: item.title, now })
    if (particle.type !== "activity") throw new Error("Expected funding activity")
    const opportunity: Particle = { ...particle, size: "large",
      data: { ...particle.data, widget: { kind: "opportunity", organizationId: demoOrg, opportunityId: demoOpportunityId, work: {} } } }
    return [opportunity]
  }

  const root = createParticle("objective", { id: workId, workspaceId: demoOrg, title: item.title, now })
  const child = createParticle("activity", { id: id(key === "research" ? 21 : 22), workspaceId: demoOrg,
    title: key === "research" ? researchDemo.particleTitle : "Budget results", now })
  if (root.type !== "objective" || child.type !== "activity") throw new Error("Expected demo work and activity")
  const detail: Particle = { ...child, size: "large", data: { ...child.data,
    widget: key === "research"
      ? { kind: "notes", source: { kind: "workspace", content: cite(researchDemo.particleText), html: cite(researchDemo.particleHtml) } }
      : { kind: "data_view", viewId: budgetDemo.tablePage.view.id },
  } }
  const objective: Particle = { ...root, data: { ...root.data, planning: { proposals: [], plans: [
    { id: id(key === "research" ? 31 : 32), title: item.title, revision: 0, particleIds: [detail.id] },
  ] } } }
  return [objective, detail]
}

async function place(state: DemoState, key: DemoKey, batchId: string) {
  if (state.graph.particles.some(particle => particle.id === rowId(key))) return
  const result = await applyParticleBatch(state.graph, {
    id: batchId, workspaceId: demoOrg, baseRevision: state.graph.revision, requireExactRevision: true,
    operations: makeDemoParticles(key).map(particle => ({ kind: "put_particle", expectedRevision: null, particle })),
  }, now)
  if (!result.ok) throw new Error(result.error)
  state.graph = result.value.graph
}

export async function moveDemoWork(id: string, target: string) {
  const state = getDemoState()
  const operations = reorderWorkOperations(state.graph.particles, id, target)
  if (!operations.length) return
  const result = await applyParticleBatch(state.graph, { id: crypto.randomUUID(), workspaceId: demoOrg,
    baseRevision: state.graph.revision, requireExactRevision: true, operations }, now)
  if (result.ok) keep({ ...state, graph: result.value.graph })
}

export async function openDemo() {
  if (localStorage.getItem(storage())) return
  const state = fresh()
  if (new URLSearchParams(location.search).has("empty")) { keep(state); return }
  for (const [index, example] of examples.entries()) {
    await place(state, example.key, id(100 + index))
    append(state, index === 0 ? demoRoot : id(200 + index), demoRoot, promptFor(example), replyFor(example))
  }
  append(state, id(210), demoRoot, "Save those three examples in Work.",
    "Saved all three examples in Work. Open a row to see the research notes, budget table, or funding application.")
  keep(state)
}

function findExample(prompt: string) {
  const text = prompt.toLowerCase()
  return examples.find(example => text === example.prompt.toLowerCase() || text.includes(example.title.toLowerCase()))
    ?? (text.includes("budget") || text.includes("spending") ? budgetDemo
      : text.includes("funding") || text.includes("grant") || text.includes("application") ? fundingDemo
        : text.includes("research") || text.includes("library") ? researchDemo : undefined)
}

export function installDemoTransport() {
  // The local review page handles every application request in this document.
  // It cannot fall through to the signed-in workspace or any provider.
  window.fetch = async (input, init) => {
    const request = new Request(new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href), init)
    const url = new URL(request.url)
    if (url.origin !== location.origin) return new Response(null, { status: 403 })
    if (url.pathname === "/__fixture/quote")
      return Response.json({ maximumCredits: 0, tariffVersion: "demo", billingMode: "staging_allowance" })
    if (url.pathname === "/__fixture/conversation") {
      const { target, rootId } = await request.json()
      if (target?.organizationId !== demoOrg) return Response.json({ error: "Demo workspace only." }, { status: 403 })
      const state = getDemoState()
      if (!rootId) return Response.json(recentChatPage(state.turns.slice().reverse()))
      const turns = state.turns.filter(turn => turn.rootId === rootId)
      return Response.json({ entries: turns, turns, beforeTurn: null })
    }
    if (url.pathname === "/api/workspace-ai/attachments") {
      const form = await request.formData()
      const file = form.get("file")
      if (!(file instanceof File) || file.name !== budgetDemo.file.name || await file.text() !== budgetDemo.file.content)
        return Response.json({ error: "Choose the included demo budget CSV." }, { status: 422 })
      return Response.json({ reference: { id: id(400), revision: id(401) }, name: file.name })
    }
    if (url.pathname === "/api/workspace-ai/chatkit") {
      const { params } = await request.json()
      const text = (params?.input?.content ?? []).map((item: { text?: string }) => item.text ?? "").join("")
      const run = request.headers.get("x-chat-run")
      if (!run) return Response.json({ error: "Demo chat request unavailable." }, { status: 400 })
      const state = getDemoState()
      const rootId = params.thread_id ?? run
      const selected = findExample(text)
      const prior = [...state.turns].reverse().find(turn => turn.rootId === rootId && findExample(turn.prompt))
      const saving = /\b(?:save|add)\b.*\bwork\b/i.test(text)
      const example = selected ?? (saving && prior ? findExample(prior.prompt) : undefined)
      let reply = "This is an offline demo. Ask about the workshop venue, budget, or grant application."
      let prompt = text
      if (example && saving) {
        await place(state, example.key, run)
        reply = `Saved **${example.title}** in Work. Select the Work row to open its particle.`
      } else if (example) {
        reply = replyFor(example) + "\n\nSay “Save this to Work” to place the example."
        if (example.key === "budget" && params.input.attachments?.length) prompt = promptFor(example)
      }
      append(state, run, rootId, prompt, reply)
      keep(state)
      const event = { type: "thread.item.done", item: { id: run + ":assistant", content: [{ text: reply }] } }
      return new Response(`data: ${JSON.stringify(event)}\n\n`, { headers: { "content-type": "text/event-stream" } })
    }
    return Response.json({ error: "This action is unavailable in the offline demo." }, { status: 403 })
  }
}

export async function runDataViewCommand(input: { action: string; organizationId: string; viewId: string }) {
  const allowed = input.action === "read" && input.organizationId === demoOrg && input.viewId === budgetDemo.tablePage.view.id
    && getDemoState().graph.particles.some(particle => particle.id === rowId("budget"))
  return allowed ? { ok: true, data: budgetDemo.tablePage } : { ok: false, error: "The sample budget is unavailable." }
}

export async function exportNativeTableCsv(input: { organizationId: string; tableId: string; viewId: string; viewRevision: number }) {
  const view = budgetDemo.tablePage.view
  if (input.organizationId !== demoOrg || input.tableId !== view.tableId || input.viewId !== view.id || input.viewRevision !== view.revision
    || !getDemoState().graph.particles.some(particle => particle.id === rowId("budget")))
    return { ok: false, code: "denied", error: "The sample budget is unavailable." }
  return { ok: true, csv: budgetDemo.downloadCsv, rowCount: budgetDemo.tablePage.rows.length, viewId: view.id, tableId: view.tableId, viewRevision: view.revision }
}

export async function getWorkspaceOpportunity(input: { organizationId: string; id: string }) {
  if (input.organizationId !== demoOrg || input.id !== demoOpportunityId || !getDemoState().graph.particles.some(particle => particle.id === rowId("funding")))
    return { error: "The sample opportunity is unavailable." }
  const sources = fundingSources.map(source => ({ kind: "link", title: source.title, url: new URL(source.href, location.origin).href }))
  const narrative = fundingDemo.draft.body.split("\n\n").slice(0, 5).join("\n\n")
  return { opportunity: { report: { version: 1, blocks: [{ kind: "text", id: id(300), title: "Application draft", text: narrative }] },
    sources }, options: [] }
}

export async function previewOpportunityLink(organizationId: string, url: string) {
  const source = reviewSources.find(item => new URL(item.href, location.origin).href === url)
  return organizationId === demoOrg && source ? { metadata: {
    title: source.title, description: source.excerpt, siteName: "Fictional demo source",
  } } : { error: "The sample source is unavailable." }
}
