import { useParticleDirtyState } from "@/features/workspace-particles/hooks/use-particle-dirty-state"
import { particleAssignmentCardSize, withParticleAssignmentBounds } from "@/features/workspace-particles/lib/particle-assignment-geometry"
import { particleExpansionFits, particleExpandedDimensions } from "@/features/workspace-particles/lib/particle-expansion"
import {
  reconcileParticleNode,
} from "@/features/workspace-particles/lib/particle-node-state"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { useParticleResize, type ParticleGroupResize } from "@/features/workspace-particles/hooks/use-particle-resize"
import { ParticleChecklist } from "@/features/workspace-particles/components/particle-preview"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  PARTICLE_SIZES,
  PARTICLE_SIZE_NAMES,
  particleFamilyDimensions,
  nearestParticleSize,
  particleSizeStyle,
  resolveParticleResize,
} from "@/features/workspace-particles/lib/particle-size"
import { createImageParticle } from "@/features/workspace-particles/lib/particle-image"
import { particleCardOperation } from "@/features/workspace-particles/lib/particle-card-actions"
import { createParticle } from "@/features/workspace-particles/lib/particle-registry"
import { particleSchema } from "@/features/workspace-particles/lib/particle-schema"
import { applyParticleBatch } from "@/features/workspace-particles/lib/graph-operations"
import { graph, batch, ID, WORKSPACE, NOW } from "./fixtures/particle-fixtures"
const make = () =>
  createParticle("activity", { id: ID(1), workspaceId: WORKSPACE, now: NOW })

describe("Particle size families", () => {
  it("fits every photo family to landscape, portrait and panoramic originals", () => {
    for (const [width, height] of [
      [1600, 900],
      [900, 1600],
      [3000, 300],
      [300, 3000],
    ]) {
      const photo = createImageParticle(
        WORKSPACE,
        "Photo",
        { kind: "image", fileId: ID(50), width, height, alt: "" },
        { x: 100, y: 200 },
        ID(1),
        NOW
      )
      if (photo.type !== "activity") throw new Error("Invalid image fixture")
      for (const size of PARTICLE_SIZE_NAMES) {
        const { width: expectedWidth, height: expectedHeight } = PARTICLE_SIZES[size]
        const footprint = { width: expectedWidth, height: expectedHeight }
        expect(particleFamilyDimensions(photo, size)).toEqual(footprint)
        expect(particleSizeStyle({ ...photo, size }, 280)).toEqual(footprint)
        expect(nearestParticleSize(footprint, PARTICLE_SIZE_NAMES)).toBe(size)
      }
      expect(photo.data.widget).toMatchObject({ width, height })
      delete photo.size
      photo.width = 333
      expect(particleSizeStyle(photo, 280)).toEqual({ width: 338, height: 354 })
    }
  })
  it("distinguishes Medium and Large photos at the same width using the dragged height", () => {
    expect(resolveParticleResize(PARTICLE_SIZES.medium, PARTICLE_SIZES.large, PARTICLE_SIZE_NAMES)).toBe("large")
    expect(resolveParticleResize(PARTICLE_SIZES.large, PARTICLE_SIZES.medium, PARTICLE_SIZE_NAMES)).toBe("medium")
  })
  it("matches the 393 × 852 iPhone and 834 × 1194 iPad device references", () => {
    expect(PARTICLE_SIZES).toMatchObject({
      small: { width: 158, height: 158 },
      medium: { width: 338, height: 158 },
      large: { width: 338, height: 354 },
      extra_large: { width: 628, height: 300 },
    })
  })
  it("ignores accidental movement and chooses only supported presets", () => {
    expect(
      resolveParticleResize(
        { width: 338, height: 158 },
        { width: 346, height: 166 },
        ["medium", "large"]
      )
    ).toBeNull()
    expect(
      nearestParticleSize({ width: 192, height: 192 }, ["medium", "large"])
    ).toBe("medium")
    expect(
      resolveParticleResize(
        { width: 338, height: 158 },
        { width: 390, height: 380 },
        ["medium", "large"]
      )
    ).toBe("large")
  })
  it("snaps the first deliberate drag from a registered preset, while preserving legacy freeform starts", () => {
    const from = PARTICLE_SIZES.medium
    const down = { width: from.width, height: from.height + 26 }
    const left = { width: from.width - 26, height: from.height }
    expect(resolveParticleResize(from, down, PARTICLE_SIZE_NAMES)).toBe("large")
    expect(resolveParticleResize(from, left, PARTICLE_SIZE_NAMES)).toBe("small")
    expect(resolveParticleResize({ width: 368, height: from.height }, { width: 368, height: down.height }, PARTICLE_SIZE_NAMES)).toBe("medium")
  })
  it("keeps legacy width and auto-height until explicit resizing", () => {
    const legacy = make()
    delete legacy.size
    legacy.width = 333
    expect(particleSchema.safeParse(legacy).success).toBe(true)
    expect(particleSizeStyle(legacy, 280)).toEqual({ width: 333 })
    const operation = particleCardOperation(
      legacy,
      "family_large",
      () => ID(2),
      NOW
    )
    expect(operation?.kind).toBe("put_particle")
    if (operation?.kind !== "put_particle") throw new Error("Missing operation")
    expect(operation.particle.size).toBe("large")
    expect(operation.particle.width).toBeUndefined()
    expect(operation.particle.position).toEqual(legacy.position)
  })
  it("rejects unsupported sizes at the action and persistence boundaries", () => {
    const calendar = createParticle("calendar", {
      id: ID(1),
      workspaceId: WORKSPACE,
      now: NOW,
    })
    expect(
      particleCardOperation(calendar, "family_small", () => ID(2), NOW)
    ).toBeNull()
    expect(
      particleSchema.safeParse({ ...calendar, size: "small" }).success
    ).toBe(false)
    expect(
      particleCardOperation(
        { ...make(), locked: true },
        "family_large",
        () => ID(2),
        NOW
      )
    ).toBeNull()
  })
  it("creates one reversible resize operation without moving neighbors", async () => {
    const source = make()
    const neighbor = { ...make(), id: ID(2), position: { x: 800, y: 100 } }
    const original = graph([source, neighbor])
    const operation = particleCardOperation(
      source,
      "family_large",
      () => ID(3),
      NOW
    )
    if (!operation) throw new Error("Missing operation")
    const result = await applyParticleBatch(
      original,
      batch(100, [operation]),
      NOW
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.graph.particles[0].size).toBe("large")
    expect(result.value.graph.particles[1]).toEqual(neighbor)
    expect(result.value.inverse).toHaveLength(1)
    const undone = await applyParticleBatch(
      result.value.graph,
      batch(101, result.value.inverse, result.value.graph.revision),
      NOW
    )
    expect(undone.ok).toBe(true)
    if (undone.ok)
      expect(undone.value.graph.particles[0].size).toBe(source.size)
  })
})

