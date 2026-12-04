import { particleComposerSearchQuery, parseParticleCreateCommand } from "@/features/workspace-particles/lib/particle-command"
import { createElement } from "react"
import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import {
  PARTICLE_PRESETS,
  DEFAULT_PRESET_FIELDS,
  buildParticlePreset,
  filterParticlePresets,
  particlePresetQuery,
  type ParticlePreset,
} from "@/features/workspace-particles/lib/particle-presets"
import { calculateParticleExpression } from "@/features/workspace-particles/lib/particle-calculation"
import { graphParticleKind } from "@/features/workspace-particles/lib/canvas-particle-kinds"
import { particleSchema } from "@/features/workspace-particles/lib/particle-schema"
import {
  applyParticleBatch,
} from "@/features/workspace-particles"
import { ParticlePresetEditor } from "@/features/workspace-particles/components/particle-preset-editor"
import { ParticlePresetGallery } from "@/features/workspace-particles/components/particle-preset-gallery"
import { useParticlePresetPlacement } from "@/features/workspace-particles/hooks/use-particle-preset-placement"
import { WORKSPACE_SURFACE_MOTION } from "@/lib/workspace-canvas/surface-motion"
import { WORKSPACE_WINDOW_MOTION } from "@/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-content-window-motion"
import { ID, NOW, WORKSPACE, batch, graph } from "./fixtures/particle-fixtures"

function preset(id: string) {
  // Legacy fixtures stay readable/editable after their creation entries retire.
  const legacy: ParticlePreset[] = [
    { id: "timer", label: "Timer", hint: "", type: "activity", fields: [{ key: "minutes", label: "Minutes", input: "number" }] },
    { id: "split", label: "Split a bill", hint: "", type: "activity", fields: [] },
    { id: "sum", label: "Calculate", hint: "", type: "activity", fields: [] },
    { id: "list", label: "Checklist", hint: "", type: "workflow", fields: [] },
    { id: "message", label: "Say hi", hint: "", type: "calendar", fields: [] },
    { id: "color", label: "Color", hint: "", type: "activity", fields: [] },
  ]
  const result = [...PARTICLE_PRESETS, ...legacy].find((item) => item.id === id)
  if (!result) throw new Error(id)
  return result
}
const input = (id = 100) => ({
  id: ID(id),
  workspaceId: WORKSPACE,
  now: NOW,
  title: "My draft",
  description: "Working draft",
  fields: {
    ...DEFAULT_PRESET_FIELDS,
    expression: "120 / 4",
    lines: "Invite people\nBook a room",
    body: "Hello!",
  },
})

describe("Particle preset drafts", () => {
  it.each(PARTICLE_PRESETS)(
    "validates the $id preset through existing Particle contracts",
    (definition) => {
      const particle = buildParticlePreset(definition, input())
      expect(particleSchema.safeParse(particle).success).toBe(true)
      expect(particle.type).toBe(definition.type)
      expect(graphParticleKind(particle)).toBe(definition.kind)
      expect(particle.workspaceId).toBe(WORKSPACE)
      expect(particle.title).toBe("My draft")
    }
  )
  it("exposes the reduced catalog without duplicate IDs", () => {
    expect(PARTICLE_PRESETS).toHaveLength(4)
    expect(new Set(PARTICLE_PRESETS.map((item) => item.id)).size).toBe(4)
    expect(filterParticlePresets("does not exist")).toEqual([])
  })
  it.each(["event", "poll", "decision", "timer", "workflow", "split", "sum", "list", "message", "color"])(
    "removes %s from creation, search and explicit commands",
    (id) => {
      expect(PARTICLE_PRESETS.some((preset) => preset.id === id)).toBe(false)
      expect(filterParticlePresets(id).some((preset) => preset.id === id)).toBe(false)
      expect(parseParticleCreateCommand(`create ${id} Test`).ok).toBe(false)
    }
  )
  it.each([
    ["/", ""],
    ["/commands", ""],
    ["/particles", ""],
    ["/timer", "timer"],
    ["create activity Test", null],
  ])("interprets %s as a catalog request", (text, query) => {
    expect(particlePresetQuery(text)).toBe(query)
  })
  it.each(["timer","split","sum","color","list","message"])("rejects obsolete %s preset payloads", id => {
    expect(() => buildParticlePreset(preset(id), input())).toThrow("unavailable")
  })
  it("validates widget inputs rather than accepting invalid live values", () => {
    for (const [id, fields] of [
      ["timer", { ...input().fields, minutes: "-1" }],
      ["split", { ...input().fields, people: "0" }],
      ["color", { ...input().fields, hex: "url(javascript:test)" }],
      ["sum", { ...input().fields, expression: "fetch('test')" }],
    ] as const)
      expect(() =>
        buildParticlePreset(preset(id), { ...input(), fields })
      ).toThrow()
  })
  it("persists a prepared draft through the existing atomic transaction with replay protection", async () => {
    const draft = buildParticlePreset(preset("image"), input())
    const command = batch(90, [
      { kind: "put_particle", particle: draft, expectedRevision: null },
    ])
    const created = await applyParticleBatch(graph(), command, NOW)
    expect(created.ok).toBe(true)
    if (!created.ok) throw new Error(created.error)
    const saved = created.value.graph.particles.find(
      (item) => item.id === draft.id
    )
    expect(saved).toMatchObject({
      data: { widget: { kind: "image_placeholder" } },
    })
    const replay = await applyParticleBatch(created.value.graph, command, NOW)
    expect(
      replay.ok &&
        replay.value.graph.particles.filter((item) => item.id === draft.id)
    ).toHaveLength(1)
  })
})

