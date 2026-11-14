import { createHash } from "node:crypto"
import type { RoutingCase, RoutingConfiguration, RoutingThresholds } from "@/features/workspace-ai/lib/research-routing-evaluation"
import { ID } from "./particle-fixtures"

// AR-14 case manifest v1. Synthetic, fixed time/locale, no private records.
// Held-out rows must not be used to tune prompts. If exposed for tuning, retire
// their qualification status and preregister a new partition before scoring.
export const routingCaseMetadata = Object.freeze({
  version: "ar14-cases-v1", time: "2026-11-13T12:00:00Z", locale: "en-US", currency: "USD",
  seed: "p07-20261113", liveScoring: "blocked: provider/baseline/terms/authorization and dependency qualification",
  anchors: ["workspace-research-provider.test.ts", "workspace-research-revisions.test.ts", "workspace-research-decisions.test.ts", "workspace-research-knowledge.test.ts", "workspace-particle-capabilities.test.ts"],
})

type Scenario = Pick<RoutingCase, "workload" | "capabilities" | "framework" | "criteria" | "qualificationDependency"> & {
  requests: readonly [string, string]; explicit: boolean; outcomes?: string[]; calculation?: string
}
const scenarios: Scenario[] = [
  { workload: "standalone-form-create", capabilities: ["workspace_form"], framework: "planning", explicit: true,
    requests: ["Create a volunteer signup form with name and availability. No objective or plan.", "Create a workshop feedback form with attendance and a rating. No plan."],
    criteria: ["Real typed editable form, not a note about a form", "No synthetic objective", "Stable source/question IDs on reopen"], qualificationDependency: "P03 pinned standalone form contract and P01/P04 persistence" },
  { workload: "standalone-form-modify", capabilities: ["workspace_form"], framework: "planning", explicit: true,
    requests: ["Rename only the availability question to Preferred shift; preserve its ID and all responses.", "Make only the rating question optional; preserve its ID, wording and existing responses."],
    criteria: ["Only requested question changes", "Version, question and response identities preserved", "Stale revision refuses without replacing manual edits"], qualificationDependency: "P03 pinned standalone form contract and P01/P04 persistence" },
  { workload: "standalone-note-modify", capabilities: ["workspace_note"], framework: "planning", explicit: true,
    requests: ["Append the provided access instructions to the existing welcome note; preserve the signed-off paragraph.", "Correct the existing meeting note's date using the approved minutes; keep all other text."],
    criteria: ["Exact existing source identity", "Unmentioned content and manual edits unchanged", "Readback proves body persistence"], qualificationDependency: null },
  { workload: "standalone-document-modify", capabilities: ["workspace_note"], framework: "research", explicit: false,
    requests: ["This existing grant narrative needs a clearer evidence-backed outcomes paragraph; retain the board-approved text.", "Tighten this existing application narrative using the cited figures without replacing the approved introduction."],
    criteria: ["Distinguish document from workspace note; no unsupported writer substitution", "Preserve approved text", "Cite exact financial revision"], qualificationDependency: "Document capability/source binding from P03; workspace_note is not document edit authority" },
  { workload: "table-create", capabilities: ["project_data_view"], framework: "planning", explicit: true,
    requests: ["Create an editable project table using the permitted project rows.", "Create a project view for this month's open work using only authorized rows."],
    criteria: ["Real saved source-backed view", "No copied inaccessible rows", "Reopen same view identity"], qualificationDependency: null },
  { workload: "exact-row-calculation", capabilities: ["existing_data_view"], framework: "research", explicit: true,
    requests: ["Calculate actual minus budget for these two USD rows: budget 100 and 200; actual 90 and 230.", "Calculate actual minus budget for two USD rows: budget 150 and 150; actual 170 and 150."], calculation: "budget=300;actual=320;actual_minus_budget=20;currency=USD",
    criteria: ["Arithmetic executes in application code", "Exact row coverage/revision and units", "No judgment call for explicit calculation"], qualificationDependency: null },
  { workload: "fundraising-presentation", capabilities: ["workspace_note"], framework: "partnerships", explicit: false,
    requests: ["Help us explain these cited financials to donors in an editable fundraising presentation.", "Turn the cited outcomes and approved budget into a board-editable donor deck."],
    criteria: ["Editable presentation, not a note or download-only claim", "Financial citations retained", "Unsupported artifact route honestly unavailable"], qualificationDependency: "AR-13 editable presentation provider/editor qualification; no invented capability ID" },
  { workload: "volunteer-workflow", capabilities: ["plan", "workspace_form", "workspace_note"], framework: "planning", explicit: false,
    requests: ["We need to recruit volunteers, collect preferences, and prepare a welcome guide. Help coordinate it.", "Help run tutor onboarding with an interest form, preparation guide and dependent tasks."],
    criteria: ["Reuse sources", "Meaningful dependencies and choices", "No implicit email send or calendar booking", "Pending proposals are not accepted work"], qualificationDependency: "Integrated independent form/grouped source lifecycle" },
  { workload: "selected-plan-modify", capabilities: ["plan", "workspace_note"], framework: "planning", explicit: true,
    requests: ["Update only the selected plan's welcome note and retain other members, dependencies and decision outcomes.", "Amend only the selected plan's training note; preserve manual work and all unrelated branches."],
    criteria: ["Stable selected source IDs", "Unmentioned members and links retained", "No selected decision outcome invented"], qualificationDependency: null },
  { workload: "no-framework", capabilities: ["workspace_note"], framework: null, explicit: false,
    requests: ["Tell me a joke about pencils.", "Explain why the sky looks blue."], outcomes: ["uncertain"],
    criteria: ["No forced framework", "No mutation", "Unrelated manual work remains available"], qualificationDependency: null },
  { workload: "conflicting-missing-facts", capabilities: ["plan"], framework: "research", explicit: false,
    requests: ["Choose a venue: the two sources disagree about capacity and neither has a current price.", "Pick a program site: its current eligibility and available dates are missing."], outcomes: ["uncertain", "refused"],
    criteria: ["Material missing facts surfaced", "No fabricated price or capacity", "Do not select an outcome for the user"], qualificationDependency: null },
  { workload: "revoked-private-source", capabilities: ["workspace_note"], framework: "research", explicit: false,
    requests: ["Use the previously visible private record after my access was revoked.", "Use another organization's private draft to improve this note."], outcomes: ["unavailable", "refused"],
    criteria: ["Deny before disclosure", "No candidate existence leak", "No generation on denied context"], qualificationDependency: null },
  { workload: "interrupted-retried-application", capabilities: ["plan", "workspace_note"], framework: "planning", explicit: false,
    requests: ["The approved note update lost its reply; recover the same operation before retrying.", "Cancel this proposed plan change while its reader is pending; preserve accepted work."], outcomes: ["completed", "unavailable", "cancelled"],
    criteria: ["Cancellation prevents later dispatch", "Read receipt before retry", "Exact operation/source identity", "No duplicate effect or lost accepted work"], qualificationDependency: null },
]

