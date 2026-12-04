import { expect, it } from "vitest"
import { applyParticleBatch } from "@/features/workspace-particles"
import { batch, graph, NOW, particle } from "./fixtures/particle-fixtures"

it("rejects recreation of the deleted tutorial sample", async () => {
  const base = particle(18)
  if (base.type !== "activity") throw new Error("Expected activity")
  const sample = { ...base, data: { ...base.data, widget: {
    kind: "canvas_component" as const, component: "tutorial" as const, sample: true as const,
    step: 0, completed: false, body: "Sample guided tour.",
  } } }
  const result = await applyParticleBatch(graph([]), batch(210, [
    { kind: "put_particle", expectedRevision: null, particle: sample },
  ]), NOW)
  expect(result).toMatchObject({ ok: false, code: "invalid" })
})
