import type { Particle } from "@/features/workspace-particles/client"
import { closedWorkView, projectWorkParticles, toggleWork } from "@/features/workspace-objectives/lib/work-particle-view"
import { describe, expect, it } from "vitest"
import { orderedObjectives, orderedWorkItems, reorderObjectiveOperations, reorderWorkOperations } from "@/features/workspace-objectives/lib/particle-objective-order"
import { applyParticleBatch } from "@/features/workspace-particles/lib/graph-operations"
import { particleGraphSchema } from "@/features/workspace-particles/lib/particle-schema"
import { particlePlanningPermissionError } from "@/features/workspace-particles/lib/particle-plan-authority"
import { batch, graph, ID, NOW, particle } from "./fixtures/particle-fixtures"

const makeGraph = () => graph([particle(1, "objective"), particle(2), particle(3, "objective"), particle(4, "objective")])

describe("objective list ordering", () => {
  it("preserves existing display order until explicitly reordered", () => {
    expect(orderedObjectives(makeGraph().particles).map(item => item.id)).toEqual([ID(1), ID(3), ID(4)])
  })
  it.each([[1, 4, [3, 4, 1]], [4, 1, [4, 1, 3]]] as const)("persists %s to %s without moving canvas nodes or changing plans", async (from, to, expected) => {
    const original = makeGraph()
    const objective = original.particles[0]
    if (objective.type !== "objective") throw new Error("Expected objective")
    objective.data.planning = { plans: [{ id: ID(30), title: "Plan", revision: 0, particleIds: [ID(2)] }], proposals: [] }
    const operations = reorderObjectiveOperations(original.particles, ID(from), ID(to))
    const result = await applyParticleBatch(original, batch(50, operations), NOW)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const restored = particleGraphSchema.parse(JSON.parse(JSON.stringify(result.value.graph)))
    expect(orderedObjectives(restored.particles).map(item => item.id)).toEqual(expected.map(ID))
    expect(restored.particles.map(item => item.position)).toEqual(original.particles.map(item => item.position))
    expect(restored.particles.find(item => item.id === ID(2))).toEqual(original.particles[1])
    const saved = restored.particles.find(item => item.id === ID(1))
    expect(saved?.type === "objective" && (saved.updateCount ?? 0)).toBe(0)
    expect(saved?.type === "objective" && saved.data.planning).toEqual(objective.data.planning)
    expect(particlePlanningPermissionError(particleGraphSchema.parse(original), restored, { userId: ID(90), isOrganizationOwner: false }, NOW)).toBeNull()
    const undone = await applyParticleBatch(restored, batch(51, result.value.inverse, restored.revision), NOW)
    expect(undone.ok).toBe(true)
    if (undone.ok) expect(orderedObjectives(undone.value.graph.particles).map(item => item.id)).toEqual([ID(1), ID(3), ID(4)])
  })
  it("appends newly created objectives after saved ordered objectives", async () => {
    const original = makeGraph()
    const result = await applyParticleBatch(original, batch(50, reorderObjectiveOperations(original.particles, ID(4), ID(1))), NOW)
    if (!result.ok) throw new Error(result.error)
    expect(orderedObjectives([...result.value.graph.particles, particle(5, "objective")]).map(item => item.id)).toEqual([ID(4), ID(1), ID(3), ID(5)])
  })
  it.each([[1, 1], [99, 1], [1, 99], [2, 1]])("ignores unchanged or invalid move %s to %s", (from, to) => {
    expect(reorderObjectiveOperations(makeGraph().particles, ID(from), ID(to))).toEqual([])
  })
  it("rejects stale revisions rather than overwriting a concurrent edit", async () => {
    const original = makeGraph()
    const operations = reorderObjectiveOperations(original.particles, ID(4), ID(1))
    original.particles[0].revision = 1
    original.revision = 1
    const result = await applyParticleBatch(original, batch(50, operations), NOW)
    expect(result).toMatchObject({ ok: false, code: "conflict" })
    expect(orderedObjectives(original.particles).map(item => item.id)).toEqual([ID(1), ID(3), ID(4)])
  })
})

