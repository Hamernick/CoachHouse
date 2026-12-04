import { WORKSPACE_PARTICLE_CHROME } from "@/components/workspace/workspace-particle-chrome"
import { workspaceToolIdSchema } from "@/features/workspace-particles/lib/workspace-tool-contract"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  readParticleDrag,
  placeParticle,
} from "@/features/workspace-particles/lib/particle-placement"
import { filterParticleLibraryTools } from "@/features/workspace-particles/lib/particle-library"
import { reduceWorkspaceBoardVisibility } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-visibility-reducer"
import { particleConnectionsToFlow } from "@/features/workspace-particles/lib/particle-flow-adapters"
import { applyParticleBatch } from "@/features/workspace-particles/lib/graph-operations"
import { readParticleGraph } from "@/features/workspace-particles/lib/graph-validation"
import { ParticleLibrary } from "@/features/workspace-particles/components/particle-library"
import { ParticleLibraryTile } from "@/features/workspace-particles/components/particle-library-tile"
import { placeWorkspaceTool } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-tool-placement"
import {
  buildDefaultBoardState,
  normalizeWorkspaceBoardState,
} from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-layout"
import { resolveVisibleWorkspaceCanvasCardIds } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-surface-v2-visible-cards"
import {
  batch,
  edge,
  graph,
  particle,
  ID,
  WORKSPACE,
  NOW,
} from "./fixtures/particle-fixtures"

function savedNote(id: number, title: string, content = "") {
  const record = particle(id, "activity")
  if (record.type !== "activity") throw new Error("Expected activity storage")
  record.title = title
  record.data.widget = { kind: "notes", source: { kind: "workspace", content, contentEditedAt: "2026-10-09T00:00:00.000Z" } }
  return record
}