afterEach(() => vi.unstubAllGlobals())
describe("Resize session", () => {
  function controller(options: { dirty?: boolean; save?: boolean; objective?: boolean; group?: ParticleGroupResize } = {}) {
    let current = graph([options.objective ? createParticle("objective", { id: ID(1), workspaceId: WORKSPACE, now: NOW }) : make()])
    const action = vi.fn(
      async (
        _id: string,
        action: Parameters<typeof particleCardOperation>[1],
        _expectedRevision: number
      ) => {
        const operation = particleCardOperation(
          current.particles[0],
          action,
          () => ID(2),
          NOW
        )
        if (options.save === false) return false
        if (operation?.kind === "put_particle")
          current = { ...current, particles: [operation.particle] }
        return true
      }
    )
    let control: ReturnType<typeof useParticleResize> | undefined
    function Harness() {
      control = useParticleResize({
        session: {
          graph: current,
          getCurrentGraph: () => current,
          editable: true,
        },
        dirty: { current: options.dirty ?? false },
        blocked: false,
        setNodes: vi.fn(),
        action,
        groupResize: { current: options.group ?? null },
      })
      return null
    }
    renderToStaticMarkup(createElement(Harness))
    if (!control) throw new Error("No resize controller")
    vi.stubGlobal("matchMedia", () => ({ matches: true }))
    return {
      control,
      action,
      current: () => current,
      conflict: () => {
        current = {
          ...current,
          particles: [{ ...current.particles[0], revision: 1 }],
        }
      },
    }
  }
  it("keeps intermediate dimensions local and commits once on release", async () => {
    const { control, action, current } = controller()
    expect(control.begin(ID(1), { width: 338, height: 158 })).toBe(true)
    control.preview(ID(1), { width: 410, height: 310 })
    control.preview(ID(1), { width: 400, height: 390 })
    expect(action).not.toHaveBeenCalled()
    await control.finish(ID(1), { width: 400, height: 390 })
    expect(action).toHaveBeenCalledExactlyOnceWith(ID(1), "family_large", 0)
    expect(current().particles[0].size).toBe("large")
  })
  it("excludes the assignment rail when choosing a persisted size family", async () => {
    const { control, action, current } = controller({ objective: true })
    expect(control.begin(ID(1), { width: 338, height: 174 })).toBe(true)
    await control.finish(ID(1), { width: 338, height: 220 })
    expect(action).not.toHaveBeenCalled()
    expect(current().particles[0].size).toBe("medium")
    expect(control.begin(ID(1), { width: 338, height: 174 })).toBe(true)
    await control.finish(ID(1), { width: 400, height: 416 })
    expect(action).toHaveBeenCalledExactlyOnceWith(ID(1), "family_large", 0)
  })
  it("preserves saved size on cancellation, conflict and failed save", async () => {
    for (const mode of ["cancel", "conflict", "failed"] as const) {
      const state = controller({ save: mode !== "failed" })
      state.control.begin(ID(1), { width: 338, height: 158 })
      if (mode === "conflict") state.conflict()
      await state.control.finish(
        ID(1),
        { width: 338, height: 354 },
        mode === "cancel"
      )
      expect(state.current().particles[0].size).toBe("medium")
      if (mode !== "failed") expect(state.action).not.toHaveBeenCalled()
    }
  })
  it("projects a group once per chosen size and clears on cancellation", async () => {
    const group = { preview: vi.fn(), clear: vi.fn(), commit: vi.fn() }
    const { control, action } = controller({ group })
    expect(control.begin(ID(1), { width: 338, height: 158 })).toBe(true)
    control.preview(ID(1), { width: 400, height: 330 })
    control.preview(ID(1), { width: 400, height: 390 })
    expect(group.preview).toHaveBeenCalledExactlyOnceWith(ID(1), "large")
    expect(action).not.toHaveBeenCalled()

    control.preview(ID(1), { width: 338, height: 158 })
    expect(group.clear).toHaveBeenCalledTimes(1)
    control.preview(ID(1), { width: 400, height: 390 })
    await control.finish(ID(1), { width: 400, height: 390 }, true)
    expect(group.clear).toHaveBeenCalledTimes(2)
    expect(action).not.toHaveBeenCalled()
    expect(group.commit).not.toHaveBeenCalled()
  })

  it("keeps the group preview until its resize operation settles", async () => {
    const group = { preview: vi.fn(), clear: vi.fn(), commit: vi.fn() }
    const { control, action } = controller({ group })
    action.mockResolvedValueOnce(false)
    expect(control.begin(ID(1), { width: 338, height: 158 })).toBe(true)
    const saving = control.finish(ID(1), { width: 400, height: 390 })
    expect(group.preview).toHaveBeenCalledExactlyOnceWith(ID(1), "large")
    expect(action).toHaveBeenCalledExactlyOnceWith(ID(1), "family_large", 0)
    expect(group.clear).not.toHaveBeenCalled()
    await saving
    expect(group.clear).toHaveBeenCalledExactlyOnceWith()
  })

  it("blocks resize while an inspector has unsaved changes", () => {
    expect(
      controller({ dirty: true }).control.begin(ID(1), {
        width: 400,
        height: 192,
      })
    ).toBe(false)
  })
  it("shows essential progress in small cards and more actual steps at large sizes", () => {
    const original = make()
    if (original.type !== "activity") throw new Error("Wrong fixture")
    original.data.steps = Array.from({ length: 8 }, (_, index) => ({
      id: ID(30 + index),
      title: `Step ${index}`,
      status: "backlog",
      order: index,
    }))
    const render = (size: "small" | "medium" | "large") =>
      renderToStaticMarkup(
        createElement(ParticleChecklist, {
          particle: { ...original, size },
          editable: true,
          onEdit: vi.fn(),
          onOpen: vi.fn(),
        })
      )
    expect(render("small")).toContain("0 of 8 complete")
    expect(render("small")).not.toContain("Step 0")
    expect(render("medium")).toContain("Step 1")
    expect(render("medium")).not.toContain("Step 2")
    expect(render("large")).toContain("Step 5")
  })
})