it("pin preserves preview geometry and independently opened branches reserve measured space", () => {
  const particles = ["A","B"].map(id => ({ id, type: "objective", data: { planning: {
    plans: [{ particleIds: ["shared", id + "-step"], links: [{ source: "shared", target: id + "-step" }] }],
  } } })) as unknown as Particle[]
  const nodes = ["A","B","shared","A-step","B-step","other"].map(id => ({
    id, position: { x: 9000, y: 12000 }, data: {}, measured: { width: 330, height: 210 }, hidden: false,
  }))
  nodes[5].position = { x: 0, y: 0 }
  const anchor = (id: string) => ({ id, position: { x: 0, y: 0 } })
  const project = (view: typeof closedWorkView) => projectWorkParticles(nodes, particles, view).filter(n => !n.hidden)
  const hover = { open: [], hover: anchor("A") }
  const one = toggleWork(hover, anchor("A"))
  expect(project(one).map(n => n.position)).toEqual(project(hover).map(n => n.position))
  const both = toggleWork(one, anchor("B"))
  const visible = project(both)
  for (const n of project(one)) expect(visible.find(v => v.id === n.id)?.position).toEqual(n.position)
  for (const [i,a] of visible.entries()) for (const b of visible.slice(i+1)) {
    expect(Math.abs(a.position.x-b.position.x) >= 330 || Math.abs(a.position.y-b.position.y) >= 210).toBe(true)
  }
  expect(project(toggleWork(both, anchor("A"))).map(n => n.id)).toEqual(["B","shared","B-step","other"])
})

it("orders and reveals specifically added opportunity widgets alongside objectives", async () => {
  const opportunity = particle(2, "activity")
  const regular = particle(3, "activity")
  if (opportunity.type !== "activity" || regular.type !== "activity") throw new Error("Expected activities")
  opportunity.data.widget = { kind: "opportunity", organizationId: opportunity.workspaceId, opportunityId: ID(40), work: {} }
  regular.data.widget = { kind: "opportunity", organizationId: regular.workspaceId, opportunityId: ID(41) }
  const source = graph([particle(1, "objective"), opportunity, regular])
  expect(orderedWorkItems(source.particles).map(item => item.id)).toEqual([ID(1), ID(2)])
  const saved = await applyParticleBatch(source, batch(50, reorderWorkOperations(source.particles, ID(2), ID(1))), NOW)
  if (!saved.ok) throw new Error(saved.error)
  const reopened = particleGraphSchema.parse(JSON.parse(JSON.stringify(saved.value.graph)))
  expect(orderedWorkItems(reopened.particles).map(item => item.id)).toEqual([ID(2), ID(1)])
  expect(reopened.particles[1]).toMatchObject({ data: { widget: { ...opportunity.data.widget, work: { listOrder: 0 } } } })
  const nodes = reopened.particles.map(item => ({ id: item.id, position: { x: 9_000, y: 800 }, data: {}, hidden: false }))
  const project = (view: typeof closedWorkView) => projectWorkParticles(nodes, reopened.particles, view).filter(node => !node.hidden)
  expect(project(closedWorkView).map(item => item.id)).toEqual([ID(3)])
  const view = toggleWork(closedWorkView, { id: ID(2), position: { x: 10, y: 10 } })
  expect(project(view).map(item => item.id)).toEqual([ID(2), ID(3)])
  expect(project(view)[0]).toMatchObject({ position: { x: 10, y: 10 }, className: "work-particle-open work-particle-pinned" })
  expect(orderedWorkItems([{ ...opportunity, canvasHidden: true }])).toEqual([])
  expect(projectWorkParticles(nodes, reopened.particles.map(item => item.id === ID(2) ? { ...item, status: "done" } : item), view)
    .filter(node => !node.hidden).map(item => item.id)).toEqual([ID(3)])
})

it("retains explicitly placed objectives after a graph reload and closing the work view", () => {
  const objective = { ...particle(1, "objective"), canvasPinned: true, position: { x: 900, y: 600 } }
  const restored = particleGraphSchema.parse(JSON.parse(JSON.stringify(graph([objective]))))
  const nodes = [{ id: objective.id, position: objective.position, data: {}, hidden: false }]
  expect(projectWorkParticles(nodes, restored.particles, closedWorkView)).toEqual(nodes)
  expect(projectWorkParticles(nodes, [{ ...objective, canvasPinned: false }], closedWorkView)[0].hidden).toBe(true)
})