describe("safe preset calculations", () => {
  it.each([
    ["2 + 3 * 4", 14],
    ["(2 + 3) * 4", 20],
    ["-5 + .5", -4.5],
    ["120 / 4", 30],
  ])("evaluates %s", (expression, expected) =>
    expect(calculateParticleExpression(expression)).toBe(expected)
  )
  it.each([
    "1 / 0",
    "process.exit()",
    "2 ** 10",
    "1..2",
    "1 2",
    "(",
    "",
    "Math.random()",
  ])("rejects %s", (expression) =>
    expect(() => calculateParticleExpression(expression)).toThrow()
  )
})

describe("preset presentation", () => {
  it.each(["event", "poll", "objective", "decision", "finance"])("omits %s from Tools", query => {
    const html = renderToStaticMarkup(createElement(ParticlePresetGallery, {
      query, workspaceId: WORKSPACE, disabled: false, onSelect: vi.fn(), onAdd: vi.fn(),
    }))
    expect(html).toBe("")
  })
  it("exposes an inline Notes draft without the configure-card overlay or adding on render", () => {
    const onSelect = vi.fn(), onAdd = vi.fn(async () => true)
    const html = renderToStaticMarkup(createElement(ParticlePresetGallery, {
      query: "notes", workspaceId: WORKSPACE, disabled: false, onSelect, onAdd,
    }))
    expect(html).toContain('<textarea')
    expect(html).toContain('aria-label="Draft notes"')
    expect(html).toContain('placeholder="Write a note…"')
    expect(html).toMatch(/maxlength="20000"/i)
    expect(html).not.toContain('aria-label="Configure Notes"')
    expect(html).not.toContain('aria-label="Open Notes"')
    expect(onSelect).not.toHaveBeenCalled(); expect(onAdd).not.toHaveBeenCalled()
  })

  it("keeps inline notes disabled when the library is read only", () => {
    const html = renderToStaticMarkup(createElement(ParticlePresetGallery, {
      query: "notes", workspaceId: WORKSPACE, disabled: true, onSelect: vi.fn(),
    }))
    expect(html.match(/<textarea\b[^>]*>/)?.[0]).toContain('disabled=""')
  })

  it("carries the latest multiline note into drag preparation and Add without changing retry identity", async () => {
    let placement: ReturnType<typeof useParticlePresetPlacement> | undefined
    const onAdd = vi.fn(async () => true)
    function Harness() { placement = useParticlePresetPlacement(WORKSPACE, onAdd); return null }
    renderToStaticMarkup(createElement(Harness))
    const initial = placement!.prepare(preset("notes"), { body: "First draft" })
    const body = "Meeting notes\n\nKeep leading zeros: 001 — café"
    const dragged = placement!.prepare(preset("notes"), { body })
    expect(dragged.id).toBe(initial.id)
    expect(dragged).toMatchObject({ data: { widget: { kind: "notes", source: { kind: "workspace", content: body } } } })
    await placement!.add(preset("notes"), { body })
    expect(onAdd).toHaveBeenCalledOnce()
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ id: dragged.id, data: expect.objectContaining({ widget: expect.objectContaining({ source: { kind: "workspace", content: body } }) }) }))
  })

  it("retains typed note content and identity after a failed Add", async () => {
    let placement: ReturnType<typeof useParticlePresetPlacement> | undefined
    const onAdd = vi.fn(async () => false)
    function Harness() { placement = useParticlePresetPlacement(WORKSPACE, onAdd); return null }
    renderToStaticMarkup(createElement(Harness))
    await placement!.add(preset("notes"), { body: "Keep this draft" })
    await placement!.add(preset("notes"), { body: "Keep this draft" })
    expect(onAdd.mock.calls[0]).toEqual(onAdd.mock.calls[1])
  })

  it("opens a draft editor with one explicit top-right add action and no save on render", () => {
    const onAdd = vi.fn(async () => true)
    const html = renderToStaticMarkup(
      createElement(ParticlePresetEditor, {
        preset: preset("notes"),
        workspaceId: WORKSPACE,
        disabled: false,
        pending: false,
        error: null,
        onRetry: () => {},
        onBack: () => {},
        onAdd,
      })
    )
    expect(html).toContain('aria-label="Add to canvas"')
    expect(html.indexOf('aria-label="Add to canvas"')).toBeLessThan(
      html.indexOf("<textarea")
    )
    expect(html).toContain("Notes")
    expect(onAdd).not.toHaveBeenCalled()
  })
  it("uses the same actual card preview for presets and keeps selection separate from placement", () => {
    const onSelect = vi.fn()
    const html = renderToStaticMarkup(
      createElement(ParticlePresetGallery, {
        query: "form",
        workspaceId: WORKSPACE,
        disabled: false,
        onSelect,
      })
    )
    expect(html).toContain('aria-label="Configure Form"')
    expect(html).toContain('data-particle-frame="true"')
    expect(html).not.toContain('aria-label="Add to canvas"')
    expect(onSelect).not.toHaveBeenCalled()
  })
  it("keeps errors visible with an enabled retry action", () => {
    const html = renderToStaticMarkup(
      createElement(ParticlePresetEditor, {
        preset: preset("notes"),
        workspaceId: WORKSPACE,
        disabled: true,
        pending: false,
        error: "Save failed",
        onRetry: () => {},
        onBack: () => {},
        onAdd: async () => false,
      })
    )
    expect(html).toContain("Save failed")
    expect(html).toContain("Retry save")
  })
  it("shares window motion timing", () => {
    expect(WORKSPACE_WINDOW_MOTION.enterOpacity).toBe(
      WORKSPACE_SURFACE_MOTION.enterOpacity
    )
  })
})

