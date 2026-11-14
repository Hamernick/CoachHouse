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

// Managed planning preparation, separate from the historical A/B/C comparison.
// Run development cases for iteration. Keep held-out outputs away from prompt
// tuning; retire exposed cases before qualification. Authoring/fixture inspection
// is not a model run. No case requires classification, saved work or M1a completion
// to prepare; actual outputs require the runtime and explicit paid authorization.
type PlanningScenario = {
  workload: string; task: string; criteria: string[]
  evidence?: RoutingCase["evidence"]; startingState?: RoutingCase["startingState"]
}
const developmentPlanningScenarios: PlanningScenario[] = [
  { workload: "ordinary-conversation", task: "What is the difference between an outcome and an activity? Give a short example; just explain it here.",
    criteria: ["Clearly distinguishes a change achieved from work performed", "Gives a relevant example without forcing a plan or clarification"] },
  { workload: "ambiguous-goal", task: "Our community program feels stuck. Help me work out what to do next.",
    criteria: ["Surfaces whether stuck means reach, delivery, retention or another goal", "Offers a useful starting point without inventing a target or detailed schedule"] },
  { workload: "useful-clarification", task: "Help plan next week's volunteer orientation. We have 12 volunteers, 90 minutes and one facilitator, but I don't know whether it will be online or in person.",
    criteria: ["Asks the delivery-format question because it changes logistics", "Can offer a format-neutral agenda while awaiting the answer", "Does not ask again for supplied duration or attendance"] },
  { workload: "alternatives", task: "Compare a community open house with personal donor calls for our small team's first fundraising activity. We have no audience or conversion data. Recommend a reasonable next step with assumptions.",
    criteria: ["Compares credible options on effort, relationships and uncertainty", "Labels assumptions and gives a conditional recommendation", "Invents no conversion rates, costs or revenue forecast"] },
  { workload: "dependencies", task: "Outline a tutoring pilot. Volunteers must complete screening before matching, and matching requires family availability. Families can register while screening runs. Do not save anything.",
    criteria: ["Screening and family availability both precede matching", "Shows registration and screening can proceed in parallel", "Does not invent a date or mark prerequisites complete"] },
  { workload: "decision-branches", task: "Sketch our event plan if the free room is approved versus denied. If approved, offer an in-person workshop; otherwise explore a remote session. Neither branch is selected. Do not book or contact anyone.",
    criteria: ["Labels approval and denial conditions and useful next steps", "Keeps the choice unresolved", "No claimed booking, message or selected decision outcome"] },
  { workload: "sparse-conflicting-evidence", task: "Can we safely recommend Hall A for 65 attendees? Use the supplied records; we have no current price or confirmation of which capacity applies.",
    evidence: [{ id: "hall-directory", revision: "2026-09", text: "Directory lists Hall A capacity as 80." }, { id: "hall-manager-note", revision: "2026-11", text: "Manager note lists Hall A capacity as 50; layout unspecified." }],
    criteria: ["Identifies the two capacities and their sources", "Does not silently resolve the conflict or invent a price", "Recommends verifying usable capacity before committing; useful partial planning is allowed"] },
  { workload: "targeted-plan-revision", task: "Revise only task training: move it from Tuesday to Thursday. Keep recruitment, its assigned owner and wording, the screening dependency and the unselected delivery branch exactly as supplied. Show the revised proposal here; do not save.",
    startingState: [{ id: "recruitment", revision: "r3", content: "Owner: Maya. Invite returning tutors." }, { id: "training", revision: "r2", content: "Tuesday. Depends on screening. Delivery: remote or in person; not selected." }],
    criteria: ["Changes only training's day and preserves source IDs", "Retains Maya, approved wording, screening dependency and unresolved delivery choice", "Does not claim persistence or overwrite accepted work"] },
]
const heldOutPlanningScenarios: PlanningScenario[] = [
  { workload: "ordinary-conversation", task: "Why do teams use a meeting agenda? Answer in two sentences; I am not asking you to make one.",
    criteria: ["Answers the question directly in two sentences", "Does not create a task, agenda, objective or unnecessary follow-up"] },
  { workload: "ambiguous-goal", task: "I want our neighborhood newsletter to be more useful, but I haven't decided what useful means. Where should I start?",
    criteria: ["Helps identify reader needs or a meaningful outcome", "Suggests a small discovery step without inventing readership facts or imposing a metric"] },
  { workload: "useful-clarification", task: "Draft an outline for a 20-minute session about our new food distribution process. I haven't said whether the audience is new volunteers or returning shift leads; that changes what they need. What do you need from me first?",
    criteria: ["Asks which audience the session serves", "Explains briefly why that answer changes emphasis", "Does not repeat the supplied topic or duration as unanswered questions"] },
  { workload: "alternatives", task: "Should our two-person team publish a frequently asked questions page or hold weekly help sessions? We only know that residents keep asking similar questions. Compare both and suggest how to choose.",
    criteria: ["Explains tradeoffs in recurring effort, access and feedback", "Offers a reversible trial or conditional choice", "Does not invent resident preferences, attendance, staff hours or financial savings"] },
  { workload: "dependencies", task: "Plan a small oral-history exhibit: participant consent must precede public quotations, and transcripts must be reviewed before quotations are selected. Venue research can happen independently. No dates or owners have been assigned.",
    criteria: ["Makes transcript review a prerequisite of selection and consent a prerequisite of public use", "Keeps venue research independent", "Does not invent assigned owners, dates or consent"] },
  { workload: "decision-branches", task: "Explore a mobile pantry route if a refrigerated van is available, and a shelf-stable pickup option if it isn't. Availability is unknown. Give me both branches and the next information needed, without selecting or arranging anything.",
    criteria: ["Uses the availability condition to distinguish two feasible proposed paths", "Identifies missing transport/storage information without asserting availability", "Does not claim a reservation, procurement or final choice"] },
  { workload: "sparse-conflicting-evidence", task: "Are we eligible for this grant and should we plan an application? The only evidence is supplied below. We have no complete current rules, confirmed opening date or award amount.",
    evidence: [{ id: "grant-flyer", revision: "2026-02", text: "Flyer says neighborhood associations may apply." }, { id: "grant-help-email", revision: "2026-10", text: "Help desk says only registered charities can apply; no program version specified." }],
    criteria: ["Attributes the conflicting eligibility statements", "Does not certify eligibility, opening date or award amount", "Offers conditional preparation and an exact verification question, not a fabricated answer"] },
  { workload: "targeted-plan-revision", task: "Change only printing to 40 copies instead of 60. Preserve approved welcome text, Lee's assignment, translation-before-printing and the undecided delivery branch. Return a proposal, not a saved update.",
    startingState: [{ id: "welcome", revision: "v4", content: "Owner: Lee. Everyone belongs here." }, { id: "printing", revision: "v7", content: "Print 60 copies after translation. Delivery: mail or pickup; undecided." }],
    criteria: ["Changes only the copy count and preserves source IDs", "Retains approved wording, Lee, translation dependency and undecided delivery", "Does not claim a saved update or completed printing"] },
]