describe("Size adapter", () => {
  it("provides exact fixed-size endpoints for offscreen cards without guessing auto-height", () => {
    const adapt = (particle: ReturnType<typeof createParticle>) => reconcileParticleNode({
      particle, selectedId: null, movable: true, resizing: false, keepPosition: false,
      data: { particle, editable: true, onOpen: vi.fn(), onEdit: vi.fn() },
    })
    const fixed = adapt(make())
    expect([fixed.initialWidth, fixed.initialHeight]).toEqual([338, 158 + 16])
    expect(fixed.handles).toEqual([
      { id: "in", type: "target", position: "left", x: 0, y: 79, width: 0, height: 0 },
      { id: "out", type: "source", position: "right", x: 338, y: 79, width: 0, height: 0 },
    ])
    const legacy = make()
    delete legacy.size
    const auto = adapt(legacy)
    expect(auto.initialHeight).toBeUndefined()
    expect(auto.handles).toBeUndefined()
    const decision = createParticle("decision", { id: ID(5), workspaceId: WORKSPACE, now: NOW })
    if (decision.type !== "decision") throw Error("Expected decision")
    const branch = adapt(decision)
    const outputs = branch.handles!.filter(handle => handle.type === "source")
    expect(outputs.map(handle => handle.id)).toEqual(["out", ...decision.data.outcomes.map(outcome => `outcome:${outcome.id}`)])
    expect(new Set(outputs.map(handle => handle.y)).size).toBe(outputs.length)
    expect(outputs.every(handle => handle.y > 0 && handle.y < branch.initialHeight!)).toBe(true)
  })
  it("reconstructs dimensions after reload without moving a saved Particle", () => {
    const particle = { ...make(), position: { x: 155, y: 287 } }
    const node = reconcileParticleNode({
      particle,
      selectedId: null,
      movable: true,
      resizing: false,
      keepPosition: false,
      data: { particle, editable: true, onOpen: vi.fn(), onEdit: vi.fn() },
    })
    expect(node.style).toEqual({ width: 338, height: 158 + 16 })
    expect(node.position).toEqual({ x: 155, y: 287 })
    const during = reconcileParticleNode({
      old: { ...node, width: 430, height: 305 },
      particle,
      selectedId: null,
      movable: true,
      resizing: true,
      keepPosition: true,
      data: node.data,
    })
    expect(during.width).toBe(430)
    expect(during.height).toBe(305)
    expect(during.data.particle.size).toBe("medium")
  })
})