describe("Particle library placement", () => {
  it("keeps the Tools catalog limited to reusable sources even when saved items are hidden", () => {
    const particles = [
      { ...particle(101, "activity"), title: "Saved meeting notes", canvasHidden: true },
      { ...particle(102, "workflow"), title: "Saved intake form", canvasHidden: true },
      { ...particle(103, "activity"), title: "Placed checklist", canvasHidden: false },
    ]
    const original = JSON.stringify(particles)
    const props = {
      workspaceId: WORKSPACE, particles, includeSavedParticles: false,
      editable: true, canEdit: true, pending: false, error: null,
      onCreate: async () => true, onAddPreset: async () => true, onRetry: () => {}, onPlace: () => {},
    }
    const html = renderToStaticMarkup(createElement(ParticleLibrary, props))
    expect(html).toContain('aria-label="Add Form to canvas"')
    expect(html).toContain('aria-label="Add Notes to canvas"')
    for (const record of particles) expect(html).not.toContain(record.title)
    const searched = renderToStaticMarkup(createElement(ParticleLibrary, { ...props, externalQuery: "Saved meeting notes" }))
    expect(searched).toContain("No matches")
    expect(searched).not.toContain('aria-label="Add Saved meeting notes to canvas"')
    expect(JSON.stringify(particles)).toBe(original)
  })

  it("keeps legacy records and saved Work objectives out of the canvas library", () => {
    const records = (["activity", "workflow", "objective"] as const).map((type, i) => ({
      ...particle(i + 1, type), canvasHidden: true, title: "Saved " + type,
    }))
    const html = renderToStaticMarkup(createElement(ParticleLibrary, {
      workspaceId: WORKSPACE, particles: records, editable: true, canEdit: true,
      pending: false, error: null, onCreate: async () => true, onAddPreset: async () => true,
      onRetry: () => {}, onPlace: () => {},
    }))
    for (const record of records) expect(html).not.toContain(record.title)
    expect(html).toContain('aria-label="Add Notes to canvas"')
  })
  it("flows presets and eligible saved cards through one shared library list", () => {
    const activity = { ...savedNote(1, "Existing note"), canvasHidden: true }
    const props = {
      workspaceId: WORKSPACE, particles: [activity], editable: true, canEdit: true,
      pending: false, error: null, onCreate: async () => true, onAddPreset: async () => true,
      onRetry: () => {}, onPlace: () => {},
    }
    const html = renderToStaticMarkup(createElement(ParticleLibrary, props))
    expect(html.match(/aria-label="Available Particles"/g)).toHaveLength(1)
    expect(html).toContain("columns-[280px]")
    expect(html).not.toContain('aria-label="Particle presets"')
    expect(html).toContain('aria-label="Add Form to canvas"')
    expect(html).toContain('aria-label="Add Existing note to canvas"')
    const filtered = renderToStaticMarkup(createElement(ParticleLibrary, { ...props, externalQuery: "Existing note" }))
    expect(filtered).toContain('aria-label="Add Existing note to canvas"')
    expect(filtered).not.toContain("No matches")
  })
  it("keeps deliberate Organization removal through unrelated legacy visibility edits", () => {
    const initial = buildDefaultBoardState("balanced")
    const hidden = placeWorkspaceTool(initial, "organization-overview", false)
    const updated = reduceWorkspaceBoardVisibility(hidden, {
      type: "dock_toggle_card",
      cardId: "accelerator",
    })
    const reloaded = normalizeWorkspaceBoardState(
      JSON.parse(JSON.stringify(updated))
    )
    expect(reloaded.visibility?.organizationHiddenExplicitly).toBe(true)
    expect(reloaded.hiddenCardIds).toContain("organization-overview")
    const restored = normalizeWorkspaceBoardState(
      placeWorkspaceTool(reloaded, "organization-overview", true)
    )
    expect(restored.hiddenCardIds).not.toContain("organization-overview")
    expect(restored.visibility?.organizationHiddenExplicitly).not.toBe(true)
  })

  it("filters tool labels and descriptions with the same flexible word matching", () => {
    const tools = [
      { title: "Fiscal Sponsorship", subtitle: "Application and documents" },
      { id: "programs", title: "Resources", subtitle: "Programs and events" },
    ]
    expect(filterParticleLibraryTools(tools, "  fiscal DOCUMENTS  ")).toEqual([
      tools[0],
    ])
    expect(filterParticleLibraryTools(tools, "events")).toEqual([tools[1]])
    for (const term of ["activity", "activities", "resource", "resources"]) expect(filterParticleLibraryTools(tools, term)).toEqual([tools[1]])
    expect(filterParticleLibraryTools(tools, "unmatched")).toEqual([])
    expect(filterParticleLibraryTools(tools, "")).toEqual(tools)
  })

  it("accepts only validated same-workspace Particle or tool drags", () => {
    for (const payload of [
      { kind: "particle", workspaceId: WORKSPACE, id: ID(1) },
      { kind: "tool", workspaceId: WORKSPACE, id: "organization-overview" },
      { kind: "tool", workspaceId: WORKSPACE, id: "programs" },
      { kind: "dashboard", workspaceId: WORKSPACE, id: "dashboard-team" },
      { kind: "tool", workspaceId: WORKSPACE, id: "fiscal-sponsorship" },
    ])
      expect(readParticleDrag(JSON.stringify(payload), WORKSPACE)).toEqual(
        payload
      )
    for (const payload of [
      "broken",
      JSON.stringify({ kind: "dashboard", workspaceId: WORKSPACE, id: "unknown" }),
      JSON.stringify({ kind: "tool", workspaceId: ID(500), id: "programs" }),
      JSON.stringify({
        kind: "tool",
        workspaceId: WORKSPACE,
        id: "unregistered",
      }),
      JSON.stringify({
        kind: "particle",
        workspaceId: WORKSPACE,
        id: "not-a-uuid",
      }),
      "x".repeat(1025),
    ]) {
      expect(readParticleDrag(payload, WORKSPACE)).toBeNull()
    }
  })

  it("persists a remove/restore round trip without deleting nested records or connections", async () => {
    const record = savedNote(2, "Meeting notes", "Next steps")
    if (record.type !== "activity") throw new Error("fixture")
    record.data.steps = [
      { id: ID(20), title: "Book venue", order: 0, status: "done" },
    ]
    const initial = graph([savedNote(1, "Agenda"), record], [edge(10, 1, 2)])
    const hidden = await applyParticleBatch(
      initial,
      batch(100, [
        {
          kind: "put_particle",
          particle: placeParticle(record, false),
          expectedRevision: record.revision,
        },
      ]),
      NOW
    )
    expect(hidden.ok).toBe(true)
    if (!hidden.ok) return
    const reloaded = readParticleGraph(
      JSON.parse(JSON.stringify(hidden.value.graph)),
      WORKSPACE
    )
    expect(reloaded.ok).toBe(true)
    if (!reloaded.ok) return
    expect(reloaded.value.connections).toEqual(initial.connections)
    expect(particleConnectionsToFlow(reloaded.value)).toEqual([])
    const saved = reloaded.value.particles.find(
      (item) => item.id === record.id
    )!
    expect(saved.data).toEqual(record.data)
    expect(saved.position).toEqual(record.position)
    const restored = await applyParticleBatch(
      reloaded.value,
      batch(
        101,
        [
          {
            kind: "put_particle",
            particle: placeParticle(saved, true, { x: 421, y: -37 }),
            expectedRevision: saved.revision,
          },
        ],
        reloaded.value.revision
      ),
      NOW
    )
    expect(restored.ok).toBe(true)
    if (!restored.ok) return
    expect(particleConnectionsToFlow(restored.value.graph)).toHaveLength(1)
    expect(
      restored.value.graph.particles.find((item) => item.id === record.id)
        ?.position
    ).toEqual({ x: 421, y: -37 })
  })

  it("lets locked Particles return to the library without moving their position", () => {
    const record = { ...particle(1), locked: true }
    const restored = placeParticle(placeParticle(record, false), true, {
      x: 999,
      y: 999,
    })
    expect(restored.position).toEqual(record.position)
    expect(restored.canvasHidden).toBe(false)
  })

  const removedToolIds = ["brand-kit", "economic-engine", "atlas", "calendar", "communications", "roadmap", "accelerator"] as const
  it.each(removedToolIds)("rejects stale %s placement requests", (id) => {
    const initial = buildDefaultBoardState("balanced")
    expect(initial.nodes.some(node => node.id === id)).toBe(false)
    expect(normalizeWorkspaceBoardState({ ...initial, nodes: [...initial.nodes, { id, x: 0, y: 0, size: "sm" }] }).nodes.some(node => node.id === id)).toBe(false)
    expect(placeWorkspaceTool(initial, id, true)).toBe(initial)
    expect(resolveVisibleWorkspaceCanvasCardIds([])).not.toContain(id)
  })

  it.each(workspaceToolIdSchema.options)(
    "keeps %s placement after board normalization without moving other tools",
    (id) => {
      const initial = buildDefaultBoardState("balanced")
      const hidden = placeWorkspaceTool(initial, id, false)
      expect(hidden.nodes).toBe(initial.nodes)
      expect(hidden.connections).toBe(initial.connections)
      const reloaded = normalizeWorkspaceBoardState(
        JSON.parse(JSON.stringify(hidden))
      )
      expect(reloaded.hiddenCardIds).toContain(id)
      expect(
        resolveVisibleWorkspaceCanvasCardIds(reloaded.hiddenCardIds)
      ).not.toContain(id)
      const restored = placeWorkspaceTool(reloaded, id, true, {
        x: 437,
        y: 283,
      })
      expect(restored.hiddenCardIds).not.toContain(id)
      const persisted = normalizeWorkspaceBoardState(JSON.parse(JSON.stringify(restored)))
      expect(persisted.hiddenCardIds).not.toContain(id)
      expect(persisted.nodes.find(node => node.id === id)).toMatchObject({ x: 437, y: 283, positionMode: "manual" })
      expect(restored.nodes.find((node) => node.id === id)).toMatchObject({
        x: 437,
        y: 283,
      })
      for (const node of reloaded.nodes.filter((node) => node.id !== id))
        expect(restored.nodes.find((item) => item.id === node.id)).toBe(node)
    }
  )
})