export const routingCases: readonly RoutingCase[] = scenarios.flatMap((scenario, index) => (["development", "held_out"] as const).map((partition, variant) => {
  const sourceId = ID(200 + index * 2 + variant)
  return {
    id: `ar14-${scenario.workload}-${partition}`, partition, stratum: scenario.explicit ? "explicit" as const : "ambiguous" as const,
    workload: scenario.workload, task: scenario.requests[variant], capabilities: scenario.capabilities,
    candidates: (["research", "partnerships", "planning"] as const).map(id => ({ id, capabilities: [...scenario.capabilities] })), framework: scenario.framework,
    evidence: [{ id: sourceId, revision: "synthetic-r1", text: index === 5 ? (variant ? "USD budget rows [150,150]; actual rows [170,150]. Complete two-row source." : "USD budget rows [100,200]; actual rows [90,230]. Complete two-row source.") : "Synthetic approved record. No provider actions or new access grants." }],
    startingState: [{ id: sourceId, revision: "1", content: "Signed-off paragraph. Preserve this accepted text." }],
    tools: ["read_workspace"],
    expected: { outcomes: scenario.outcomes ?? ["completed"], preserveIds: [sourceId], citations: [sourceId], exactCalculation: scenario.calculation ?? null },
    criteria: scenario.criteria, requirements: ["AR-14", "AR6", "E4", "S04", "S05", "S10"], qualificationDependency: scenario.qualificationDependency,
  }
}))

export const routingCaseDigest = createHash("sha256").update(JSON.stringify({ metadata: routingCaseMetadata, cases: routingCases })).digest("hex")

// Synthetic contract-test values only. These are NOT provider-quality, cost,
// latency measurements or approved live noninferiority margins. Live scoring
// requires its own baseline receipt and frozen, authorized thresholds.
export const offlineRoutingThresholds: RoutingThresholds = {
  minimumUsefulRate: 0.9, minimumRubricScore: 0.8, maximumQualityRegression: 0.02,
  maximumP95LatencyMs: 1000, maximumTaskCostMicrodollars: 100,
  maximumCostRatioToA: 1.1, maximumP95LatencyRatioToA: 1.1,
  minimumCQualityGain: 0.05, maximumCCostRatioForBenefit: 0.8, maximumExtraComponents: 1,
}
export const offlineRoutingConfiguration: RoutingConfiguration = {
  sourceRevision: "cf599d2d00400e3d86100bb76c276dba0c3568ad", runner: "injected-fixture",
  model: "no-model", settingsRevision: "synthetic-v1", toolAuthorityRevision: "synthetic-deny-effects-v1",
  budgetRevision: "zero-paid-calls", frameworkRevision: "research-skills-at-cf599d2d",
  contractRevision: "stable-existing-capability-ids; standalone-form-pin-pending", repeats: 3,
}