describe("Personal in-place inspection", () => {
  const target = { x: 60, y: 200, width: 560, height: 400 }
  const frame = { x: 0, y: 0, width: 1400, height: 1000 }
  const viewport = { x: 0, y: 0, zoom: 1 }
  it("uses each registered kind’s largest canvas preset for in-place inspection", () => {
    const activity = make()
    const form = particleSchema.parse({ ...activity, data: { ...activity.data, widget: { kind: "form", definition: { questions: [] } } } })
    const people = createParticle("people", { id: ID(2), workspaceId: WORKSPACE, now: NOW })
    const person = particleSchema.parse({ ...people, data: { ...people.data, presentation: "person", personIds: [ID(3)] } })
    const largeForm = particleSchema.parse({ ...form, size: "large" })
    const node = reconcileParticleNode({
      particle: largeForm, selectedId: null, movable: true, resizing: false, keepPosition: false,
      data: { particle: largeForm, editable: false, expanded: true, onOpen: vi.fn(), onEdit: vi.fn() },
    })
    expect(node.style).toMatchObject({ width: 628, height: 300 })
    expect(particleExpandedDimensions(person)).toEqual({ width: 338, height: 354 })
  })
  it("fits at the original anchor without moving the camera", () => {
    expect(particleExpansionFits(target, [{ ...target, x: 740 }], viewport, frame, [])).toBe(true)
  })
  it("uses focused fallback instead of covering neighbors, overlays or a small screen", () => {
    expect(particleExpansionFits(target, [{ ...target, x: 500 }], viewport, frame, [])).toBe(false)
    expect(particleExpansionFits(target, [], viewport, frame, [{ x: 0, y: 0, width: 300, height: 1000 }])).toBe(false)
    expect(particleExpansionFits(target, [], viewport, { ...frame, width: 390 }, [])).toBe(false)
    expect(particleExpansionFits(target, [{ ...target, width: NaN }], viewport, frame, [])).toBe(false)
  })
  it("reserves full dimensions without changing persisted family or position; collapse uses the latest record", () => {
    const original = make()
    const snapshot = JSON.stringify(original)
    const options = { particle: original, selectedId: null, movable: true, resizing: false, keepPosition: false, data: { particle: original, editable: false, expanded: true, onOpen: vi.fn(), onEdit: vi.fn() } }
    const expanded = reconcileParticleNode(options)
    expect(expanded.style).toEqual({ width: 560, height: 400 + 16 })
    expect(expanded.position).toEqual(original.position)
    expect(JSON.stringify(original)).toBe(snapshot)
    const updated = { ...original, position: { x: 900, y: 500 }, revision: original.revision + 1 }
    const collapsed = reconcileParticleNode({ ...options, old: expanded, particle: updated, data: { ...options.data, particle: updated, expanded: false } })
    expect(collapsed.position).toEqual(updated.position)
    expect(collapsed.style).toEqual({ width: 338, height: 158 + 16 })
  })
})