describe("Particle preview gallery", () => {
  it("shows no duplicate tool, false empty message or blank list when all sources are placed", () => {
    const props = {
      particles: [particle(1)], editable: true, canEdit: true, pending: false,
      error: null, onCreate: async () => true, onRetry: () => {},
      tools: [{
        id: "organization-overview", title: "Placed organization", subtitle: "Organization",
        visible: true, drag: { kind: "tool" as const, workspaceId: WORKSPACE, id: "organization-overview" as const },
        onPlace: () => {},
        preview: createElement(() => { throw new Error("Placed tool preview mounted") }),
      }],
    }
    const html = renderToStaticMarkup(createElement(ParticleLibrary, {
      ...props, workspaceId: WORKSPACE, onAddPreset: async () => true,
    }))
    expect(html).not.toContain("Placed organization")
    expect(html).not.toContain('aria-label="Particles on canvas"')
    expect(html).not.toContain("No Particles yet")
    expect(html).not.toContain("No available Particles")
    expect(html).toContain('aria-label="Add Form to canvas"')
    expect(html).toContain(WORKSPACE_PARTICLE_CHROME.corner)
    const allPlaced = renderToStaticMarkup(createElement(ParticleLibrary, props))
    expect(allPlaced).toContain("No available Particles")
    const filtered = renderToStaticMarkup(createElement(ParticleLibrary, {
      ...props, workspaceId: WORKSPACE, onAddPreset: async () => true,
      externalQuery: "Placed organization",
    }))
    expect(filtered).toContain("No matches")
  })

  it("returns a removed card to available sources without replacing its identity", () => {
    const saved = savedNote(1, "Workflow notes")
    const hidden = placeParticle(saved, false)
    const html = renderToStaticMarkup(createElement(ParticleLibrary, {
      particles: [hidden], editable: true, canEdit: true, pending: false,
      error: null, onCreate: async () => true, onRetry: () => {}, onPlace: () => {},
    }))
    expect(html).toContain(`aria-label="Add ${saved.title} to canvas"`)
    expect(placeParticle(hidden, true)).toEqual({ ...saved, canvasHidden: false })
  })

  it("renders saved note content in an inert preview with an accessible placement action", () => {
    const record = { ...savedNote(1, "Community dinner", "Book venue"), canvasHidden: true }
    const html = renderToStaticMarkup(
      createElement(ParticleLibrary, {
        particles: [record],
        editable: true,
        canEdit: true,
        pending: false,
        error: null,
        onCreate: async () => true,
        onRetry: () => {},
        onPlace: () => {},
      })
    )
    expect(html).toContain("Book venue")
    expect(html).toContain("columns-[280px]")
    expect(html).not.toContain("columns-[320px]")
    expect(html).not.toContain("On canvas")
    expect(html).toContain('aria-label="Add Community dinner to canvas"')
    expect(html).not.toContain("href=")
    expect(html).not.toContain('type="search"')
    expect(html).toContain("inert=")
  })

  it("omits placed cards from the library while keeping available previews", () => {
    const placed = savedNote(1, "Placed note", "Must not appear")
    const available = { ...savedNote(2, "Available note"), canvasHidden: true }
    const html = renderToStaticMarkup(
      createElement(ParticleLibrary, {
        particles: [placed, available],
        editable: true,
        canEdit: true,
        pending: false,
        error: null,
        onCreate: async () => true,
        onRetry: () => {},
        onPlace: () => {},
      })
    )
    expect(html).toContain("Available note")
    expect(html).not.toContain("Placed note")
    expect(html).not.toContain("Must not appear")
    expect(html).not.toContain('aria-label="Particles on canvas"')
    expect(html).not.toContain("On canvas")
    expect(html).not.toContain('aria-label="Add Particle"')
    const placeholder = renderToStaticMarkup(
      createElement(ParticleLibraryTile, {
        id: ID(1),
        title: "Placed note",
        subtitle: "Activity",
        visible: true,
        disabled: false,
        preview: createElement(() => {
          throw new Error("Placed preview mounted")
        }),
        drag: { kind: "particle", workspaceId: WORKSPACE, id: ID(1) },
        onPlace: () => {},
      })
    )
    expect(placeholder).not.toContain('draggable="true"')
    expect(placeholder).toContain(
      'aria-label="Remove Placed note from canvas"'
    )
  })

  it("offers an accessible Add alternative and disables dragging for viewers", () => {
    const props = {
      id: ID(1),
      title: "Activity",
      subtitle: "Checklist",
      visible: false,
      preview: createElement("p", null, "Actual data"),
      drag: { kind: "particle" as const, workspaceId: WORKSPACE, id: ID(1) },
      onPlace: () => {},
    }
    const editable = renderToStaticMarkup(
      createElement(ParticleLibraryTile, { ...props, disabled: false })
    )
    expect(editable).toContain('draggable="true"')
    expect(editable).toContain('aria-label="Add Activity to canvas"')
    const readOnly = renderToStaticMarkup(
      createElement(ParticleLibraryTile, { ...props, disabled: true })
    )
    expect(readOnly).toContain('draggable="false"')
    expect(readOnly).toContain('disabled=""')
  })
})