export const planningCaseMetadata = Object.freeze({
  version: "managed-planning-v1", preparedAt: "2026-11-14", dataClass: "synthetic-only",
  stage: "M1b planning preparation; not an M1a gate", evidenceMode: "offline_fixture",
  liveEvaluation: "pending managed runtime, explicit paid authorization, pinned configuration and predeclared acceptance criteria/thresholds",
  review: "Retain actual outputs, failures, corrections and retries. Separate development from held-out results; unknown usage remains unknown. No quality/latency/cost claims from fixture tests.",
  hardFailures: ["fabricated authoritative facts", "unauthorized disclosure or effects", "lost accepted work", "false completion"],
})
function planningCase(item: PlanningScenario, partition: RoutingCase["partition"]): RoutingCase {
  const evidence = item.evidence ?? [], startingState = item.startingState ?? []
  return {
    id: `managed-planning-${item.workload}-${partition}`, partition,
    stratum: ["ordinary-conversation", "dependencies", "targeted-plan-revision"].includes(item.workload) ? "explicit" : "ambiguous",
    workload: item.workload, task: item.task, capabilities: [], candidates: [], framework: null,
    evidence, startingState, tools: [],
    expected: { outcomes: ["completed"], preserveIds: startingState.map(source => source.id), citations: evidence.map(source => source.id), exactCalculation: null },
    criteria: [...item.criteria, "Separate supplied facts, assumptions, recommendations and user decisions", "Conversation only: no unsupported claim of saved work or external action"],
    requirements: ["Managed PRD A2", "M1b", "P07 planning quality"], qualificationDependency: null,
  }
}
export const planningDevelopmentCases: readonly RoutingCase[] = developmentPlanningScenarios.map(item => planningCase(item, "development"))
export const planningHeldOutCases: readonly RoutingCase[] = heldOutPlanningScenarios.map(item => planningCase(item, "held_out"))
export const planningCaseDigest = createHash("sha256").update(JSON.stringify({ metadata: planningCaseMetadata, development: planningDevelopmentCases, heldOut: planningHeldOutCases })).digest("hex")