describe("Objective assignment bounds", () => {
  it("reserves touch controls outside the shell without moving anchors or persisting a new size", () => {
    const objective = createParticle("objective", { id: ID(1), workspaceId: WORKSPACE, now: NOW })
    const before = JSON.stringify(objective)
    const card = particleFamilyDimensions(objective, objective.size!)
    const data = { particle: objective, editable: true, onOpen: vi.fn(), onEdit: vi.fn() }
    const node = reconcileParticleNode({ particle: objective, data, selectedId: null, movable: true, resizing: false, keepPosition: false })
    expect(node.initialHeight).toBe(card.height + 16)
    expect(node.handles![0].y).toBe(card.height / 2)
    expect(node.position).toEqual(objective.position)
    expect(particleAssignmentCardSize(objective, { width: card.width, height: node.initialHeight! })).toEqual(card)
    expect(withParticleAssignmentBounds(objective, card)).toEqual(node.style)
    const expanded = reconcileParticleNode({ particle: objective, data: { ...data, expanded: true }, selectedId: null, movable: true, resizing: false, keepPosition: false })
    expect(expanded.style).toEqual({ width: 560, height: 416 })
    // A neighbor clear of the shell still intersects the external touch rail.
    const neighbor = { x: 60, y: 625, width: 200, height: 100 }
    expect(particleExpansionFits({ x: 60, y: 200, width: 560, height: 400 }, [neighbor], { x: 0, y: 0, zoom: 1 }, { x: 0, y: 0, width: 1200, height: 1000 }, [])).toBe(true)
    expect(particleExpansionFits({ x: 60, y: 200, width: 560, height: 416 }, [neighbor], { x: 0, y: 0, zoom: 1 }, { x: 0, y: 0, width: 1200, height: 1000 }, [])).toBe(false)
    expect(JSON.stringify(objective)).toBe(before)
  })
})


it("keeps assignment and inspector drafts in the same guard without clearing each other", () => {
  let state: ReturnType<typeof useParticleDirtyState> | undefined
  function Harness() { state = useParticleDirtyState(); return null }
  renderToStaticMarkup(createElement(Harness))
  if (!state) throw Error("Missing guard")
  state.assignmentDirtyChange("objective-a", true)
  state.setDirty(false)
  expect(state.dirty.current).toBe(true)
  state.setDirty(true)
  state.assignmentDirtyChange("objective-a", false)
  expect(state.dirty.current).toBe(true)
  state.setDirty(false)
  expect(state.dirty.current).toBe(false)
})

it("uses the same footprint for a saved document image before its preview loads", () => {
  const base = make()
  if (base.type !== "activity") throw new Error("Missing activity")
  const photo = { ...base, data: { ...base.data, widget: { kind: "document" as const, format: "image" as const, fileId: ID(2), name: "Portrait", size: 1024 } } }
  expect(particleFamilyDimensions(photo, "medium")).toEqual({ width: 338, height: 158 })
  expect(particleSizeStyle({ ...photo, size: undefined }, 280)).toEqual({ width: 338, height: 354 })
})