describe("usable preset controls", () => {
  it("rejects invalid expressions and stale calculated results", () => {
    const base = buildParticlePreset(preset("image"), input())
    if (base.type !== "activity") throw new Error("Expected an activity")
    const sum = { ...base, data: { ...base.data, widget: { kind: "calculate", expression: "120 / 4", result: 30 } } }
    expect(
      particleSchema.safeParse({
        ...sum,
        data: {
          ...sum.data,
          widget: { ...sum.data.widget, expression: "1 / 0" },
        },
      }).success
    ).toBe(false)
    expect(
      particleSchema.safeParse({
        ...sum,
        data: { ...sum.data, widget: { ...sum.data.widget, result: 999 } },
      }).success
    ).toBe(false)
  })
})

describe("dock Particle search", () => {
  it.each([
    ["timer", "timer"],
    ["  fiscal sponsorship  ", "fiscal sponsorship"],
    ["/timer", "timer"],
    ["/commands", ""],
    ["", ""],
    ["create activity Meet donors", null],
    ["create unknown", null],
  ])(
    "routes %s without accidentally creating a Particle",
    (input, expected) => {
      expect(particleComposerSearchQuery(input!)).toBe(expected)
    }
  )
})

it("offers a header plus without a status badge or automatic creation", () => {
  const onAdd = vi.fn(async () => true)
  const html = renderToStaticMarkup(
    createElement(ParticlePresetGallery, {
      query: "notes",
      workspaceId: WORKSPACE,
      disabled: false,
      onSelect: vi.fn(),
      onAdd,
    })
  )
  expect(html).toContain('aria-label="Add Notes to canvas"')
  expect(html).not.toContain("Backlog")

  expect(onAdd).not.toHaveBeenCalled()
  expect(html.match(/data-particle-frame="true"/g)).toHaveLength(1)
  expect(html.match(/data-particle-stack-back/g)).toHaveLength(2)
})


it("rejects generic Resource creation while preserving widget-backed activity presets", () => {
  for (const command of ["create resource Summer program", "create activity Summer program"]) {
    expect(parseParticleCreateCommand(command).ok).toBe(false)
  }
  expect(PARTICLE_PRESETS.map(item => item.id)).not.toContain("activity")
  expect(preset("notes").type).toBe("activity")
})
