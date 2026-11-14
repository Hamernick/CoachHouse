import { z } from "zod"
import type { getParticleCapabilityCatalog } from "@/features/workspace-particles"
import { researchSkills } from "./research-skills"

export type JudgmentCapabilityId = ReturnType<typeof getParticleCapabilityCatalog>["entries"][number]["id"]
export type ResearchFrameworkId = keyof typeof researchSkills
const capabilityIds = ["plan", "workspace_note", "workspace_form", "project_data_view", "existing_data_view"] as const satisfies readonly JudgmentCapabilityId[]
const frameworkIds = ["research", "partnerships", "planning"] as const satisfies readonly ResearchFrameworkId[]
const candidateSchema = z.strictObject({ id: z.enum(frameworkIds), capabilities: z.array(z.enum(capabilityIds)).min(1).max(5) })
const inputSchema = z.strictObject({
  task: z.string().min(1).max(6000),
  candidates: z.array(candidateSchema).max(3),
  explicitFramework: z.enum(frameworkIds).nullable(),
  explicitCommand: z.boolean(),
})
export type JudgmentInput = z.infer<typeof inputSchema>
const responseSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("chosen"), frameworkId: z.enum(frameworkIds), confidence: z.number().min(0).max(1), runnerUpConfidence: z.number().min(0).max(1) }),
  z.strictObject({ status: z.literal("uncertain") }),
  z.strictObject({ status: z.literal("refused") }),
  z.strictObject({ status: z.literal("unavailable") }),
])
type UnavailableReason = "cancelled" | "deadline" | "access_changed" | "no_candidates" | "provider_unavailable" | "invalid_input" | "invalid_response" | "provider_error" | "budget_unavailable"
export type JudgmentResult = (
  | { status: "chosen"; frameworkId: ResearchFrameworkId; route: "explicit" | "judgment" }
  | { status: "uncertain"; reason: "none" | "ambiguous" | "explicit_bypass" }
  | { status: "refused" }
  | { status: "unavailable"; reason: UnavailableReason }
) & { calls: 0 | 1 }

/** Local safety bounds, not calibrated provider-quality claims. One dispatch,
 * no repair, retry, automatic fallback, persistence or execution authority. */
export const judgmentLimits = Object.freeze({ inputBytes: 12_000, outputBytes: 2048, deadlineMs: 5000, minimumConfidence: 0.8, minimumMargin: 0.15 })
export type JudgmentDependencies = {
  signal: AbortSignal
  // Server-owned callbacks. Never bind these to model/caller-supplied grants.
  canUse: (capability: JudgmentCapabilityId, signal: AbortSignal) => Promise<boolean>
  isCurrent: (signal: AbortSignal) => Promise<boolean>
  // Reserve through the existing accounting owner before a real dispatch.
  // Adapter availability/terms/data authorization are checked by its owner.
  admit: (signal: AbortSignal) => Promise<boolean>
  invoke?: (request: Readonly<{ task: string; candidates: readonly z.infer<typeof candidateSchema>[] }>, signal: AbortSignal) => Promise<string>
}

/** The task must already be minimized and authorized by the context owner.
 * Candidate IDs are filtered here; arbitrary records/labels are not accepted.
 * This seam is not connected to the application runtime or any external API. */
export async function judgeResearchFramework(input: JudgmentInput, dependencies: JudgmentDependencies): Promise<JudgmentResult> {
  let calls: 0 | 1 = 0
  const unavailable = (reason: UnavailableReason): JudgmentResult => ({ status: "unavailable", reason, calls })
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success || new TextEncoder().encode(JSON.stringify(parsed.data)).length > judgmentLimits.inputBytes)
    return unavailable("invalid_input")
  const request = parsed.data
  if (new Set(request.candidates.map(candidate => candidate.id)).size !== request.candidates.length ||
      request.candidates.some(candidate => new Set(candidate.capabilities).size !== candidate.capabilities.length)) return unavailable("invalid_input")
  if (dependencies.signal.aborted) return unavailable("cancelled")
  const controller = new AbortController()
  let stopReason: "cancelled" | "deadline" | undefined
  let stop!: (value: JudgmentResult) => void
  const stopped = new Promise<JudgmentResult>(resolve => { stop = resolve })
  const abort = (reason: "cancelled" | "deadline") => {
    stopReason = reason
    controller.abort()
    stop(unavailable(reason))
  }
  const cancel = () => abort("cancelled")
  dependencies.signal.addEventListener("abort", cancel, { once: true })
  const timer = setTimeout(() => abort("deadline"), judgmentLimits.deadlineMs)
  const signal = controller.signal
  const allowed = async (candidate: z.infer<typeof candidateSchema>) => {
    for (const capability of candidate.capabilities) {
      if (signal.aborted || !await dependencies.canUse(capability, signal)) return false
    }
    return !signal.aborted
  }
  const work = async (): Promise<JudgmentResult> => {
    try {
      if (!await dependencies.isCurrent(signal)) return unavailable("access_changed")
      if (signal.aborted) return unavailable(stopReason!)
      const candidates: z.infer<typeof candidateSchema>[] = []
      for (const candidate of request.candidates) if (await allowed(candidate)) candidates.push(candidate)
      if (signal.aborted) return unavailable(stopReason!)
      if (!candidates.length) return unavailable("no_candidates")
      if (request.explicitCommand || request.explicitFramework) {
        const chosen = candidates.find(candidate => candidate.id === request.explicitFramework)
        if (request.explicitFramework && !chosen) return unavailable("no_candidates")
        if (!await dependencies.isCurrent(signal) || (chosen && !await allowed(chosen))) return unavailable("access_changed")
        if (signal.aborted) return unavailable(stopReason!)
        return chosen ? { status: "chosen", frameworkId: chosen.id, route: "explicit", calls } : { status: "uncertain", reason: "explicit_bypass", calls }
      }
      if (!dependencies.invoke) return unavailable("provider_unavailable")
      if (!await dependencies.admit(signal)) return unavailable("budget_unavailable")
      if (signal.aborted) return unavailable(stopReason!)
      // Admission may wait; recheck all disclosure immediately before dispatch.
      if (!await dependencies.isCurrent(signal)) return unavailable("access_changed")
      for (const candidate of candidates) if (!await allowed(candidate)) return unavailable("access_changed")
      if (signal.aborted) return unavailable(stopReason!)
      calls = 1
      const raw = await dependencies.invoke(Object.freeze({ task: request.task, candidates: Object.freeze(candidates.map(candidate => Object.freeze({ ...candidate, capabilities: [...candidate.capabilities] }))) }), signal)
      if (signal.aborted) return unavailable(stopReason!)
      if (!await dependencies.isCurrent(signal)) return unavailable("access_changed")
      for (const candidate of candidates) if (!await allowed(candidate)) return unavailable("access_changed")
      if (signal.aborted) return unavailable(stopReason!)
      if (typeof raw !== "string" || new TextEncoder().encode(raw).length > judgmentLimits.outputBytes) return unavailable("invalid_response")
      let decoded: unknown
      try { decoded = JSON.parse(raw) } catch { return unavailable("invalid_response") }
      const response = responseSchema.safeParse(decoded)
      if (!response.success) return unavailable("invalid_response")
      const result = response.data
      if (result.status === "unavailable") return unavailable("provider_unavailable")
      if (result.status === "refused") return { status: "refused", calls }
      if (result.status === "uncertain") return { status: "uncertain", reason: "none", calls }
      if (!candidates.some(candidate => candidate.id === result.frameworkId)) return unavailable("invalid_response")
      if (result.confidence < judgmentLimits.minimumConfidence || result.confidence - result.runnerUpConfidence < judgmentLimits.minimumMargin)
        return { status: "uncertain", reason: "ambiguous", calls }
      return { status: "chosen", frameworkId: result.frameworkId, route: "judgment", calls }
    } catch {
      // Never disclose provider text, exception details or removed candidates.
      return unavailable(stopReason ?? "provider_error")
    }
  }
  try { return await Promise.race([work(), stopped]) }
  finally { clearTimeout(timer); dependencies.signal.removeEventListener("abort", cancel) }
}
