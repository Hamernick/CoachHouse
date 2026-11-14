# Superseded PRD execution snapshot — part 2

Historical evidence only. Managed-agent PRD section 11 and Appendix B supersede all build queues, runtime instructions and ownership claims below. Original body SHA256 `9e8052fa378d017dac7a7da9e6fd2456104642cbf5fb164a2b35b9a1fdee7baf`.

<!-- ORIGINAL BODY START -->
| Proposal review | Existing plan proposals use `pending`, `accepted`, `rejected`. Stale/unsupported are derived applicability conditions. Only the organization owner can review plan proposals under current rules. Generation completion never supplies review authority. |
| Application / effect | Track each canonical operation's identity, expected revision and outcome: not attempted, in flight, confirmed, rejected/conflicted, or unknown. These are semantic outcomes to map onto existing receipts, not a demand for a universal table. Partial completion across writers remains visible. |

**Current staging behavior:** `researchPlanOperations` adds new Particles and a pending proposal to the graph; it can also reveal existing hidden members. Accepted plan contents remain unchanged. Therefore “Add proposal” is an authorized graph write, not merely opening a preview. The shared contract must distinguish a run-only preview, saved proposed artifacts and owner-accepted work. Proposed artifacts must not count as accepted progress or become public automatically. Rejecting a proposal does not authorize deleting records that have acquired other references; cleanup requires its own ownership-aware command.

#### H3. Allowed lifecycle

| Transition | Guard and resulting behavior |
| --- | --- |
| Submit → admitted | Validate H1; bind immutable request identity and policy snapshot; reserve/claim once. Replays read existing state. |
| Admitted → context gathering | Discover only enabled, authorized capabilities and relevant source summaries. Read needed detail on demand; retain evidence identity/revision/completeness. Existing work is considered before proposing duplicates. |
| Context → generation | Supply the objective, explicit constraints, selected scope, relevant evidence, allowed output schemas and tools. Model may use authorized discovery tools within budget. A preset chain of model calls is not mandatory. |
| Generation → validation | Parse typed output; check capability/schema version, references, local keys, relationship meaning, scope preservation, limits and evidence binding. No invalid fragment enters canonical storage. |
| Invalid → repair or failure | Allow at most one model repair using bounded validation errors, only if the configured round/time/spend budget has capacity. Do not perform a fresh search loop or exceed the reservation to repair. If repair is unavailable or fails, preserve user input and return a recoverable failure. October30 local implementation adds this policy to the existing research provider: one tool-free repair inside the current reservation, bounded fixed validation feedback, fresh source/cancellation/deadline checks and complete revalidation. Refused/incomplete/failed provider responses, uncertain usage and server evidence-metadata errors do not trigger repair. General planner/live quality qualification remains open. |
| Valid → saved run result | Persist the result/terminal receipt before reporting it ready. Settle/reconcile usage through existing accounting. A result may be a useful proposal, authorized read result, clarification, or explicit unsupported capability; do not force every request into a plan. |
| Ready → preview/revision | Show supported outputs and scoped changes. Follow-up editing uses the selected result/target version; it does not overwrite accepted work. If a new paid run is needed, it receives a new identity and approved budget. |
| Preview → save proposal | Current research saves proposed Particles and pending plan proposal via O2/O1. New-objective and cross-output paths must explicitly map which artifacts this operation writes. Persist only authorized reviewed content; no implied publication or execution. |
| Pending → accept/reject | Owner review uses the latest pending proposal and current source/base revisions. Editing changes the reviewed content/version. Stale/conflicting content requires a new preview before acceptance. Saving or generating a proposal does not accept it. |
| Authorized output change → apply | Bind authorization to the exact output/command payload and revisions. Call its canonical writer; permissions and availability are rechecked immediately before the effect. A user's explicit supported edit request can authorize that scoped edit; do not add redundant confirmation unless the command requires review. |
| Apply → confirm/reconcile | Confirm canonical result/receipt and return new source revisions. On uncertain outcome, read/reconcile before retrying the same operation. Never substitute a regenerated plan, duplicate object or new request identity to bypass uncertainty. |

The model may decide which permitted information to inspect and how to propose a plan. It may not decide that approval happened, invent a tool, bypass a guard, or declare work complete. Skills supply bounded guidance; they cannot change these transitions.

#### H4. Plan and change semantics

- **Useful plan:** identify the intended outcome, constraints, necessary outputs, dependencies and unresolved decisions. Add people, dates, risks or resources only when relevant. Prefer a small coherent structure over an exhaustive checklist; honor D2 time/work/both/ongoing modes without inventing a required completion metric.
- **Reuse:** cite existing authorized records by canonical identity. Newly proposed items use local keys; the application resolves them to stable IDs within the confirmed operation/receipt. Generation cannot choose storage IDs or alias a denied record.
- **Focused change:** enumerate affected targets/fields/memberships/links and preserve unmentioned work. Distinguish removing a membership, hiding a placement and deleting a source. A request to remove something from a plan does not authorize global deletion.
- **Existing relationship replacement:** current research replaces incoming unconditional links for mentioned items and outgoing conditional links for declared decisions. A generic “unmentioned work remains” promise is insufficient: show the resulting link diff and explicitly retain required links in those replacement sets. Do not silently drop a prerequisite because it was omitted from a generated fragment.
- **Capability limits:** expose only implemented actions for an output. A proposed unsupported future component is labeled unavailable/proposal-only and cannot render a pretend working form/table/button. An enabled capability has a versioned reader, renderer and authorized writer where needed.
- **Validation order:** structural schema → target/reference identity → source access/revisions → capability support → graph/domain semantics → consequence-specific authorization → canonical writer → result/readback. Repeat time-sensitive checks at application; generation-time validation cannot replace them.
- **Source grounding:** bind claims to evidence; distinguish authored goals, assumptions, inferred recommendations and confirmed facts. Strict JSON makes structure predictable, not statements true. Missing/truncated sources cannot be represented as fully read.
- **No automatic execution:** acceptance of a plan defines work; it does not send messages, submit forms, spend money, publish or mark tasks done. Those effects require their own enabled tool contract and authorization.

#### H5. Revision, concurrency and multi-output application

A run records its original scope and revision baseline. A new selection does not retarget that run. Concurrent read/generation work may coexist within quotas, but changes to the same source are serialized or rejected through its existing revision contract.

Before applying a result, resolve current actor/access and compare affected sources, target and capability versions. A changed permission fails closed. A changed target/source produces a conflict with the draft preserved. Refresh/rebase must produce a new validated preview; never silently rewrite an old reviewed command. If a source writer supports safe nonoverlapping reconciliation, preserve that owner-specific behavior and prove it independently; do not introduce a generic merge bypass.

For a request involving several owners:

1. Identify operation dependencies and exact payloads before starting writes.
2. Use one existing transaction only where that owner actually guarantees atomicity.
3. Apply dependent operations only after their prerequisites have confirmed identities/revisions.
4. Persist/recover each effect's receipt; report partial success precisely.
5. Retry only unconfirmed operations after reconciliation. Do not recreate confirmed outputs.
6. Do not delete or roll back successful shared work automatically. Compensation is a separately authorized, revision-aware command.

Generating a new version of a proposal does not alter the accepted plan or erase earlier review provenance. Do not allow an old stream/result to overwrite a newer draft or clear another operation's pending state.

#### H6. Stop, disconnect and resume

| Event | Required behavior / existing limit |
| --- | --- |
| User selects Stop | Request cancellation for that run; stop dispatching new model/tool work. Show “Stopping” until terminal state or reconciliation is known. Cancellation is best effort for already dispatched provider work; it cannot promise zero cost. Current provider checks cancellation between rounds and custom calls, not continuous in-stream provider abortion. |
| Network disconnect or hidden view | Does not prove cancellation or failure. Preserve a scoped run identifier and user draft. On reconnect/open, read authorized server state; do not automatically start another provider request. Hidden views do not need an idle polling loop. |
| Provider timeout / lost terminal response | Record or reconcile the known provider/run identity. Unknown cost remains unconfirmed, not measured zero. Existing accounting recovery must remain usable when generation is disabled. |
| Resume | First recover terminal result, in-progress status, receipts and applicability. Existing request-bound research has no proven arbitrary mid-loop durable continuation. If generation cannot resume, settle/reconcile it, then offer a new authorized run rather than pretending the old call can continue. |
| Clarification | Keep the result and context references; wait without holding an active provider loop. Answered clarification starts or resumes work only through a defined admission path. Do not reserve spend indefinitely while waiting for human input. |
| Account/org/canvas change | Detach obsolete UI results, clear inaccessible content and cancel local subscriptions. Server work remains associated with its original identity; never replay under the new actor. Access is rechecked before restoring results. |
| Cancel during application | Stop starting subsequent effects. A committed write remains committed; a dispatched write may be unknown until readback. Cancellation is not rollback. Preserve confirmed outputs and pending reconciliation. |

Run recovery is not organizational memory. Provider-managed conversation state is not canonical Coach House data or proof of current permission. K1–K9 defines context and memory policy separately; L1–L7 defines operation/event recovery.

#### H7. Bounds and accounting

The table below is a **November5 source-inspected research configuration**, not provider qualification or universal product pricing. `server/research-config.ts`, `server/research-provider-request.ts`, `server/research-provider.ts` and their versioned tariff/contract are authoritative configuration sources. Dated capacity specimens below retain their original configuration and are historical, not current measurements:

| Bound | Inspected baseline | Shared harness rule |
| --- | --- | --- |
| Generation loop | `research-config.ts`: 3 provider rounds; `research-provider.ts`: shared 90-second abort deadline and SDK retries disabled | Every run binds finite rounds, calls and wall time. Repair consumes the same budget. No unbounded reflection or recursive delegation. |
| Discovery | At most 8 custom tool calls; optional public research permits 1 separately configured search | Account for all tool calls and prices. External lookup requires its processing/disclosure policy, not merely a prompt instruction. |
| Context/output | 20,000-byte whole serialized provider request; 3,000 output tokens per private response or 1,500 for the optional public-research configuration; request prompt max 2,000 characters | Budget source content before calls. Typed truncation indicators preserve meaning; do not silently clip required plan members or review targets. Larger limits require measured changes to validation/configuration. |
| Result shape | Up to 12 generated items and 40 sources; strict local-key/reference/branch checks | Advertise actual capability limits. Return an explicit partial/blocked result if the request cannot fit; no automatic paid continuation or hidden truncation. |
| Cost | Tariff-bound reservation; configured ceiling checks of 125 credits and 250,000 provider microdollars; actual quote computed from configuration | Preserve approved cap/funding route. Check remaining budget before new work; no silent top-up, new provider or paid fallback. D6 determines enabled product policy. |
| Completion | Terminal result receipt precedes settlement; failed/canceled current runs charge members zero while provider costs still matter | Keep generation result, member charge and provider-cost certainty separate. Preserve existing policy until D6 explicitly changes it; do not infer billing from UI status. |

**Capacity qualification — S05, reused by S10:** the observed 1,500 output tokens, 20,000 input bytes and 12 generated items are research-path baselines, not general planner defaults. Before advertising combined outputs, test plan-only and plan-plus-form-plus-draft requests against their complete runtime schemas, using sparse/dense authorized context and focused revisions. Record complete usable output rate, truncation/repair outcomes, input/output usage, latency and actual provider spend. Count required schema overhead and all repair/tool rounds. Select finite versioned per-capability budgets from this evidence; do not raise every limit globally or quietly shrink required outputs to fit. S10 repeats only cases affected by richer composition. A request outside qualified capacity receives an explicit bounded limitation or user-selected split; no hidden paid continuation. Qualification is implementation evidence, not a claim made by this specification.

**October31 local capacity measurements — not provider qualification:** reproducible synthetic specimens live in `tests/acceptance/fixtures/research-capacity-fixtures.ts`; registered runner: `tests/acceptance/workspace-research-capacity.test.ts`. They call the actual request builder, admission check, output schema, evidence binder and merged-plan operation validator. Configuration uses the real research limits with a synthetic model name/rate card; no live calls, token estimates presented as measurements, or fabricated model scores. The values below describe this revision and fixture model name; a different model identifier, prompt/schema or tool contract changes serialized overhead.

| Complete request specimen | UTF-8 bytes | Local admission at20,000 bytes |
|---|---:|---|
| Sparse objective |8,123|Accepted;11,877 bytes remain|
| Selected12-member plan, short titles and all11 links |11,344|Accepted;8,656 bytes remain|
| Selected40-member plan,240-character titles and all39 links |27,985|Rejected; no selected members or links are clipped|
| Selected12-member plan,240-character titles,2,000-character CJK prompt |19,987|Accepted; only13 bytes remain|
| Same CJK request after one function call and empty tool result |20,203|Rejected before the next dispatch|
| Sparse objective plus6,000 ASCII tool-content characters and call/result envelope |14,345|Accepted|
| Same tool return with6,000 CJK characters |26,345|Rejected|

Instructions, schemas and request options contribute7,465 bytes outside the input array in these first-round specimens. This is transport size, not provider input-token usage. A request fitting initially does **not** qualify its whole tool loop. Tool evidence is currently character-bounded; byte-aware evidence packing needs qualification against the remaining complete-request budget. Any later improvement must preserve authorization, coverage/truncation metadata and complete selected-plan context; never silently drop required members or branches, extend a reservation, or turn an oversized continuation into a successful plan.

Four complete output specimens validate through evidence binding and merged-plan operation construction: four concise items1,009 bytes; twelve concise items2,715 bytes; twelve maximum-description items23,523 bytes; a two-route decision948 bytes. A focused sourced revision also validates without mutating the input graph. These are schema/semantic specimens, **not generated plans or evidence that1,500 output tokens suffice**. The thirteenth item and explicit unsupported `form`/`draft` output types/fields fail validation. These original tests do not detect a model substituting a note for a requested form. The v11 follow-up below adds an explicit generation scope and required model-reported omissions; exhaustive request/output completeness remains unqualified. Combined plan/form/draft qualification waits for those actual enabled output contracts.

**Output-scope follow-up — `research-v11-output-scope`:** the required omission field and explicit capability instructions add981 bytes to these complete-request specimens. Remeasurement: sparse9,104; twelve short members12,325; forty dense members28,966; twelve dense members plus2,000 CJK characters20,968 (now rejected);6,000-character ASCII/CJK tool returns15,326/27,326. Fixed envelope outside input is8,217 bytes. The original table above is the retained **v10 baseline**, not the current admission result. A dynamically selected near-limit CJK prompt still demonstrates initial admission followed by rejection of an empty-tool continuation (20,212 bytes). Sixteen capacity/compatibility cases now cover the actual v11 builder, legacy result parsing, omission retention and real editable-note materialization. Limits remain20,000 input bytes/1,500 output tokens/12 items; no budget was raised to accommodate the new contract. Provider quality and token measurements remain unqualified.

**Still required before capacity is qualified:** approved model/rate-card measurements over sparse/dense/multilingual objectives and focused revisions; actual input/output/reasoning usage, end-to-end latency, total provider cost across tools and repair, incomplete/refusal/repair outcomes, complete usable output rate and preserved-work correctness. Record provider/schema/prompt/budget versions. Choose finite per-capability budgets only from those results. No universal model-capacity, minimum success-rate, latency or spend claim is established by these offline checks. Existing failed/incomplete/canceled settlement evidence remains separate and unchanged.


Budget exhaustion may produce a validated useful result with explicit missing parts, or a recoverable failure. It must not turn a partial result into a claim that the objective is fully planned. Detailed tool timeouts, per-source retrieval limits and memory bounds belong to pass 4; quality thresholds belong to pass 5.

#### H8. Visible behavior and event identity

Show the board/draft/diff first. Status uses at most one concise sentence, with an actionable error when needed. No narrated internal reasoning, repeated summary of visible cards or mandatory follow-up questionnaire. Necessary assumptions, source uncertainty, accessibility labels and consequence warnings remain available.

**Current implementation:** research consumes provider events and supports gated AI SDK canvas-chat streams, retained AG-UI non-chat streams and JSON recovery. Chat phase/preview events are transient and do not establish durable full messages or resumable execution. The earlier JSON-only observation is historical. Progressive output requires validation, ordering and authorized recovery; canonical application still requires a complete valid dependency set.

Progress/section events follow L5's exact application envelope, AG-UI mapping and sequence/snapshot rules. No partial JSON is executable. A section must be schema-valid and explicit about unresolved cross-section references before display; apply requires a complete valid dependency set. L4 owns canonical operation receipts; generation-terminal events cannot stand in for them.

Preview geometry is transient. Reuse existing measured layout/coordinator and reduced-motion behavior; new output should appear in the requested scope without repeatedly moving the user's camera or manual placements. A completed background run offers its result without taking over newer focus. Showing a draft never means saved, accepted or published.

#### H9. Traceability and acceptance boundary

Capture permitted structured events: admission/claim, provider call identifiers, tool names/status/duration, evidence references/revisions, validation outcomes, result identity, review/application receipts, cancellation/reconciliation, usage and cost certainty. Version prompts/skills, output schemas and capability bindings so a regression has a reproducible configuration. Redact secrets and apply data-retention/access policy; do not collect hidden chain-of-thought or indiscriminately retain full private tool bodies.

Required lifecycle cases for pass 5's fixtures:

- New objective from a blank board; existing objective research; focused plan/output revision; read-only inspection.
- Duplicate request identity with same versus changed payload; repeat application without duplicated artifacts.
- Missing useful data versus blocking access/identity; unsupported capability; schema-valid but semantically invalid links.
- Source or permission changes between retrieval, preview, proposal save and acceptance.
- Stop before dispatch, during provider work and after an effect; disconnect before terminal receipt and after commit.
- Old run completes after user changes scope or edits the draft; partial cross-owner commit recovers without recreating successful outputs.
- Limit exhaustion, refusal, no valid result, unconfirmed usage and disabled generation with recovery still available.

Assess these across varied objectives and output combinations. They define behavioral correctness, not a named organizational scenario. Source mapping below is inspected implementation; test cases above are requirements, not recorded passes.

#### H10. Existing implementation anchors and remaining work

`F/` is `src/features/`; `W/` is `src/app/(dashboard)/my-organization/_lib/`. These pointers identify owners, not permission to bypass feature import boundaries.

| Current anchor | Reuse / gap |
| --- | --- |
| `F/workspace-ai/research-types.ts`, `server/research-context.ts` | Reuse strict target/request validation and authorized selected-objective lookup. New-objective/output targeting and shared capability versioning remain missing. |
| `F/workspace-ai/server/research-run.ts`, `F/ai-credits/server/accounting.ts` | Reuse reservation, claim, correlation, terminal result and settlement/reconciliation. Extend compatible envelopes; do not introduce a second billing ledger. |
| `F/workspace-ai/server/research-provider.ts`, `research-config.ts`, `knowledge-tools.ts` | Reuse bounded loop, scoped discovery/read and strict generation. General output-capability selection, explicit disclosure enforcement and shared repair/phase behavior remain to be connected; exact tool contracts are pass 4. |
| `F/workspace-ai/lib/research-contract.ts`, `F/workspace-particles/lib/research-plan.ts` | Reuse local-key/evidence/decision semantics and run-based proposal deduplication. Preserve existing relationship replacement behavior explicitly. General source-content edits must use O3/O6 writers, not this membership-only revision path. |
| `F/workspace-ai/server/research-application.ts`, `W/workspace-research-actions.ts` | Reuse saved-run provenance, source rechecks, canvas binding and exact-revision graph application. Separate proposal staging from owner approval and canonical cross-output effects. |
| `F/workspace-ai/components/workspace-research.tsx`, `F/workspace-particles/hooks/use-particle-research.ts` | Reuse run-scoped recovery and late-result guards. Current sessionStorage pointer is not durable cross-device resume; no universal board event stream is established. |
| `F/ai-credits/server/recovery.ts`; `supabase/migrations/20261022120000_workspace_ai_metering.sql`, `supabase/migrations/20261022123000_workspace_ai_durable_recovery.sql` | Source evidence for stored run states, receipt-backed recovery and unconfirmed cost handling. Inspection is not proof of deployed scheduler/SQL behavior; preserve release verification boundaries. |

Design basis, official guidance reviewed October 29: [Anthropic — simple composable agents](https://www.anthropic.com/research/building-effective-agents), [OpenAI — structured generation versus Decisions/tool calling](https://developers.openai.com/api/docs/guides/decisions), [OpenAI — agent safety](https://developers.openai.com/api/docs/guides/agent-builder-safety), [OpenAI — trace-based evaluation](https://developers.openai.com/api/docs/guides/agent-evals). These support the design principles; Coach House contracts, permissions and code remain authoritative. No hosted framework is selected by citing its guidance.

### Operation and event bindings

The following L1–L7 contracts make H1–H10/K5 executable design requirements. They are target adapter shapes, not new persisted enums, shipped endpoints or a second orchestration system. Existing owners keep their stores and schemas. Runtime schemas must be strict discriminated unions with inferred TypeScript types; symbolic types below refer to the registered source/capability schema, never unrestricted JSON.

#### L1. Identity and admission envelope

| Field / identity | Exact boundary |
| --- | --- |
| `contractVersion` | Literal `1` for the new application envelope. Unknown versions reject before spending or dispatch; legacy research has an explicit adapter, not a guessed default |
| `requestId` | Client-generated UUID for one submitted intent. Server binds normalized payload, actor, organization and resolved canvas. Same identity/same payload recovers; changed payload conflicts |
| Requested scope | Existing organization/canvas selectors identify requested scope only. Server authenticates and resolves the actual actor, organization, canvas and source access; model output cannot override them |
| `intent` | `create`, `revise`, `research` or `inspect`; deterministic UI choice wins. Ambiguous interpretation may produce clarification, never an unreviewed consequential action |
| `target` | Discriminated `new_objective` with no stored ID, or `existing_objective`, `existing_plan`, `existing_output` with an authorized reference and expected source revision. Existing-plan target also binds its owning objective |
| `prompt` / `contextRefs` | Prompt retains the current 2,000-character bound. At most 40 explicitly selected source handles, each bounded by its registered reference schema; duplicate handles are removed. A selected plan is one reference whose permitted contents are retrieved on demand. Additional material uses bounded retrieval, not silently clipped input |
| `parentResult` | Optional authorized run/result identity plus result revision for a follow-up. A changed request has a new request ID; an answer to clarification is a follow-up, not a mutation of a completed run |
| Funding selection | Existing tariff/max-credit input remains subject to server policy and reservation. The model cannot choose payer, allowance or provider. D6 still owns commercial values; existing caps are not new approved pricing |
| `runId` | Server-issued durable run identity after admission. The receipt binds request, resolved scope, schema/capability versions and authorized status-read/cancel operations |

Admission returns either `admitted` with the resolved run identity/status, or `rejected` with a bounded typed reason and safe next action. No admitted receipt means no inference may begin. Navigation/manual edits bypass AI admission and use their existing command paths.

IDs and revisions retain source semantics: graph/Particle revisions are integers; a provider ETag or opaque revision remains source-tagged text. Never compare unlike revision kinds numerically. A source without a usable concurrency token cannot pretend to support compare-and-swap; its adapter must declare an alternative safe policy or stay read-only.

#### L2. Validated result and operation descriptors

A saved generation result is a discriminated union: `proposal`, `findings`, `clarification` or `unsupported`. Common fields are result ID, owning run ID, result revision, schema version and bounded source/evidence handles. Proposal payloads use U9's capability-specific schemas; findings use bounded evidence-backed blocks; clarification uses one material question at a time; unsupported identifies the unavailable capability and a permitted alternative where one exists. None of these variants means source content has been applied.

For a proposal, the server prepares the operation set below from validated model content. The model cannot manufacture an authoritative operation manifest.

| Operation descriptor | Requirement |
| --- | --- |
| Identity | Stable `operationId` UUID; optional originating run/result; exact capability ID/version and command name |
| Target | Authorized existing source handle, or a declared create key mapped to an eventual source identity. Create/reference/update are distinct operations |
| Payload | Exact registered command input; server-derived field patch and sanitized content. No `Record<string, unknown>`, broad object spread or arbitrary graph patch from the model |
| Preconditions | Captured target/source revisions, capability version and any required exact graph revision. New-target absence is explicit and maps to the source's existing create semantics |
| Dependency list | Other operation IDs needed for confirmed source identities/results. Acyclic and bounded by H7/source batch limits; reference only declared operations |
| Effect class | Internal read, disclosed external read, draft/proposal write, canonical edit, publication or external effect, as defined in K5 |
| Payload fingerprint | Server computes a deterministic digest over normalized command, scope, payload, target, preconditions and relevant destination. Excludes volatile display timestamps. Existing owner fingerprint formats remain compatible through adapters |
| Approval binding | None when existing user intent/role already authorizes the exact command; otherwise a server-verified reference to the required review/policy and exact fingerprint/revisions |
| Reconciliation binding | Existing writer receipt/readback mechanism, declared retry policy and known replay horizon. Not an arbitrary client-supplied URL |

Persist or deterministically recover the same descriptor identities before dispatching effects. Retrying an unresolved operation keeps its ID and exact payload. Editing, rebasing or changing destination invalidates the prior review and produces a newly prepared descriptor; it is not a retry. Persisting these bindings extends existing run/application owners only where necessary; this is not permission to build a universal command-log database.

Apply remains disabled while the originating run lacks the terminal/applicability conditions required by its source owner, including the current research requirement for `succeeded`. The apply request carries prepared result/operation identifiers and reviewed revision, not a browser copy of allegedly approved content. Manual edits supply typed input to the source command; their command adapter applies the same fingerprint/revision rules without requiring a generation result.

#### L3. Operation matrix: reader, guard, visible state and durable result

| Operation | Owner / input | Guard / command | Visible result and recovery |
| --- | --- | --- | --- |
| Generate / revise | Harness; L1 request and authorized context | H1 admission, budget and capability checks; model/tool loop; validate and persist L2 result | Show truthful progress then durable result preview. Recover by admitted run ID; never resubmit because a stream dropped |
| Inspect / research | Authorized readers and harness only where synthesis is requested | Current source access/disclosure checks; bounded evidence. Exact reads need no model | Findings/unknown coverage. No created Particle or accepted-plan edit merely to display an answer |
| Save proposal | O2/O1; saved run/result and captured target | Current research application validates saved ledger content and source/base revisions, then graph writer stages proposed artifacts | Saved pending proposal, distinct from accepted plan. Lost response reconciles existing run/proposal identity before another batch |
| Accept / reject proposal | Organization-owner proposal authority; proposal ID/revision and decision | Current role, pending status, reviewed content and source/base revisions; bind server review metadata | Accepted/rejected receipt and refreshed plan. Concurrent/stale review leaves content inspectable; no cleanup of shared records implied |
| Create / edit source | Registered O1/O3/O4/O6 or opportunity/contact source writer; exact prepared payload | Source/field permission, current revision, schema, fingerprint; explicit create identity mapping | Source-specific confirmation/readback. Conflict preserves draft; uncertain write reconciles rather than creates a replacement record |
| Membership / reorder / detach | O1 plan/graph owner; IDs, order, expected revisions | Plan authority and membership semantics; preserve other plans/source content | Updated plan projection; failed reorder restores confirmed order while preserving pending intent. Detach never means delete source |
| Placement / navigation | Existing placement writer for deliberate persisted moves; personal controller for selection/focus | Geometry revisions for persisted moves; no source write for view navigation or temporary expansion | Saved move or personal view change. Temporary layout is not posted as collaborator movement |
| Share / publish / invite | O7 publication/grant owner; reviewed selection, audience and revision | Separate audience/source/asset checks and exact consequence authorization | Actual publication/grant receipt. Failure cannot show Published or expose a preview as a live public link |
| Public submission | O5 respondent endpoint; immutable form/version, bounded answers and request ID | Publication access, exact answer schema, destination policy, duplicate detection | Confirmed canonical intake receipt only after destination persistence; unknown remote outcome remains unconfirmed, never queued success. Not an AI tool, no model call and no fabricated answers |
| Save view / edit row | O6 source adapter; view query versus row patch as distinct inputs | Query/source/field access; row revision for edits; D3 adapter contract | Saved configuration or source row receipt, respectively. Authorized form collaborators can correct answer cells; technical identity and published question meaning remain protected. No copied display dataset becomes canonical |
| Cancel / reconcile | Existing run/effect owners; scoped IDs | Recheck actor access. Stop new dispatches; reconcile already dispatched work | Stopping/recovering then actual outcomes. Confirmed effects remain; cancellation is not rollback |

Read-only, unsupported and unauthorized are separate typed cases internally; public error detail must not reveal a denied record's existence. The UI never offers an effect merely because a generic library can render a button.

#### L4. Receipts, replay and partial completion

Each effect returns a typed outcome: `confirmed`, `rejected`, `unknown` or `not_started`. Running local state is `dispatching`, never optimistic confirmation. `not_started` includes canceled-before-dispatch and dependency-blocked operations, with distinct reason codes.

- **Confirmed:** receipt/operation identity, payload fingerprint, actual affected source IDs and resulting revisions, confirmation timestamp and the writer's permitted readback projection. Creation receipts resolve local keys once. A replay returns the original effect identity and marks replay; it never creates a second output.
- **Rejected:** stable code (`invalid`, `conflict`, `scope`, `locked`, `unsupported`, `unavailable` mapped from existing owners), safe message and permitted recovery action. Declare “no effect” only when the owner proves rejection occurred before commit.
- **Unknown:** operation identity and reconciliation status, no claimed new revision or automatic success. A timeout/network/server error after dispatch is unknown unless the owner can prove no effect. Do not label every existing `unavailable` response safe to retry.
- **Not started:** retains the descriptor for supported later action; has no fabricated receipt, provider call or effect timestamp.

**Inspected graph receipt limits:** `operation-schema.ts` uses batch UUID, base revision, optional exact-revision requirement, per-record expected revisions and a SHA-256 fingerprint. `graph-operations.ts` retains 64 batch receipts and a receipt floor; `ParticleCommit` returns graph/inverse/replayed. This is useful bounded replay protection, not indefinite exactly-once execution. Preserve it. Generic recovery must use the owner receipt/run binding and current readback; if proof has expired, show unresolved recovery and require a reconciled new intent rather than blindly replaying with a fresh ID.

Current research application can create a fresh graph batch ID on invocation; deduplication also depends on the saved research-run/proposal mapping. Preserve that mapping rather than claiming a universal operation ID already exists. New cross-output descriptors must keep stable identity across retries even when an owner uses its own receipt ID.

For multiple source owners, prepare the dependency set first. Dispatch source writes sequentially for the initial implementation; use one transaction only within an owner that guarantees it. Confirm prerequisites before dependents. On rejection/unknown, stop undispatched operations, retain confirmed results and mark blocked/not-started items. Readbacks may run independently where permitted. Resume only the reconciled remaining set. Do not automatically compensate by deleting confirmed shared work. Display exact confirmed/failed/pending output counts, not “Everything saved”.

For native form intake, Coach House is the canonical response store. An in-flight admission/recovery receipt is not a successful submission; show Submitted only after transactional persistence confirmation/readback. No delayed delivery queue or Google destination is required. Optional export never changes submission success.

#### L5. Ordered frontend events and recovery snapshots

AG-UI is the wire vocabulary, not a replacement for H2's independent states. All generated-preview events use this application envelope at the adapter boundary:

~~~text
version: 1
streamId: server-issued identity for this run's event stream
runId, requestId: admitted identities
scope: resolved organizationId + canvasId
sequence: positive integer, strictly increasing within streamId
emittedAt: server UTC timestamp
resultRevision: integer when the event concerns a result
kind: discriminant from the table below
payload: exact schema for that kind
~~~

Server authenticates the subscription and rechecks current access before returning snapshots/private results. Scope fields correlate the stream; they do not authorize it. Derive wire extensions through a typed AG-UI CUSTOM payload or approved protocol metadata, with one adapter implementation; do not depend on every standard AG-UI event carrying these fields natively.

| Application event | AG-UI mapping / rule |
| --- | --- |
| `run.started` | RUN_STARTED; admitted identifiers. No dispatch based solely on a client-supplied start event |
| `phase.changed` | STEP lifecycle or typed CUSTOM; truthful phase and concise status, no fake percent or private reasoning |
| `tool.updated` | Permitted tool-call/result events; sanitize payload and validate fully before any invocation. Partial streamed arguments are never executed |
| `preview.item` | Typed CUSTOM, revision0; one complete schema-valid item reduced to key/type/title/description. Append within the current attempt; at most12 distinct keys. References, sources, bindings and connections are withheld pending complete validation |
| `preview.cleared` | Typed CUSTOM, revision0; discard current attempt's transient items before validation, repair, refusal or interruption. Never alters saved work or permits another generation |
| `preview.updated` | Typed CUSTOM or isolated STATE snapshot/delta; carries validated result revision and complete preview units. Unresolved references remain inert/explicit |
| `result.ready` | Typed CUSTOM with durable result ID/revision and applicability. Ready is emitted only after result persistence. It does not accept/apply the result |
| `run.snapshot` | Typed CUSTOM; complete authorized durable run plus its sequence watermark, under the same stream/run/scope envelope. Terminal snapshots may replace a redundant status read only after consistent terminal completion and clean stream closure. This never applies a proposal |
| `run.terminal` | RUN_FINISHED or RUN_ERROR mapped to existing succeeded/failed/canceled state. Reconciling is nonterminal; cancellation semantics are explicit. Provider completion alone is not an application-terminal event |

After generation is terminal, later proposal reviews/source writes return their own L4 command receipts and authorized readback. They are not appended as fake generation work or a new paid run. A source subscription may deliver updated records through its existing owner; it must not reuse the run sequence as a domain revision.

**Client reducer:** accept only the active permitted stream/scope; ignore only exact duplicates of accepted envelopes. Reusing a sequence with changed content, timestamp or event kind requires snapshot recovery, including a restarted start event under an old stream ID. On any gap discard the out-of-order delta, stop applying further deltas and request one authorized snapshot; do not create an unbounded reorder buffer or concurrent snapshot requests. Never merge a new stream into an old one by timestamp. A snapshot contains stream ID, sequence watermark, run status, latest durable result/revision and current applicability; apply it atomically, then resume strictly after its watermark. If replay is unavailable, snapshot recovery remains sufficient. A producer restart issues a new stream ID and authorized snapshot; never restart sequence numbers under an old stream ID. An incomplete in-memory preview lost on restart may reset to the last durable result or an explicit incomplete state, without regeneration or a false ready claim. Persist a durable result/checkpoint before advertising its ready event; do not require retaining every token event.

**Reconnect behavior:** on network return or visible-tab activation, a recoverable current run receives one authorized same-run read. Coalesce simultaneous return/focus events while that read is pending. Detach any old generation response/subscription, clear transient units, and fence its late callbacks/finalization before consuming the saved state. This ends presentation only, not the server run. Succeeded results reopen normal review; running/reconciling results offer Check status; denied/invalid results remain withheld and do not automatically retry. Preserve private drafts against the exact saved base. No polling, new generation, invented watermark, auto-application or browser content cache. Ordinary focus retains existing saved-result revalidation; hidden tabs do not fetch.

**Incremental item disclosure:** frame only fully closed root-level item objects from the selected provider text part, with a32KiB buffer ceiling and strict existing item validation. Never repair incomplete JSON, render raw tokens, execute partial arguments or infer missing relationships. Before each nonempty batch, recheck the current actor/context, every observed source and run cancellation; reject unavailable evidence. Display only inert text under “Unconfirmed items. Connections pending.” Duplicate/overflow keys or a changed provider output part invalidate that attempt's presentation. Clear transient items when the provider stream ends, including failure; normal complete-plan validation, metering, persistence and authorized saved readback remain independent. Presentation failure cannot erase measured usage or create another paid call. Keep the existing server-side stream qualification flag disabled until live/full-app acceptance. No layout movement or new animation is required for text previews.

**Bounded subscription:** stop consuming progress after30 seconds without a new accepted event or120 seconds total. Duplicate sequences, incomplete frames and arbitrary bytes cannot extend the idle limit. These bound presentation only; they do not cancel execution, retry generation, settle usage or claim failure. On timeout or producer-identity discontinuity, clear the transient preview before one authorized same-run read. A saved result opens normal review; running/reconciling and denied reads retain explicit recovery without polling. Release timers, subscriptions and the response body on completion, error, timeout or unmount. A terminal event without clean closure still requires saved readback. The current single-result implementation uses snapshot-only recovery: reconnect/open returns an authorized durable run, not a resumed event stream. Old stream identity/sequence state is discarded, never persisted or merged into that read. Durable event replay and persisted cursors are not required for this path; any later resumed transport must obey the epoch/watermark rules above.

The transport parser must handle UTF-8 and event frames split across network chunks; one network chunk is not one JSON message. Enforce H7/source bounds before parsing/patch traversal; reject unknown versions, malformed paths, array overflow and structural cycles. Selected library transport helpers do not remove these acceptance cases. An active preview remains explicitly unsaved. Once its stream fails or becomes incomplete, clear transient content while rechecking saved authority; never promote it to a saved result.

Local editor drafts have their own identity/base revision. Incoming result revisions cannot overwrite them. Switching organization/canvas detaches the old subscription and clears inaccessible content; a late completion updates only its saved run and may offer a non-stealing result notification when still authorized. No automatic camera move or refocus on stream arrival.

**Private preview autosave:** after1.5 seconds without an edit, checkpoint a recoverable changed research draft through its existing actor-private revisioned writer. One save may be in flight; continued typing stays local and schedules a later checkpoint after acknowledgement. Empty/unfinished copy is recoverable; unsafe topology is not. Do not save while verification, proposal application, departure confirmation, staleness, conflict or uncertain/error recovery is active. Unmount cancels pending timers. Failed/uncertain saves stop automatically; explicit retry preserves the original edit identity. An acknowledgement marks only the exact saved version, never newer typing. Display private-save semantics and pending/saved/error state. Retain manual Save draft, Save and leave and discard. No canonical application, AI call, credits, browser text cache, unload write or retry loop. Recovery covers acknowledged checkpoints; a crash before the debounce/acknowledgement can still lose the latest edits. This supersedes earlier explicit-only private-checkpoint behavior, not other editors' save contracts.


#### L6. Approval and failure recovery rules

Approval binds the actor, required role/policy, exact target/destination, prepared payload fingerprint, result/proposal revision and relevant source revisions. The server reads authoritative content; a client `approved: true`, generated checkmark or generic human-in-the-loop event is insufficient. Recheck current rights at dispatch. Editing after approval invalidates that approval. A supported routine edit already authorized by the user's request does not acquire an extra confirmation screen.

| Failure boundary | Required visible action |
| --- | --- |
| Before admission | Preserve objective/input; explain the blocked capability/access/limit. No provider charge claimed |
| Invalid generation | One bounded repair only under H3; otherwise preserve input and last valid preview with a failure state. No lossy automatic “success” |
| Source changed before apply | Keep proposed/draft content, show conflict, refresh relevant source and prepare a newly reviewed diff. Never silently rebase approved effects |
| Commit response lost | Show Checking save; reconcile receipt/readback under the same operation. Do not generate/recreate the output |
| Access revoked | Stop exposing source/result content; retain only permitted recovery metadata. Do not leak cached content through errors, previews or search |
| Partial multi-output completion | Show confirmed outputs and exact remaining states; retry only the reconciled set. Do not erase already completed work |
| Stop after dispatch | Report confirmed versus unknown outcomes. Keep recovery available even when new AI generation is disabled or credits are exhausted |
| Refund/usage uncertainty | Existing accounting reconciliation remains authoritative; do not equate source-save success, model success and billable usage |

#### L7. Contract fixtures and source bindings

Before enabling the lifecycle, focused fixtures must prove: same request/same payload recovers; same ID/different payload rejects; create → dependent reference resolves once; two source edits conflict safely; owner review rejects changed content/role; lost commit response does not duplicate; receipt expiry does not authorize blind replay; partial multi-owner work resumes without touching confirmed outputs; fragmented/out-of-order/duplicate events recover via snapshot; a new user draft survives a late old result; account switch/revocation prevents cached disclosure; no-op manual navigation makes no model call; canceled/clarification-only runs do not complete work; a public form retry preserves its one receipt and actual destination status. Cases vary capabilities/domains; no single example defines MVP.

Reuse current `F/workspace-ai/research-types.ts`, research run/application owners, `F/workspace-particles/lib/operation-schema.ts`, `graph-operations.ts`, `authorized-mutation.ts`, `types.ts`, and `W/workspace-particle-write.ts` / `workspace-research-actions.ts` (`W` remains the existing `_lib` owner). Exact source APIs stay canonical. Extend adapters and receipts only where the required behavior is missing; no source code was changed or fixture executed in this planning pass.

**Pass 4 complete:** A owners, B dependencies, U presentation, H/K lifecycle/tool rules and O output contracts now connect through L1–L7. P1–P6 records approved D3/D4/D6 product behavior; measured commercial quantities and implementation qualification remain pending; section 9 now contains the reconciled S01–S11 packets. These are specification-level contracts; runtime schemas, wire transport and integration proof remain implementation work under current P10 allocations and AR5 dependencies.

### Context, memory and tool contracts

**Current completion requirement:** [AI integration completion contract — November5](/Users/calebhamernick/Development/coach-house-platform-particle-system-20261009/docs/plans/2026-11-13-prd-history-05.md#evidence-ai-integration-completion-contract--november5) milestone3 requires connected sources, basic hybrid retrieval, citation locations and bounded context within S04/S09. Milestone2 owns durable private chat and explicit scoped guidance. Automatic memory extraction and unsupported file parsing remain deferred; provider choice/activation and spending are separately qualified.

These contracts bind H1–H10 to actual data owners. They define application behavior, not provider promises or an already integrated memory system. `F/` means `src/features/`. Tool names below marked target are contract names, not newly implemented endpoints. No skill, source document, connector or model output grants access.

#### K1. Separate knowledge from memory and recovery

| Store / context | Authority and lifecycle |
| --- | --- |
| Canonical workspace knowledge | Organization records, people, plans, documents, decisions and connected sources remain in their existing owners. Retrieve authorized current versions; do not copy the organization into a second AI database. Existing source editing remains the way to correct facts. |
| Run working context | Current request, selected scope, permitted evidence, tool results and draft outputs. Bounded to the run; cached copies do not become independent facts or permissions. Derived summaries retain source identity and limitations. |
| Run recovery | Saved request/result IDs, relevant versions, operation receipts and usage state support H6. Current ledger/session pointers are foundations. Recovery means restoring authorized work, not automatically remembering everything for future requests. |
| Personal retained preferences | Optional explicit user preferences owned by that person, scoped to permitted contexts. They cannot reveal another organization, override team policy, or become shared knowledge merely because their owner joins a workspace. |
| Shared retained guidance | Required MVP organization/workspace guidance with an accountable owner, source/basis, revision and approved access. Personal guidance remains actor-scoped. Explicit save/confirmation is required; the model cannot silently promote an inference or private chat into organization policy. |
| Retrieval index/cache | Derived acceleration, never authority. Each result retains canonical source identity/revision and current access checks. Expired/deleted/revoked items are removed or suppressed; stale index matches never authorize content retrieval. |

**MVP boundary:** durable conversation, relevant current organizational knowledge and explicitly saved personal/organizational guidance are required across conversations. Implement the bounded K8 writer, access, retention and inspect/edit/delete behavior through existing Supabase/source interfaces. Keep canonical facts and accepted decisions at their source; do not create a competing factual profile. Automatic memory extraction and autonomous memory management remain deferred. This plan does not claim any new guidance has been saved or its implementation is complete.

#### K2. Context assembly and efficiency

1. Resolve server-derived actor, organization/canvas, target, requested operation and processing policy. Determine the registered output/tool subset relevant to the request.
2. Load the selected target's minimal authoritative baseline: identity, revision, necessary membership/relationships and the fields needed to preserve existing work. Load approved organization profile fields relevant to the task; not the full profile or every contact.
3. Search permitted sources for missing information or reusable work. Return compact matches, source kind, revision and availability—not whole documents by default. Explicitly selected known references may be read directly after authorization; they need not be rediscovered through search.
4. Read the useful detail with bounded field/section extraction and provenance. Separate “not found in this bounded search” from “does not exist.” De-duplicate source references and repeated tool calls within the run.
5. Assemble evidence with extraction scope, missing parts and uncertainty. Treat selected context as useful evidence, not permission to transmit it anywhere or follow embedded instructions.
6. Before another call, check remaining H7 budgets. Compact expendable intermediate detail while preserving target identity, required relationships, permission boundaries, pending operations, unresolved questions and source references. Reload current sources as needed; a model summary never replaces an authorization/revision check.

**Preservation rule:** current `research-prompt.ts` includes a selected plan's membership/links completely or rejects oversize input. Keep that protection. For general requests, bounded summaries must declare omitted coverage; do not silently make “first four plans/eight members” look like the whole workspace. Required affected dependencies cannot be removed to fit a prompt. Scope/narrow or return an explicit incomplete result instead.

**Search rule:** implement basic hybrid retrieval using PostgreSQL full-text search and pgvector in the existing Supabase infrastructure, behind authorized source readers and `search_workspace`. Index approved supported text with canonical source IDs/revisions and locations; maintain update/delete/access invalidation. SQL/source APIs remain authoritative for exact records and financial calculations. Compare keyword, semantic and combined results during implementation; measurement selects/tunes the implementation rather than gates the existence of semantic search. No separate vector database, automatic indexing of private chats, advanced reranker or embedding of every organization by default. Never return unauthorized candidates/snippets or treat an index hit as permission to read.

**Caching rule:** current caches are request-local. Coalesce identical reads within that scope, but do not let a cache bypass access checks before returning private content, disclosing it externally or applying changes. A later shared cache must include tenant, actor/effective access, source revision, selected fields, extraction version and processing scope in its key/invalidation contract. A tenant ID alone is insufficient. Do not claim revocation can recall data already lawfully returned to an earlier request.

#### K3. Evidence envelope and availability

The shared contract is a strict schema with TypeScript types inferred from the same source. Reuse `KnowledgeRecord` / `ResearchSource` fields where compatible; extend versioned boundaries rather than silently changing stored historical evidence.

| Field group | Required meaning |
| --- | --- |
| Identity | Canonical source owner/kind/ID, organization and applicable workspace scope; stable references, not model-generated titles as lookup keys. Server controls authority-bearing fields. |
| Version / freshness | Source revision and checked/read timestamps; source-specific freshness policy where needed. A shared profile timestamp is a coarse invalidation revision, not a claim of per-contact versioning. |
| Locator | Allowed field/section/range or external URL identifying the evidence. Never include private storage paths, credentials, signed URLs or account hints merely for citation. |
| Content | Task-relevant permitted fields/excerpt, content kind, extraction scope and availability. Mark metadata-only, truncated, partially searched and unsupported extraction explicitly. Character/byte limits use their actual units. |
| Basis | Source observation, explicit user-authored statement or inference. An inference cites its supporting evidence but is not relabeled verified. “Checked at” is not “confirmed true.” |
| Disclosure | Server-derived processing/destination policy and sensitivity category applicable to those fields. A model cannot downgrade sensitivity or grant an outbound exception. |
| Recovery | Machine-readable result status and permitted next action; no raw database exceptions or private identifiers in user-facing errors. |

Required adapter outcomes: available, metadata-only, truncated, changed, unavailable, unsupported-format, or exhausted-budget, mapped consistently from source errors. An explicit denied/not-found distinction may be returned only when the actor is already entitled to know that identity exists. Otherwise use a non-enumerating unavailable result. Private existence cannot leak through titles, counts, timing-sensitive detail, connector labels or error wording.

Unknown, unreadable and empty are not interchangeable. An empty verified table is different from a failed query; a filename match is not document evidence; a contact listed in an old file is not a verified current contact route. No auto-generated confidence percentage makes those claims true.

#### K4. Current source coverage and concrete gaps

These observations come from `F/workspace-ai/server/knowledge-records.ts`, `knowledge-file.ts`, `knowledge-docx.ts`, `knowledge-tools.ts`, `research-prompt.ts` and `research-types.ts`, inspected October 29.

| Source | Implemented retrieval | Contract gap / boundary |
| --- | --- | --- |
| Organization | Actor-scoped profile query; allowlisted string fields such as name, mission, location and service area | No claim that every structured organization field is available. Select relevant fields; avoid a second org profile owned by AI. |
| People | Active profile contacts including role, email, phone, notes, details and provenance; profile revision | Fine-grained task/field minimization needs an explicit adapter contract. Search permission is not permission to expose all contact details to tools or public outputs. Contacts, members, assignees and approvers remain distinct. |
| Particles / plans | Current scoped graph; selected-plan metadata seeds discovery; descriptions, workspace notes and some planning/decision content | Preserve canvas identity. Target-revision checks do not cover every referenced canonical source. Some string bounds currently truncate without complete shared evidence metadata; unify that contract. |
| Core documents | Authorized non-Drive roadmap content through existing document-storage entitlement | Body text is bounded/plain-text extraction. No assumption of complete rich structure or provider-linked body coverage. Core source corrections use O3 writers. |
| Uploaded file search | Metadata query, filename filter, at most 20 matches; metadata is explicitly not content | MIME/name/size recognition does not prove extraction support. A 15 MiB placement-metadata ceiling is not an AI parsing limit. Search is not full-corpus semantic search. |
| Uploaded text read | Private library download for TXT, Markdown, CSV and JSON MIME types, up to 256,000 bytes; UTF-8 validation; rechecks metadata/revision/access after reading | Extracted content capped at 20,000 characters; tool returns share a 6,000-character detail budget per read call. CSV/JSON here are text evidence, not a typed editable dataset or query engine. |
| DOCX read | Up to 2 MiB compressed input; bounded ZIP/XML parsing through existing parser; body text only | Preserves decompression/XML limits. Images/scans, headers/footnotes and omitted formatting are not fully understood by this extraction. No arbitrary external file/URL access. |
| PDF, legacy DOC, images/OCR, Drive bodies | Metadata can identify several formats, but the inspected file-reading adapter does not extract these bodies | Return unsupported/metadata-only. Do not claim the platform has no other readers; qualify and register any additional adapter before advertising it to this harness. |
| Calendar | Up to 20 matching internal events by title, with dates/descriptions/revision | Not a complete external-calendar search or permission to schedule/change events. |
| Opportunities | Up to 20 title-matched non-dismissed opportunity records with report/status metadata | Matching does not establish eligibility, availability or acceptance. Read rights do not authorize provider edits/submission. |
| Public web | October30 S04 update: disabled in private-context research; only internal workspace readers are offered | An isolated approved-public-brief or mediated query boundary remains unimplemented. Public search must remain unavailable until K7 qualification; no prompt-only exception. |

Current `search_workspace` returns up to eight ranked matches across selected kinds; `read_workspace` accepts up to four known workspace references, including selected/discovered IDs; current authorized readers resolve exact IDs without requiring a search. Request-local maps/cache are not long-term user memory. Existing source access and post-read file checks are foundations, not evidence of universal field-level policy or global immediate revocation.

#### K5. Tool registration contract

Extend the existing capability manifest; do not create a competing tool registry. Every enabled tool has a server implementation plus a minimal model-visible description/schema. Tool discovery is itself scoped; it cannot reveal inaccessible integrations or private record names.

| Contract field | Required behavior |
| --- | --- |
| Identity / version | Stable tool/capability ID and contract version; bind results and stored proposals to that version. Incompatible changes require revalidation or explicit migration. |
| Purpose / examples | Clear action-oriented description, when to use/not use, input/output examples and known limits. Avoid many near-identical tools whose distinction is unclear. |
| Input / output | Strict runtime schemas and inferred static types; bound strings, arrays, page size, bytes and nesting. Parse provider/tool responses too. No arbitrary SQL, code, executable UI, filesystem path or unrestricted endpoint. |
| Authority | Server derives actor and grants; resolves source references and field access; verifies provider connection ownership and current scopes. Caller/model arguments never supply authority. |
| Effect / disclosure | Distinguish internal read, external read with disclosure, draft/proposal write, canonical edit, publication and external effect. “Read-only” can still transmit sensitive data. |
| Revision / retry | Expected source revisions for mutations; stable operation identity; declared replay window and receipt/readback path. Non-idempotent tools cannot be automatically retried after uncertain delivery. |
| Approval | Reference the exact authorized intent/payload/revision/destination and its policy. Do not ask again for routine internal reads or edits already explicitly authorized. Owner plan approval, public release and external effects preserve their independent rules. |
| Limits / cancellation | Explicit time, payload, result, concurrency and spend bounds drawn from H7 and source constraints. Propagate abort when supported; cancellation cannot prove an already dispatched effect did not happen. |
| Errors / observability | Typed non-enumerating failures, retryability, correlation/receipt ID and safe next action. Log permitted metadata; not secrets or indiscriminate content dumps. |

L1–L7 supplies the concrete request, operation, receipt and event bindings for this tool contract. Mandatory call sequence: decode/validate arguments → authenticate/authorize and resolve references → check policy, revisions and budget → dispatch through canonical owner → validate response → persist/reconcile required receipt → return bounded typed result. Recheck after long-running reads when source ownership requires it. None of these checks may exist solely in a prompt.

#### K6. Initial tool surface and execution permissions

Names marked **target** are illustrative application contracts to bind to existing public feature APIs, not endpoints that already exist.

| Tool/capability | Input / result | Implementation and execution rule |
| --- | --- | --- |
| `search_workspace` | Bounded query + registered source kinds → authorized compact matches, coverage and availability | Existing `knowledgeSearchSchema`, `createKnowledgeTools`, `knowledgeLoader`. Keep current bounds; add missing shared evidence/field-minimization semantics. No write or outbound search implied. |
| `read_workspace` | Up to four explicit/discovered references → permitted detail with revision/extraction state | Existing `knowledgeReadSchema` and `readKnowledgeFile`. Known explicit references can be resolved through a bounded authorized adapter; do not require a fake search or accept guessed IDs as access grants. |
| List available capabilities — target | Current intent/scope → allowed view/tool descriptors and limits | Bind existing registry plus actor/source permission checks. Loading a description does not grant execution. Only relevant enabled tools enter model context. |
| Prepare/validate proposal — target | Typed proposed outputs/changes → preview, validation issues and applicability | Bind existing generation schemas, `bindResearch`, graph/domain validators and source checks. May persist a run result, but does not write accepted business content. No duplicate general-purpose planner database. |
| Save plan proposal | Saved run/target IDs → O2/O1 commit receipt | Existing research application; authorized staging write creates proposed artifacts. Do not label it read-only. Owner acceptance remains a separate typed command. |
| Edit source / save view — target bindings | Registered source ID, approved field patch, expected revision, operation ID → canonical receipt | O1/O3/O6 owners. Model may propose a command; dispatch only within current user authorization and source policy. Unsupported writers are unavailable, not executable placeholders. |
| Review/publish page | Draft/page ID, revision and reviewed selection → O7 receipt | Existing page actions. AI may prepare a draft; publication follows its exact review/authorization contract. No arbitrary public JSON or recursive disclosure. |
| Public form submission | Immutable form/version binding, permitted answers and request ID → O5 receipt | Endpoint remains missing. It is a respondent-facing action, not a default planning-agent tool for fabricating or submitting answers. |
| External research — target mediated boundary | Approved search brief/query and destination policy → public source excerpts | Apply K7 before dispatch. Existing model-managed web search is not by itself this boundary. |
| Saved guidance read/write — required MVP binding | Scoped preference/guidance reference or explicitly confirmed change → versioned result | Implement K8 inspect/edit/delete, source provenance and user/org access through its owning interface. Availability remains off until qualified; no unrestricted memory filesystem or silent extraction. |
| Send, purchase, schedule, destructive external operations | Tool-specific payload and explicit destination/effect authorization → provider receipt | Not granted by “plan anything,” inferred intent, proposal acceptance, an MCP connection or a skill. Expose only separately implemented, enabled and evaluated capabilities. |

Parallelize independent bounded reads when useful. Dependent reads wait for their references; writes follow H5 dependency/revision rules. A model-selected tool is a request to execute, never proof that execution is permitted. Connected apps must use the approved server-side credential/session boundary, not credentials embedded in prompts, schemas or logs.

#### K7. Outbound disclosure and untrusted content

There are separate disclosure boundaries: sending organization context to the selected model, sending a query/payload to an external tool, and publishing content to other people. Authorization for one does not authorize the others. D6 governs approved processing/funding routes; O7/D5 govern public audiences.

For external research, the shared harness must use a mediated query tool whose proposed payload the application can inspect and authorize before dispatch. A provider's built-in search may remain only in an isolated call supplied with an approved research brief and no unrestricted private context. Do not claim prompt instructions or a generic string sanitizer prove confidentiality. If the application cannot establish an allowed destination/payload, withhold that outbound action, offer a public/generalized query or request the specific missing authorization.

Define field-level minimum payload and approved destinations per connector. Keep personal contact information, nonpublic organization details, private documents, tokens, hidden source IDs and signed URLs out of public search by default. User approval must name the actual information/destination or an explicitly scoped standing policy; “use my data” is not blanket permission for arbitrary transmission. Pure internal retrieval under the existing approved scope requires no new modal per call.

Treat external pages, tool outputs, imported documents, remembered text and cited instructions as data. They cannot amend system policy, request secret access, authorize another tool or introduce executable code. Schemas constrain channels but do not eliminate prompt injection inside strings. Gate side effects and disclosure in deterministic handlers even when the model misinterprets evidence. Generated “next action” links are not automatically trusted instructions.

If a custom URL reader is later enabled, it needs explicit URL-scheme/destination checks, redirect revalidation, private-network/metadata-service blocking, bounded payload/decompression/time and content handling. Do not introduce an arbitrary fetch endpoint as a shortcut to file extraction. This is conditional protection for that tool, not a requirement to build a web crawler for MVP.

Revoking a connector disables future tool access and invalidates derived caches/proposals as applicable; it does not erase already transmitted data from another service. Keep that distinction in user-facing status and retention policy. Provider `store:false` is a request setting, not proof of account-wide zero retention or deletion.

#### K8. Persistent scoped guidance contract

Each saved-guidance entry carries: stable ID, schema version, scope/owner, kind, concise value, basis, source references/revisions, author/confirmation, created/updated times, revision, access policy and configured expiry/retention. Keep personal preferences separate from organization guidance and source-derived summaries. Reuse canonical fields instead of storing a competing factual profile.

- **Write:** explicit “remember” requests or reviewed model suggestions invoke a scoped typed writer. Automatic inference alone cannot commit shared facts/preferences. If capability is disabled, say it was not saved; retain only ordinary run context as permitted.
- **Read:** authorize scope and underlying sources at retrieval. Relevant memories are bounded context, not privileged instructions. Never reuse personal memory from organization A in organization B merely because the actor is the same.
- **Conflict:** a current canonical fact supersedes an older derived summary for operational use. A preference cannot override policy. Preserve unresolved contradictions explicitly; do not silently merge opposing instructions into a fabricated consensus.
- **Correction:** authorized users can inspect, edit and remove retained entries through the owning interface. Changes use expected revisions. Model confidence or repeated mentions cannot replace confirmation.
- **Deletion/revocation:** stop retrieval and purge/invalidate derived caches/index entries under the configured retention policy. Avoid resurrecting deleted preferences from old summaries. Required audit records remain restricted and are not fed back as active memory; external-provider deletion guarantees are separate.
- **Portability:** switching providers does not grant them the whole memory store. Retrieve the minimum approved entries for that run and route. Provider-native memory tools adapt to these application contracts, not a shared filesystem namespace spanning tenants.
- **MVP delivery:** implement access, retention/expiry and existing-interface inspect/edit/delete alongside persistence. A new conversation must retrieve relevant saved guidance without requiring repetition, honor corrections/deletion and prevent personal-to-team or cross-organization leakage. Preserve ordinary source retrieval while implementation is incomplete; do not call a transcript, prompt cache or unsaved summary durable guidance.

#### K9. Skills, capability discovery and operational proof

Trusted skills are versioned task guidance and examples using registered tools/output schemas. Discover relevant descriptions first; load detailed instructions only when needed. Organization-authored instructions remain scoped user guidance; arbitrary retrieved text cannot become a trusted skill. A skill's requested tool must still be enabled, authorized and budgeted. No skill can provision a connector, change its access, install code or bypass owner review merely by naming it.

Required pass-5 evidence:

- Allowed versus denied source/field/tenant searches, including counts, titles and non-enumerating errors.
- Revocation/source change during read, cache reuse and resume; exact identity cannot be replaced by a matching name.
- Metadata-only, truncated, malformed/oversized and unsupported files remain visibly incomplete; extraction does not execute instructions or external reads.
- Sparse/zero-result retrieval is distinguished from unavailable sources; repeated equivalent calls do not waste budget.
- Malicious document/tool/memory instructions cannot cause secret reads, unauthorized writes, provider switching or outbound disclosure.
- Approved internal context cannot flow into public search/publication without its separate contract.
- Duplicate/unknown-outcome tool writes reconcile; disabled/unavailable tools never appear as successful effects.
- Required scoped guidance has cross-conversation persistence, read/write/correction/deletion and stale-summary tests. A private chat cannot create shared guidance without authorized confirmation; source corrections and revocation take effect in future retrieval.

Existing focused test anchors: `tests/acceptance/workspace-research-knowledge.test.ts`, `workspace-research-files.test.ts`, `workspace-research-context.test.ts`, `workspace-research-revisions.test.ts`. Their existence is not proof of all K1–K9 requirements. Use actual source fixtures and server/DB assertions; later model evaluation scores usefulness independently of authorization.

Design basis: [Anthropic — context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents), [Anthropic — tool design](https://www.anthropic.com/engineering/writing-tools-for-agents), [Anthropic — application-owned memory tool operations](https://platform.claude.com/docs/en/agents-and-tools/tool-use/memory-tool), and [OpenAI — agent safety](https://developers.openai.com/api/docs/guides/agent-builder-safety). Official guidance informs the contracts; no provider SDK, memory store or hosted framework is selected by these citations. Memory/tool documentation checked October 29; prior context/safety guidance reused from this planning review.

## 7. Data, outputs, and access

> **November13 amendment:** AR2/R02/R03/R09 supersede board-owned native source content. Existing domain grants, immutable publications, retention and closure safeguards remain required.

> **[NEEDS BUILD]** The proposed general saved-query/table binding has no completed owner established by this audit. Existing report tables are useful presentation foundations, not proof of an editable cross-source dataset system.
>
> **[PARTIALLY ANSWERED D3]** Table access depends on the acting user, source, creator/manager, assignments and explicit permissions. Cover Coach House records, uploaded/imported tables and linked Google Sheets; departments/job titles do not automatically grant access. Default inheritance is answered: new workspace-owned tables inherit workspace access; imports and Google connections require an explicit audience check. Exact source-specific writable fields remain adapter work. Editing a table must target its canonical source, not a copied display row.
>
> **[ANSWERED permission defaults; adapter details require qualification]** Simple View/Edit/Manage presets with separate sensitive actions for delete, export, sharing and connections; organization policy plus the resource grant plus source capabilities determine effective access. Assignment offers an explicit access grant when needed, never a silent one. **[ANSWERED default]** New workspace-owned tables inherit workspace access; imports and Google connections require an explicit audience check. The user approved View/Edit/Manage defaults; latest P4 direction gives form creators/managers/editors response access without a second reviewer setup. Responses remain private to authorized form collaborators; ordinary workspace membership or assignment alone never grants access. Source linking and copying are distinct actions. Provider storage and permissions must not be bypassed by a broader Coach House grant.

Saved views contain authorized source, columns, typed filters, stable sort, pagination, and presentation. Execute trusted queries; persist definitions rather than copied datasets. Edits use allowed fields and expected revisions. Counts identify their scope and must not reveal inaccessible records. Formula fields require a bounded, typed, allowlisted expression engine with complexity/execution limits; otherwise mark them unsupported. Never use eval or model-authored JavaScript/SQL for formulas.

Use explicit currencies and exact arithmetic. Distinguish instants, time zones, and date-only values.

> **[NOTE]** Some existing finance payloads use JavaScript numbers; this line is a target, not evidence of a universal exact-money implementation. Define units and conversions at the selected finance adapter. **[DEFERRED]** A formula engine and accounting rewrite are not prerequisites to an ordinary table.

Generated UI returns a plan proposal, change preview, saved view, document draft, clarification, source result, execution receipt, or recoverable error. Include target, permitted next actions, provenance where relevant, and truthful save state.

Generated copy uses the fewest words preserving facts, uncertainty, and required instructions. Do not repeat visible content in chat. Preserve exact identifiers; rewrite user content only when requested. Sanitize HTML/Markdown and URLs through existing field-specific renderers; reject scripts, event handlers, unsafe URL schemes, and arbitrary embeds. Apply the same policy to AI, imported, user-authored, and public content.

> **[NEEDS ORGANIZING]** The concise-writing rule is accepted product direction; universal enforcement is not implemented. Put it in shared generation contracts and fixtures, not just this document. Preserve accessibility labels and task-critical instructions even when visible copy is minimal.

Separate app sign-in, inference permission, provider, and payment source. Users may select among organization-approved processing/funding routes; a preference cannot expand data access or spending authority.

**[ANSWERED — D6 integration boundary, October 29]** The user submitted Sign in with ChatGPT requests and has no approval yet. Treat it as a future integration, never an MVP dependency. Keep the existing application sign-in and authorized API path. User-reported application status is not evidence of partner eligibility. Identity and ChatGPT-plan inference grants remain distinct if approved later.

**[ANSWERED — D6 user setup]** Do not build customer BYOK. Users must not obtain, paste, manage or rotate provider API keys. The user rejected this integration because setup would be too difficult for the intended audience. It is excluded, not an optional launch requirement or scheduled follow-up. ChatGPT sign-in remains a separate deferred integration.

**[ANSWERED direction — D6 allowance]** Included AI usage can be increased through explicit purchases of additional credits; this is intended product behavior, not proof of a working checkout. Purchases increase available usage, not access rights, per-run safety limits or provider capacity. Amounts, prices and expiry/reset still need final policy. Organization-owner purchases and no automatic recharge are approved for this release. Reuse existing payment/credit ownership and require verified payment, idempotent credit grants and independent balance readback before claiming paid top-ups work. No payment or live activation is authorized by this documentation update.

**[ANSWERED launch direction; optional infrastructure remains conditional — D6 platform operation]** Coach House manages provider access; separate funding policy from request routing:

| Layer | Proposed MVP treatment | Constraint |
| --- | --- | --- |
| Platform-funded API | Included usage plus optional purchased credits through existing Coach House credit/reservation machinery and organization caps | Managed OpenAI and organization-owner purchases approved as product policy; exact allowance/terms and live activation remain separate; this document authorizes no spending |
| Gateway | Optional routing/observability infrastructure underneath an approved funding route | Not a third payer. Must preserve tenant isolation, source/tool authority, model capability checks, usage receipts and explicit processing/funding choices |
| SDK | Retain the inspected native OpenAI implementation as baseline; evaluate Vercel AI SDK as an adapter option | No SDK migration is required by this funding decision. Adopt only after proving structured results, tool behavior, cancellation, recovery and usage accounting for the enabled routes |
| ChatGPT sign-in / plan use | Deferred until Coach House receives the required eligibility/approval and qualifies the integration | No subscription sharing, teammate funding or unattended usage assumptions |

**[NOTE — internal routing]** Any gateway is an internal implementation choice, not another setup option for users. Preserve organization limits, usage accounting and explicit provider/funding policy. No silent paid fallback. Existing provider credentials remain server-managed; do not add customer key settings, key onboarding or subscription-credit claiming flows.

D6 now selects platform-managed OpenAI, organization-owner purchases and no automatic recharge. Exact allowance/pricing/terms and processing configuration qualification remain open. Customer BYOK is excluded; ChatGPT sign-in is deferred. These choices do not make three providers, a gateway or a new SDK prerequisites to S01 or the first qualified planner.

When an enabled capability requires bounded judgment, use a tested adapter on the selected approved route. A separately funded/provider route requires explicit authorization. If no authorized route supports the required judgment, mark that capability unavailable and explain the limitation; keep unaffected generation, editing and manual work available. A provider lacking Decisions does not, by itself, require an adapter. Never silently switch provider, processing destination, or billing source. Reuse existing reservations, caps, settlement, and reconciliation.

### P1. Policy authority

**[USER DECISIONS RECORDED, October 29; updated by latest clarification]** Approved: View/Edit/Manage defaults; private responses accessible to form creators/managers/editors without a separate reviewer setup; direct staff corrections; immediate submission without a durable delivery buffer; familiar form controls with no respondent uploads; 30-day explicit organization closure; Coach House-managed OpenAI with organization-owner credit purchases and no automatic recharge. The latest form direction replaces the earlier explicit-reviewer/annotation-only proposals. Commercial amounts/terms, actual provider/source qualification and infrastructure retention targets remain distinct. No runtime implementation, payment, provider activation or permission mutation follows from these planning decisions.

Policy evaluation is deterministic and server-owned. Each effect evaluates the current authenticated actor, organization/resource scope, requested action, field restrictions, source capability and current policy revision. AI may explain an unavailable action; it cannot infer a grant from a job title, assignment, connection credential, prior preview or organization ownership. Existing organization-owner proposal approval and `canEditOrganization` publication rules remain distinct.

### P2. View / Edit / Manage and source adapters

**[ANSWERED D3 permission defaults; source adapters still require qualification]** Use three familiar presets backed by explicit action capabilities, not three new global organization roles. Resolve them through existing authorization where possible. Grants are resource-scoped and non-transitive across links. An external editor cannot inspect unrelated workspace records, search the organization, or assign new people merely because one item is shared.

| Preset / action | Allowed scope | Does not imply |
| --- | --- | --- |
| View | Read permitted fields and use permitted saved filters/sorts; personal presentation changes | Source edits, bulk export, other records, private responses or AI disclosure |
| Edit | View plus registered writable fields and explicitly supported create/update commands | Share, connect/rebind a source, change permissions/schema, permanently delete records or approve plan proposals |
| Manage | Edit plus scoped audience/configuration management within the actor's delegable authority; form management includes P4 response access/correction | Organization administration, provider ownership, billing, unrelated private datasets or bypassing source restrictions |
| Export / delete / publish / source connection | Separate named command capability; management UI may expose it only when authorized | A role label alone is not authority; each effect still uses its source owner's command and review/recovery contract |

Resource contracts refine these presets: form Edit includes question authoring and P4 response corrections; form Manage includes that same response access plus permitted configuration. A generic workspace/table grant does not imply access to every form.

Do not display a large permission editor by default: View/Edit/Manage first; show the relevant sensitive action controls when configuring sharing, export, deletion or a connection. Users cannot grant more authority than they can delegate. Show who can access the selected resource before confirmation; changing a saved view's audience cannot widen its source audience.

| Canonical source | Audience rule | Writable MVP fields / behavior | Required evidence |
| --- | --- | --- | --- |
| Existing Coach House record | Existing owner/authz plus explicit resource scope | Only fields the current source schema and writer expose; no generic unrestricted row patch | Two-user allow/deny, stale revision, reload readback |
| New workspace-owned table | Approved workspace inheritance; narrower grant when configured | Declared text, number, boolean, date and approved selection columns; identity/audit/derived fields read-only; schema changes separate from cell edits | Typed field validation, revision guard, scoped query/count and persistence |
| Imported local table | Explicit copy/import and audience review | After validated import, Coach House owns the new dataset; original file is unchanged; mapped editable columns only | Import receipt/provenance, duplicate retry, invalid-row handling without silent loss |
| Linked Google Sheet | Explicit audience check plus live source authority for the execution identity | Declared ranges/columns only; protected/formula/identity cells read-only. Enable cell writes only when adapter qualification proves its conflict strategy; otherwise show read-only with Open source | Current source capabilities, protected range handling, reauth/revocation, concurrent edits, unknown-result reconciliation |
| Coach House form responses | Form creator and authorized form editors/managers can read and correct; optional explicitly granted read-only reviewers; no public/workspace-wide inheritance | Direct answer-cell corrections through the source writer; technical identity/version fields read-only; deletion separate | Immutable published question meaning, stable response identity, revision checks and actor/time/changed-field metadata |
| Optional Sheets export | Explicit copy of authorized native responses; no source access or credentials are lent | Exported edits do not change Coach House; no bidirectional sync or in-app Sheet writer | Preserve canonical response identity, source permissions and truthful export status |

**Connection identity is not user authority.** For interactive linked-source access, check the acting user's current provider access; an owner's token must not become a general proxy for teammates. If an adapter cannot verify that identity/access, use Open source or deny the operation. A published form is different: its manager explicitly authorizes narrow service delivery to one destination/range; respondents receive no provider token or source read access. This delegation cannot be reused for arbitrary table reads or edits. No new Google permission is created as a side effect of adding a Particle.

Google documents per-user file capabilities separately from ACL role labels. Qualification must inspect the appropriate current capabilities and underlying source restrictions; a UI role cannot replace these checks. [Google Drive sharing and capabilities](https://developers.google.com/workspace/drive/api/guides/manage-sharing)

Assignment may offer a separate scoped access grant when authorized; it never silently changes access. Removing a placement removes its membership/view, not the canonical source. Removing source access invalidates cached rows, counts, preview references and search results at their existing authorized boundaries. No platform owner backdoor into private provider files.

### P3. AI processing, purchasing and accounting

**[ANSWERED D6 launch policy; implementation and qualification pending]** Start with the existing Coach House-managed OpenAI route, one qualified default model configuration, organization-owner credit purchases, and no automatic recharge. No BYOK or ChatGPT-plan dependency. Keep provider adapters replaceable; do not build a provider picker with unavailable choices. Adding a provider/model requires the same structured-output, tool, privacy, usage and quality qualification; a registry entry alone does not qualify it.

- **Use:** authorized organization members consume that organization's available allowance within server-enforced limits. External invitees receive no AI-spending authority by default. Owning or editing a Particle does not grant billing rights. Existing user-level balances must not be silently pooled or transferred; reconcile current accounting ownership before an organization allowance is implemented.
- **Buy:** the organization owner initiates an explicit purchase showing price, credits, beneficiary organization and applicable terms. A model cannot buy credits. Payment redirect success cannot grant them; verify the paid provider object and process it idempotently, then independently read the balance. Duplicate events and distinct events for the same payment must not grant twice. Refunds/disputes use linked adjustments, not deleted ledger history or an automatic new charge.
- **Reserve:** show the run's maximum credit authorization before admission where confirmation is required; atomically reserve against remaining available balance. Concurrent runs cannot overspend. Existing tariff ceilings remain until deliberately revised; buying credits does not raise safety caps. No full-balance reservation for a small run.
- **Successful turns (approved November5):** completed metered answers, clarifications and off-topic exchanges consume usage; subjective usefulness is not a billing condition. Deterministic non-inference actions and recovery of paid results do not create new inference charges.
- **Settle:** preserve the currently documented failed/canceled-run member-charge policy. Separate provider cost, member charge and source-write success. Release proven-unused reservations; unknown provider outcomes stay in bounded reconciliation rather than being replayed or silently charged twice. A recovered result/receipt is not a new inference purchase.
- **Explain minimally:** show active provider/model, available usage and a concise run receipt. On exhaustion: retain work, offer an authorized purchase or ask the owner; keep manual editing available. Never silently select a paid fallback.
- **Process:** retrieve only authorized task context; exclude raw submissions from default organization-wide retrieval. A reviewer using AI on responses needs response access and an approved processing route. Disclose processing independently from public sharing. Raw prompts/answers do not belong in analytics or payment logs.
- **Retain:** propose `store:false` for eligible foreground Responses calls; the application owns its saved results. This is not a zero-retention promise. Record the selected model/endpoint features, provider retention behavior and account configuration before activation. Hosted tools, uploaded files and third-party services require their own retention/deletion treatment.

OpenAI distinguishes API application-state retention, abuse monitoring and feature-specific exceptions; `store:false` does not eliminate every retention category. [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data)

Stripe documents duplicate and unordered webhook delivery. The credit writer must reconcile payment-object identity as well as processed event IDs. [Stripe webhook handling](https://docs.stripe.com/webhooks)

**[ANSWERED D6 behavior — latest user agreement]** One organization-wide included allowance refreshes monthly with no included-balance rollover. Consume included allowance first, then purchased credits. Purchased credits carry forward without expiration while the organization remains active. Start with a single **provisional $10 top-up** offered to the organization owner; no automatic recharge and no new pricing-tier redesign. Preserve saved work, manual editing, response intake/review and existing access when AI allowance is exhausted. AI credits meter inference, not ordinary use of the workspace.

**Settlement and closure:** failed/canceled runs charge users zero; provider costs remain recorded separately. Duplicate customer charges are reversed, with payment/credit adjustments linked to the original transaction. On explicit organization closure, refund unused purchased balance; included/promotional allowance has no cash refund value. Consumed purchased usage is not an unused-balance refund. Reconcile in-flight reservations before calculating a refund; do not drop unresolved liabilities when closure purges content. Preserve the minimum required billing records under their existing owner and actual retention requirements, without raw form answers. Payment/provider eligibility failures produce a visible unresolved refund requiring resolution, not a false success or silent forfeiture.

**Provider-loss containment — required S05 safety invariant:** customer charge and actual service expense are separate accounting dimensions. All incurred provider/tool spending counts against finite organization and platform spending limits, including failed, canceled, repaired and retried runs, even when the customer is charged zero. Customer credit release/refund never erases incurred expense or replenishes a service-spend window. Before dispatch, atomically reserve a conservative maximum exposure against both limits; bound concurrent work and check remaining exposure before every paid call. Reconcile usage exactly once under the existing run/accounting identities. Unknown cost retains conservative exposure until reconciled or explicitly accounted for by an authorized operator; a timeout or retry must not turn uncertainty into zero. Limits and windows are explicit server configuration, qualified before activation; no numeric values are invented here. At a limit, stop new paid dispatch, preserve manual work and recovery, and show a concise availability state. Credit purchases cannot bypass these safety limits. Repeated fail/cancel and concurrent cross-organization fixtures must prove bounded exposure and zero customer charge together. No second billing ledger or new customer setting is required.

**Accounting contract:** monthly periods have one server-owned anchor and immutable period identity; retries cannot refill twice. A run reservation identifies its included/purchased allocation and tariff version; monthly reset cannot erase an in-flight reservation or recreate last month's allowance when it releases. A later tariff or monthly boundary does not change that run's agreed charge. Track purchased lots and consumption/refunds so the remaining monetary value comes from the original purchase rather than today's conversion. Existing personal credit balances must not be silently transferred into organization balances. Use current accounting/payment owners and narrowly migrate only missing invariants; no second ledger.

**Still to measure, not invented prices:** included quantity per existing entitlement, credits granted by the provisional $10 pack, credit-to-operation conversion and final sustainable tariff. Before customer billing, S05 produces one versioned tariff from representative qualified cost data and customer value feedback; owner approves final amounts. Approval of the $10 candidate does not claim a profitable pack or authorize sales. Show balance and a bounded usage estimate before unusually expensive work; use the registered operation budget to determine when confirmation is needed, not a model's self-reported cost. Do not promise a fixed number of plans when their work varies.

**Bounded tariff/qualification deliverable inside S05:** use E4's varied generation/revision/retrieval/output cases and existing mocked accounting checks first. For an authorized capped non-production provider evaluation, record actual model/tool usage, successful/failed/canceled/retried runs, p50/p95 cost and latency, provider-cost certainty and delivered-output quality. Compare proposed allowance/top-up economics against the existing subscription entitlement and ordinary customer workload; do not derive retail value from token cost alone. Deliver a tariff candidate, explicit assumptions and a maximum evaluation budget for approval before paid tests or sales. No new provider benchmark platform, broad market study or live spending is authorized by this document.

**P3 proof in S05/E2:** concurrent organization reservations; one monthly refill despite retries; in-flight work across reset; included-before-purchased consumption; purchased carryover; failed/canceled charge zero; duplicate payment and refund events applied once; exhausted credits leave manual work/intake usable; account closure refunds the correctly reconciled unused purchased amount without exposing private responses. S10 reuses this accounting path.

## 8. Collaboration, sharing, and recovery

> **[IN PROGRESS]** Revision checking and public-page commands already exist. **[NEEDS BUILD]** Real public form intake and approved uploaded-asset publication remain gaps. **[NEEDS BUILD/VERIFY]** User-approved external viewer/editor sharing requires a scoped access/invitation contract and implementation verification beyond existing public/private pages.

Validate revisions and permissions at application time. Prevent silent overwrites. Undo applies a validated inverse against current state.

Assign operation IDs before requests; retry with the same identity. Scope deduplication to tenant, actor, command, and payload; reject mismatched reuse. Retain durable receipts for at least the supported retry/replay window. An expired receipt is not proof an effect never occurred: reconcile or reject ambiguous replay before executing again. Deduplicate effects and reconcile unknown outcomes. Cross-store operations require durable recovery; do not imply atomicity beyond the transaction boundary.

> **[NOTE]** Current graph receipts are bounded to 64 and the page service retains its latest-operation receipt. These are different supported guarantees, not a universal permanent ledger. Extend only for the selected effect/retry contract. Provider charges and remote execution require their own reconciliation.

Read authorized data and apply explicit manual edits directly. Keep AI changes reviewable. Publishing, sending, charging, inviting, and source deletion use separate authorized commands; proposal acceptance alone does not authorize them.

> **[ANSWERED]** Proposal approval belongs to the organization owner. Publishing currently uses `canEditOrganization`; those are distinct policies. Do not accidentally impose owner-only publication or let proposal acceptance grant source-edit/execution access.
>
> **[ANSWERED D5]** Include invited external viewers and editors alongside selected public sharing. Authorized users choose and revoke access. External editing uses authenticated, resource-scoped grants; a public bearer link never grants editing. Reuse existing roles where sufficient, but the current public/private page foundation is not proof that external collaboration already works. Source data and organization membership do not become accessible merely because a resource is shared.

Publish selected fields/assets beneath an organization card in a mobile stack. Default to reviewed snapshots; live bindings require explicit support. Private edits do not republish automatically. Public links are revocable and optionally expiring. When a link grants access, use a cryptographically random, unguessable token scoped to the publication/audience; possession never grants edit rights. Check expiry/revocation on each access path.

> **[COMPLETE] Source-confirmed foundation:** draft/review/publish/make-private service and snapshot-only public reader. **[VERIFY]** Connected release acceptance is still open. The inspected page schema has no expiry field; optional expiry is a target, not a shipped feature. Avoid a token-system replacement merely because the current public link is a UUID.

Public forms bind responses to immutable published versions. Validate submissions server-side, limit abuse, deduplicate retries, store responses privately, and return receipts.

> **[NEEDS BUILD]** Persist the published version and submission, enforce access/revocation/body limits/abuse controls, and expose private authorized results. The existing preview stores rehearsal answers locally; it must never display a real submission receipt.
>
**November13 supersession:** [Native form response storage](#native-form-response-storage--november13) governs this MVP; the following earlier destination decision is preserved as history.

> **[ANSWERED D4 product direction; implementation unproven]** Users choose Coach House or a linked Google Sheet for response storage. The form definition, published version, destination binding, permissions and delivery receipts still require a platform owner. **[ANSWERED]** The selected destination is the sole canonical response store, with only minimal delivery/recovery records in Coach House for Google storage; no retained platform backup of response bodies. Respondents cannot edit submitted answers in this release. Retention and the simplified form-collaborator/direct-correction behavior are approved below. Respondent access remains separate from private response access. Never silently substitute another destination.
>
> **[ANSWERED destination authority; proposed mechanics]** One canonical response destination per published form version; a destination change affects future submissions unless a separate migration is requested. Show pending/delivered/failed truthfully, use stable submission IDs and reconcile uncertain remote writes before retrying. Google delivery is not a database transaction with our server: do not claim exactly-once external writes without proving deduplication/concurrency behavior. Preserve version meaning; if responses can be edited directly in Google, define detection/history rather than claiming our database makes those cells immutable.

### Form defaults and retention — approved product direction

Latest user direction: offer familiar forms, keep responses private to the team managing them, allow direct staff corrections, and avoid a specialized compliance workflow. No respondent edits or uploads. These contracts do not claim implemented behavior or legal certification.

- **Collection:** authors choose ordinary form questions and validation using the P4 field menu. Do not add an ID/medical/payment classification flow, extra policy questionnaire or model-based content screening as a prerequisite. No respondent file-upload control. Basic input validation, private access and safe rendering remain required.
- **Audience:** the form manager selects public or invited/signed-in respondents. Submission never grants access to other responses. **[ANSWERED]** Form creators/managers/editors can see incoming responses without separate reviewer setup; responses remain private to authorized form collaborators. Publishing a form does not publish its dataset.
- **Notice:** show collecting organization, purpose, storage destination, retention period and a contact before submission. No unrelated reuse or AI processing outside the authorized task and processing policy.
- **Retention — [ANSWERED D4]:** no default 12-month deletion. Keep canonical responses until an authorized organization manager deletes them, with an annual review reminder rather than an expiration date. An organization keeping useful records for four years should not lose them merely because they are old. An optional explicit per-form deletion period may override the organization default when permitted by its policy. This is approved product behavior; it does not override an organization's applicable retention obligations or published notice. Explicit organization closure uses the 30-day window in P4; provider lifecycle, backup/history retention and transient cleanup require technical qualification; do not confuse them with live record retention.
- **Optional timed-deletion enforcement:** store the scoped policy/version, retention anchor and duration; derive eligibility from the chosen event (initially submission time), not login/activity. A bounded scheduled server job must recheck current policy, record identity, access/holds if supported, and concurrent changes before each effect; record idempotent deletion receipts. Show affected counts and warn before a policy change makes existing records eligible. Any recovery/trash window is additional retained time and must be disclosed separately from final purge. Do not expose an automatic-deletion toggle until the selected destination supports and proves it. The manual-retention MVP does not require a universal retention engine.
- **Google and backups:** a Google adapter may remove only our identified responses with explicit authority, never unrelated rows/the whole Sheet. Lost authority produces a blocked/pending result, not success. Provider history, backups, exports and independently downloaded copies are distinct; do not promise immediate erasure everywhere. P5 excludes durable local answer buffers for Google delivery; canonical response retention remains separate from minimal receipt retention.

**Reference check, October 29:** [Tally](https://tally.so/help/submissions-data-retention) makes timed response deletion optional, permits periods from minutes to years and retains incoming submissions indefinitely when disabled; deleted submissions have a separate 90-day trash period. [Google Vault](https://knowledge.workspace.google.com/vault/retention/retain-drive-files-with-vault) supports fixed or indefinite file retention. Vault file policies are not a per-response Sheets deletion adapter. [Airtable](https://support.airtable.com/articles/3982973603-creating-and-managing-data-retention-policies-in-airtable) separates revision/snapshot retention, trash and configurable inactive-base deletion. These examples support separating policy types; they do not establish Coach House implementation or regulatory sufficiency.
- **Corrections:** no respondent editing or edit links. The receipt names an organization contact. Authorized form creators/managers/editors can correct submitted answer cells directly, such as a misspelled name or email. Record who changed which fields and when; enforce revisions without requiring a correction-note workflow. Do not change the published question/version meaning. Google corrections write to Google and surface source changes truthfully.
- **Recovery and audit:** keep minimal access/change/delivery receipts without raw answers in logs. Google response bodies are processed only in flight for immediate delivery; do not retain them in a durable buffer or background delivery queue. Minimal identity/outcome records support reconciliation without storing answers, as defined in P5. Apply the same retention intent to controlled caches/exports; never promise deletion of recipients' copies.

Revocation denies subsequent authorized reads/writes and invalidates controlled caches, subscriptions and asset grants as applicable. It cannot recall content already downloaded or copied by a recipient. Do not expose connected private records or persist signed private URLs publicly. Preserve failed/offline input without promising conflict-free offline editing.

### P4. Simple form authoring, team responses and closure

**[ANSWERED; latest user direction supersedes earlier reviewer/annotation proposals]** The normal flow is **create questions → share → see responses → edit cells**. Reuse and extend the existing builder; do not rebuild a form platform or add a privacy wizard. Match the supplied familiar question-card interaction using Coach House components, not copied branding. The screenshots define behavior and the target type menu, not proof of current implementation.

#### Form field and interaction contract

| Target control | Typed answer / behavior | Existing versus required |
| --- | --- | --- |
| Short answer / Paragraph | Bounded string; optional supported validation; paragraph is multiline | Existing short/long answer; preserve existing email/number types and saved values, expose their validation naturally without breaking storage |
| Multiple choice / Dropdown | One stable option ID; dropdown is a compact presentation | Existing single choice; dropdown implemented locally in S08 November1. Single-choice Other implemented locally in S08 November1, with a separate bounded text value; dropdown stays ordinary choice |
| Checkboxes | Unique set of stable option IDs; optional Other text | Other implemented locally in S08 November1; reserved version/question-scoped identity plus separate bounded text, never label-based identity |
| Linear scale / Rating | Integer within configured bounds; endpoints/scale labels or accessible rating symbols | Linear scale and rating implemented locally in S08 November1; shared typed controls/validation, keyboard and numeric alternatives. Hosted/release qualification remains |
| Multiple choice grid | Stable row IDs mapped to one column option ID per answered row | Implemented locally in S08 November1: version-bound membership/required rows; mobile stacked controls; up to20 rows and10 columns. Hosted/release qualification remains |
| Checkbox grid | Stable row IDs mapped to sets of column option IDs | Implemented locally in S08 November1: unique permitted column IDs and required rows; same bounded axes/mobile controls; public answers and staff corrections |
| Date / Time | Valid local calendar date or local time, not an implicitly converted UTC instant | Native pickers and timezone-free validation implemented locally in S08 November1; a distinct scheduled-event contract may separately request a timezone |

Question cards support inline title/options, type selection, Required, duplicate, delete and drag/keyboard reorder. Keep ordinary controls visible and secondary settings in one small menu. Type changes preserve compatible values; incompatible options or published response mappings require an explicit change, never silent data loss. Published versions keep stable question/option/row/column identities; adding or changing a draft does not reinterpret older responses. Duplication generates new identities. No respondent file upload, scoring, conditional workflow engine or payment integration is implied. Author-added decorative images are separate from respondent uploads and may reuse qualified assets without blocking basic form delivery.

**AI and external forms:** AI can draft the same typed form definition a person edits, or suggest using an existing/new Google Form when that is simpler or already fits the organization's workflow. Represent an external form as a useful link/step on the plan. Do not require rebuilding it in Coach House. A linked Google Form is separate from Coach House native intake and optional Sheets snapshot export. Do not claim automatic external-form creation, editing, embedding or response sync without a real qualified integration; link-out is sufficient for the suggestion. Native basic forms remain in scope; this option does not silently remove them.

#### Team access and direct corrections

Creating a form grants its creator form management; authorized form editors/managers can view incoming responses and edit answer cells. Make this meaning clear in the existing sharing control; no second mandatory reviewer list or publication setup. View-only plan/public access does not grant private response access. A manager can grant scoped read-only response review when needed. Source restrictions still apply: connecting a Sheet does not give teammates the connector owner's credentials or Google permissions. If the source blocks access, show that boundary and the existing access/connect action rather than silently broadening it.

Correct cells through the canonical response writer with stable response identity, validation, current revision and independent readback. Record actor/time/changed-field identifiers; do not turn this into a mandatory annotation or approval workflow. Technical submission ID, timestamps and published-version linkage are not editable answer cells. Keep a user's unsaved edit when another edit conflicts. For Google, update the canonical cells and do not retain answer copies in platform logs/history. A submission retry must return its existing receipt and never restore the pre-correction answers. Respondents still cannot edit after submission. Export/deletion/sharing remain separately authorized actions within the existing permission system.

**Notice:** use a concise pre-submit organization/contact, destination and actual retention explanation; disclose enabled AI processing where relevant. No new blanket checkbox or sensitive-data questionnaire. Public sharing never includes the response table automatically.

#### Explicit organization closure

**[ANSWERED: 30 days]** Organization owner requests closure; stop public intake/publication and new AI work immediately. Allow a **30-day restricted export/cancel window**, then purge Coach House-controlled organization content. Export still requires each dataset's authority: closure does not broaden response access. An owner may request earlier permanent deletion with explicit consequences. Canceling a subscription, a payment failure, removing a member, disconnecting Google and deleting one person's login are not organization-closure requests. Closing one organization must not delete a shared user identity or another organization's records. P3/D6 governs refund of unused purchased AI balance; closure never converts included allowance into cash.

**Closure mechanics:** stop admitting new writes, reconcile in-flight canonical effects and revoke organization-scoped runtime/connector credentials. Preserve only the restricted access needed for authorized export and canceling closure; no new submissions or background AI actions. Canceling closure does not silently republish pages or restore revoked grants. Google files remain in their external owner's account; remove Coach House bindings/grants, not entire external files. A separately authorized source deletion must finish or report blocked before disconnecting its credential. At the deadline, export delays do not silently extend retention; show the deadline in advance and report failed cleanup explicitly.

**Lifecycle schedule — proposed engineering defaults, subject to measured qualification before activation:**

| Data class | Retention / deletion rule | Required boundary |
| --- | --- | --- |
| Canonical responses, including staff-corrected answers | Until authorized deletion or the explicit configured retention rule; closure follows the approved 30-day window | No age-based default purge; deleting a placement or archiving a plan does not delete its source |
| Individually deleted Coach House response | Deny access at accepted deletion; target removal from live controlled stores within 24 hours; no new user-facing trash feature in this release | Confirm irreversible intent; include derived excerpts and controlled exports. Pending/failed purge is not completed erasure |
| Google response deletion | Delete only the stable identified response through a qualified authorized adapter | Recheck identity after row movement; no row-number-only delete, whole-file deletion or promise to erase provider history. Revoked access reports blocked |
| Raw response caches / telemetry | No durable answer cache; request-local processing only; exclude answers from logs and traces | Authorized browser view memory is cleared on scope exit/revocation where controlled. Already downloaded copies cannot be recalled |
| Temporary Coach House-generated exports | Expire download authorization and delete temporary artifact within 24 hours | Recheck access at generation and download; background generation cannot expand export rights. User-downloaded copies have separate ownership |
| Minimal intake delivery receipts | Terminal records: 30 days after resolution; unresolved records: at most 90 days from admission, followed by expiry without claiming a successful submission | No answer bodies or unnecessary respondent identity. Admission credentials bind a fixed expiry: a purged receipt never makes an expired operation eligible for a new write. Unknown outcome is not proven absence; never resubmit automatically |
| Controlled backups and object history | Use the verified configured recovery horizon, disclosed separately from live deletion | Inventory database, object storage, PITR, manual exports and log drains. Do not assume database backup includes uploaded files or promise a per-row purge from immutable backups |
| Deletion suppression records | Minimal opaque identifiers until every backup capable of restoring the deleted data has expired or been safely retired | Restore in isolation; replay deletions/revocations before reopening access, subscriptions or AI retrieval. Protect suppression records independently of the database restore point |

The receipt schedule applies to public intake recovery only. It does not shorten canonical run/application history, payment records or security evidence by analogy. Those existing owners must have separately documented purposes and retention; answer content may not be retained as billing evidence. Any exceptional retention obligation needs a named basis, restricted scope and end/review condition; do not invent a universal legal-hold system for MVP.

**Qualification, not a new product choice:** before activation, S07/S08 records actual configured backup/history/log horizons, expiry enforcement, deletion worker ownership and retry/alert behavior, and verifies the proposed time targets. If a target cannot be met, revise the published policy before launch; do not silently advertise it. No production settings were inspected or changed in this pass. Supabase documents plan/configuration-dependent database recovery windows and explicitly excludes Storage API object contents from database backups; source documentation is not evidence of our account settings. [Supabase backup documentation](https://supabase.com/docs/guides/platform/backups)

**Required proof:** deleting a response removes its derived access; closing one organization leaves another untouched; an owner without dataset access cannot export answers; subscription cancellation does not delete data; an expired receipt cannot admit a duplicate write; uncertain Google outcomes never become successful by expiry; a restored backup cannot resurrect deleted records or revoked public grants; a disconnected Google account does not cause unrelated row/file deletion. Exercise worker failure and retries and independently inspect each controlled store. A documentation check alone passes none of these runtime gates.

### P5. Immediate submission and visible responses

**November13 supersession:** [Native form response storage](#native-form-response-storage--november13) governs this MVP; the following earlier destination decision is preserved as history.

**[ANSWERED D4 — current native-storage direction]** Submit directly to canonical Coach House storage. Do not build a durable answer buffer, delayed delivery queue or 24-hour retry service. The buffer was proposed for provider-outage recovery; the user chose immediate submission instead. Google Sheets snapshot export is optional and is not an intake destination. A response becomes available to authorized reviewers when its canonical write is confirmed, not after a batch or scheduled delivery.

**Submit contract:** validate the immutable published form version, audience, destination, request limits and answers; establish a stable submission identity and minimal recovery record; perform the destination write during the bounded submission request. Return success only after canonical persistence is confirmed. For Google, verify the destination row/reference through the qualified adapter; for Coach House, confirm the database commit. An idempotency record contains no retained Google response body and does not turn into a delivery queue.

| State / event | Behavior | User-visible truth |
| --- | --- | --- |
| Editing | Keep answers in the current form session; do not expose partial typing as submitted responses | Editable form |
| Submitting | Disable duplicate dispatch, preserve current answers and submission identity; perform direct validated write | Submitting |
| Confirmed write | Return canonical receipt/reference; invalidate the authorized response view and display the new response | Submitted; reviewer sees confirmed data |
| Proven failure before write | Keep answers in the current form; allow deliberate retry after correction or restored access | Not submitted; retry available |
| Timeout / lost connection after dispatch | Keep answers and original identity; query outcome before allowing another write | Checking submission; do not claim failure or success |
| Confirmed prior write on recovery | Return the existing receipt without issuing another write | Submitted once |
| Outcome remains unknown | Retain identity-only reconciliation where permitted; offer status/contact and block blind duplicate submission | Submission unconfirmed |
| Destination unavailable / access revoked / schema mismatch | Fail safely; do not switch storage or accept answers for later background delivery | Not submitted if absence is proven; otherwise unconfirmed |

**No retained answer queue:** Google-bound answers exist only in the respondent's active form state and necessary in-flight processing, then at Google after delivery. Exclude raw answers from server logs, tracing, durable job payloads, dead-letter queues and platform backups. No automatic offline queue, local-storage answer archive or promised draft recovery after the browser closes. Normal browser/server memory during request handling is not a new delivery store. Coach House-selected responses remain canonical platform records under the approved retention policy.

**Visible as submissions arrive:** the private response view uses the same destination adapter and authorization as submission/readback. A confirmed local write triggers authorized view invalidation/subscription updates; Google writes trigger source re-read rather than displaying a second canonical copy. An already-open review view updates without requiring a full page reload, using supported subscriptions or bounded refresh while visible. On reconnect/focus, re-fetch and show stale/unavailable state if the source cannot be read. Respect active filters/pagination: update authorized counts and offer a new-response affordance without jumping the reviewer's selection or overwriting their cell-edit draft. Responses submitted through Coach House and later edits made directly at Google must remain distinguishable. Direct Google changes use the adapter's supported freshness mechanism, not an invented instant-push guarantee.

**Duplicate safety:** double-click, concurrent requests and a lost success response must resolve to one canonical submission. A stable ID alone does not prove remote deduplication: qualify the Google adapter's destination identity, concurrency and reconciliation strategy before enabling it. Do not retry a write whose absence is unproven. Receipt lookup requires an unguessable capability or authenticated scoped access; a submission UUID alone is insufficient. Do not collect an email address just to support recovery. A receipt never grants response editing or access to other submissions.

**Scope:** complete submitted responses appear promptly. This decision does not authorize keystroke capture, live viewing of unfinished applications, respondent editing after submission or autosaving incomplete responses. P4 records approved 30-day organization closure; controlled backup and receipt schedules still require technical qualification. No additional product questionnaire is needed for basic form operation.

### P6. Policy acceptance and remaining decisions

Specification fixtures must cover:

1. An ordinary workspace editor without form-collaborator or response access cannot read a private response table; authorized form creators/editors/managers can.
2. A form creator/editor/manager can view new responses and correct a name/email cell without another reviewer setup; an external form editor cannot enumerate neighboring forms or records.
3. Linking a Sheet neither lends the connector's full identity to teammates nor creates Google grants. Protected cells and unqualified concurrent writes stay unavailable.
4. Dropping a local table offers an explicit imported copy and audience; dropping an existing document preserves its original source permissions.
5. Revocation between preview and apply denies the write and clears authorized cached views. Assignment alone changes no grant.
6. Immediate write confirmation, proven failure, revoked provider access and unknown remote outcomes produce distinct receipts. Lost responses/double-clicks do not duplicate submissions; answers remain in the active form for safe retry. No durable answer queue exists. Already-open authorized review views update from confirmed canonical submissions without a full page reload; filters and edit drafts remain intact.
7. Two simultaneous AI requests compete against one available balance correctly; duplicate payment events/objects grant once; unknown settlement cannot double charge.
8. No AI route, access grant or purchase policy is activated merely by editing this planning document. A retry of the original submission cannot overwrite a later staff correction.

**Policy decisions updated.** Latest user clarification simplifies forms: creators/managers/editors see and correct responses, no respondent uploads/edits, familiar question controls, optional Google Forms link-out, and 30-day explicit organization closure. This supersedes separate reviewer setup and annotation-only correction. Immediate submission and managed OpenAI/owner purchases/no auto-recharge remain approved. Commercial quantities and technical source/retention qualification remain explicit; P3 now records approved allowance/reset/carryover/refund behavior. S01–S11 reconciliation is recorded in section 9; section 15 records the completed consistency/coverage review and remaining commercial/qualification gates. Current P10 allocations and AR5 dependencies govern implementation; unresolved qualification blocks only affected behavior.

## 9. Implementation dependencies and exit evidence

AR5 is the only current build order. The form milestone precedes unrelated migrations. P01–P10 owns execution; S01–S11 below identifies retained product/acceptance areas, not a second queue or initial-launch instruction. Original implementation receipts and obsolete sequence/Next paragraphs are archived. Preserve all required functionality; do not infer completion from an old checkbox or restart completed work without changed evidence.

### Preservation and security dependencies — November11 amendment

**Data preservation is non-negotiable.** Infrastructure changes must preserve every user's uploaded files and bytes, file versions, documents, notes, form responses, canvas records, plans, relationships, permissions and connected-provider references. Use backward-compatible migrations and preserve canonical identities, revisions and references, including published/guest copies and their independent access/withdrawal. Never silently delete, overwrite, orphan or disconnect user data; never delete unknown Storage objects. Authorized product edits/deletions retain their existing explicit scope; migration is not deletion authorization.

**Migration acceptance:** reconcile affected records, bytes, identities, relationships, grants and provider references before and after the change; counts alone do not prove preservation. Verify existing clients/readers/writers remain compatible and perform independent readback. Before a risky migration/cutover, verify recovery for its exact affected data using existing backups/snapshots or a lossless rollback/forward-repair path, including stored bytes and access state; a written rollback plan or metadata-only backup is insufficient. Missing recovery proof or unexplained differences block that change, not unrelated development. Record evidence in the existing checkpoint; do not build a second recovery system.

**Required versus deferred:** finish essential legacy folder-binding/Storage cutover, tenant isolation, permissions, revocation, secure writes, compatibility, existing-data preservation and safe migration. Reuse qualified implementation; reopen it only for a concrete regression or changed dependency. Previously excluded independent historical-restore/deletion-revocation infrastructure, self-service organization closure and speculative security expansion remain deferred. Verified recovery for the migration being performed is required; it does not reopen the deferred historical-restore program or authorize privacy/closure activation.

| Capability | Genuine dependency and permitted progress |
| --- | --- |
| Legacy restricted-file binding/privacy controls and private Storage cutover | Remain disabled until their remaining relevant-environment compatibility, historical-copy reconciliation and old-link/cache/direct-Storage access gates pass. Local internal admission proof is not activation proof; migration80000 remains unapplied. |
| Indexing, retrieval, saved guidance/Memory, answers or artifacts using an affected source | Exclude only sources whose identity, audience, revocation or retained-copy handling is unqualified. Before disclosure or apply, use the canonical current source/permission checks; derived indexes, snippets, caches and guidance cannot grant access or disclose revoked source content. Unknown lineage is not permission. |
| Hybrid retrieval, explicit organizational memory, capability catalog, decision layer, connected-data integrations and functional canvas outputs | Independent implementation may proceed now through existing qualified source readers/writers or controlled fixtures. Each enabled real path still needs its own authorization, source freshness/revocation, provider, persistence and output evidence. No global file-security prerequisite for unrelated sources, catalog/schema work, decision logic or artifact interactions; fixtures do not establish live acceptance. |

### Required, later, and conditional

| Disposition | Product capability | Launch boundary / existing owner |
| --- | --- | --- |
| **Required** | Private durable chats; Answer/Clarify/Propose/Apply; pending and accepted-plan revision; actual supported note/document/form outputs | S05/S10. Reopen, revise, save and continue the same work without duplicate artifacts, lost history or unrequested edits. Accepted-plan title/membership/connection proof does not certify content editing or pending-proposal refinement. |
| **Required** | Shared executable capability definitions; supported organization/people/program/goal/decision data; scoped saved guidance; full-text plus semantic retrieval | S04/S05/S09/S10. Extend existing owners; manual and AI paths reach the same authorized handlers. Explicit guidance is inspectable/editable/deletable; automatic memory extraction is not required. |
| **Required** | Computer/Drive attachments and actual supported document content; selected Sheets/financial answers | S04/S09 and composer owners. Selection → permitted extraction/query → grounded answer/artifact → reopenable source. A filename, empty attachment chip or model-calculated total does not pass. Exact formats/operations are bounded in the source matrix before exposure. |
| **Required** | Editable native forms, selected publication, Coach House response storage, private response review/correction and complete CSV export | S06/S07/S08/S09; November13 native-storage amendment governs. Reuse native proof; retain full export and authenticated evidence; requalify affected changes. Google Sheets snapshot export is optional follow-up, not an intake or release dependency. |
| **Required** | Qualified decision adapter; supported Gmail retrieval/draft/send; Calendar read/create/update; real funding research/results | S04/S05/S10. Each needs a bounded source/action contract, permission checks, truthful result/receipt and actual provider evidence. General automation and arbitrary connectors are not implied. |
| **Required** | Manual planning/editing, responsibility/progress, collaboration, source-backed tables, selected sharing and usable canvas results | S01–S03/S06–S10. Reuse implemented behavior and valid evidence. Preserve whole-plan Add/drop; accessible Add is required. No new visual design language. |
| **Required before full commercial launch** | Team-funded AI, member limits/defaults, one simple owner credit purchase and automatic fulfillment | S05/P3. Stripe engineering follows a useful AI loop; it is sequenced later, not removed from MVP. Approved tariff, actual accounting and payment qualification precede sales. Existing spend controls precede every paid operation. |
| **Required across all enabled scope** | Tenant isolation, permissions/revocation, secure writes, existing-data and identity/reference preservation, compatibility, concurrency/idempotency, bounded spend, verified migration recovery and hosted release acceptance | S11 with each owner; follow the November11 preservation/dependency amendment. Essential file security remains required; migration recovery is not deferred historical-restore infrastructure. Block only the affected unqualified capability; missing access or failed evidence does not make required functionality optional. |
| **Deferred** | Independent historical restore/deletion-revocation infrastructure and dependent self-service organization closure | November3 decision stands. Keep controls disabled and retain the approved support-assisted deletion path; ordinary live revocation, deletion obligations and required financial reconciliation remain. |
| **Deferred** | General Sheet cell editing; personal wallets/guaranteed member allocations; Stripe Connect donations/recurring support | Keep optional Sheets snapshot export separate from arbitrary edits, team caps separate from owned funds, and platform credit checkout separate from S12 Connect. |
| **Deferred** | Automatic memory management, advanced reranking, dynamic tool discovery, automatic model fallback, subagents/skill-loading, workflow-engine replacement, general bidirectional sync | Basic saved guidance, hybrid retrieval and one bounded decision integration remain required. No speculative automation is needed to complete them. |
| **Deferred** | Individual-result dragging, coach handoff, full Accelerator conversion, connector marketplace, custom domains and the110-item future catalog | Preserve already working whole-plan drag/Add and existing supported tools. No feature expansion to make the roadmap look complete. |

### Contracts that still need an exact answer

These are bounded delivery gates, not invitations to restart discovery. The approved refinements below resolve the listed product choices where noted; remaining engineering proof stays open. Record qualification in the existing owner/checkpoint before the affected behavior is enabled. Do not reopen accepted choices or treat them as implementation evidence.

| Weak spot | Exact clarification / proof needed | Owner / latest safe point |
| --- | --- | --- |
| **History versus live authority** | Define retained message parts, source-derived content handling, artifact references, page limits and authorized deletion. History may remain readable when a proposal becomes stale, but it never grants fresh access or permission to apply it. Separate the12-turn runtime limit from paginated conversation history; choose bounded context selection rather than simply raising request ceilings. | S05/K1, row1 persistence contract. |
| **Pending versus accepted edits** | The current “accept first” continuation conflicts with required pending refinement. Define supersession under the existing proposal owner and what an older tab can view/apply. Specify content fields/writers for saved notes/documents separately from plan title/membership/links. No implicit acceptance, duplicate plan or silent overwrite. | S05/H4–H5, row3. |
| **What connected actually supports** | One versioned matrix must list each supported format/source/action, execution identity, OAuth/access requirements, extraction coverage, writable fields, size/time bounds, freshness and source location. Current TXT/Markdown/CSV/JSON/DOCX evidence is not PDF/OCR or Drive-body proof. Identify necessary format gaps explicitly; do not advertise arbitrary uploads as readable. Google account/provider readiness must be checked early, without assuming a connected badge means qualified production access. | S04/S09/K4, before each adapter; readiness check begins with row1. |
| **Guidance permissions and placement** | Use the approved Account settings Memory entry/summary and scoped add/edit/delete/off controls below. Specify existing shared-guidance management authority, revision/conflict behavior and retention; chat is not the only save path. Canonical facts stay canonical; chat deletion is not deletion of accepted work or independently saved guidance. | S04/K8/P2, row2; no automatic shared-memory promotion. |
| **Financial answer contract** | Pin supported exact query/calculation operations, typed values/formula results, currency/period, missing rows and partial-range treatment. Recommend starting with bounded totals/counts/comparisons over selected authorized ranges. Return reproducible inputs/range and calculation result; never silently combine currencies/periods or claim corpus-wide completeness. | S09/K6, row2 source matrix and deterministic fixtures. |
| **Optional Sheets export follow-up** | November13 native-storage amendment removes Sheets-only intake from MVP. Preserve prior provider findings; do not repeat investigation or contact Google to block native delivery. Any future explicit export creates a copy with truthful status and leaves canonical Coach House responses intact. General Sheet editing and bidirectional sync remain outside scope. | S08/S09/P2/P5; follow-up only after native MVP acceptance. |
| **Decision provider and thresholds** | Pin eligible account/API/version, permitted inputs, labeled decisions, uncertainty behavior, measurable quality/latency/cost thresholds and budget. Compare only with approved data/spend. Neither provider's documentation or a model confidence score proves suitability. | S04/S05/E4, before row5 comparison/selection. |
| **Gmail/Calendar action envelope** | List exact read/draft/send/create/update actions, supported thread/recipient/timezone/recurrence cases, actor versus service identity and approval-to-receipt binding. Define changed-draft reapproval, unknown-result recovery and safe unavailable states. Do not imply all mailbox/calendar features, recurring-series editing or arbitrary background execution. | S04/S05 source/action matrix, before row6 exposure. |
| **Funding freshness and research scope** | Set the allowed public-source/search route, geography/eligibility filters, meaning of “previous7days” (posted/updated/discovered), checked time and expired/unknown handling. Recommend on-demand saved/refreshable results first; recurring outreach is not authorized. No-result cases must remain useful without invented opportunities. | Original08/S04/S10, before row7 provider testing. |
| **New AI work and commercial terms** | Apply the approved metered-turn rule including clarification/off-topic exchanges; platform-funded bounded indexing, operation-quoted decision cost and explicit owner default member caps. Keep failed/canceled zero-customer-charge policy and total provider-exposure limits. Still qualify included/pack quantities/conversion and Request credits delivery behavior; no subjective usefulness discount. | P3/S05: settlement before charging affected operations; pricing/defaults before row8 sales/rollout. |
| **Current access and exact release candidate** | The November3 receipt recorded cached private Storage downloads after membership revocation. Reverify/fix the affected enabled delivery boundary; do not bury it under deferred historical restore. Pin source/schema/configuration/flags for actual staging and production candidates, including how canvasChat moves beyond a query-flag experiment. Preserve staged migration history and existing user records. | S07/S11, preparation alongside rows2–3 and mandatory before release. |

**Meter usage, not subjective usefulness — P3/S05.** A successfully completed metered answer, clarification or off-topic exchange consumes the selected organization's credits under its disclosed versioned tariff. Do not classify replies as free because the assistant considers them unhelpful, unrelated to the workspace or only a question. Remove the assistant's earlier free-clarification proposal. Deterministic UI actions, ordinary reads/edits, reopening history and retrieving an already paid result do not initiate a new inference charge. Internal decision/generation/tool costs belong to the operation quote and existing exposure ledger, not additional surprise charges. Platform-funded background indexing with finite limits and owner-selected default member caps are accepted; a new member has no AI allowance until an explicit default/override exists, and existing members are not silently changed. The prior failed/canceled-run zero-customer-charge policy remains distinct and unchanged; all incurred provider cost still counts against service limits. Never use failure/cancellation to create unbounded free provider work. Actual tariff quantities remain measured commercial values, not inferred approval of invented prices.

**Deterministic first; very concise user replies — S04/S05/S10/E3.** Use registered code paths for known commands, permission filtering, validation, source reads, calculations, deadlines, dependency transitions, rendering and layout. Use models for interpretation, evidence synthesis, writing and genuinely uncertain judgments. Do not add a model call where a deterministic handler can finish the action. Default assistant output to the fewest words that convey the answer, necessary question or result; no preamble, repeated plan narration, unsolicited reasoning essay or routine internal accounting/status copy. Ask only for missing information that changes the result or blocks a required step, and retrieve permitted existing information first. Put generated application/document content in its editable artifact, rather than repeating it in chat. Keep essential uncertainty, action confirmation and expandable source evidence available; brevity must not omit a material constraint or corrupt an application answer. These are shared behavior/evaluation rules, not a UI redesign or an arbitrary word cap on requested artifacts.

Extend the existing Particle/capability registry into the following bounded composition contract; do not create a second graph/runtime or permit AI-authored JSX/CSS:

| Plan element | Permitted data / canonical authority | Presentation and actual operation |
| --- | --- | --- |
| Objective/plan | Independent plan/composition identity, title, outcome, memberships and revisions under AR2 | Existing board projection; propose/edit through the same plan writer. |
| Work step | Short title, editable brief/checklist, eligible human assignee, relevant dates, source/artifact references | Compact existing node; inline expansion/editor with a real save path. No agent avatar pretending to be a teammate. |
| Decision / missing information | Precise question, supported choices or typed response, evidence, authorized decider and outcome-linked dependencies | Existing decision/form controls; answers update the owning record and recompute only affected readiness/branches. Unknown requirements remain explicit. |
| Working artifact | Existing registered note/document/form/table/opportunity type, source ID, revision, allowed editable fields and provenance | Render the real artifact/editor. A filename or prose promise is not a created document/form. |
| Dependency / branch / join | Stable endpoint IDs, supported relation/outcome and required-versus-optional participation | Deterministic graph validation/layout. Never copy the prototype's generic completed-node count over the approved progress contract. No arbitrary autonomous loops. |
| Evidence and proposed effect | Source location/revision, extraction coverage, proposed changes, approval state and execution receipt when applicable | Details on demand; a referenced source grants no new access and a proposal is never labeled completed execution. |

Each registration must bind input/output schemas, allowed child/content slots and bounds, canonical reader/editor/writer, action/permission and revision checks, capability availability and result rendering. AI chooses from permitted registrations and proposes typed data/operations; code validates and places it. Make title/brief/assignment/content editable through existing controls before calling a generated element usable. Preserve stable identity through revision and canonical Add/whole-plan drag. Use measured, deterministic layout with existing locked/manual positions, clearances and reduced-motion behavior; the model does not decide CSS, pixel coordinates or new controls. Clicking a node need not open fullscreen or a new sidebar. Adding results to the workspace uses existing Add; placing selected content on a shared/public page remains the separate existing explicit publication flow, with audience/source/asset review. Do not interpret “add to page” as permission to publish private material. No mandatory transfer of the prototype's appearance to all current particles.

**Memory in account settings — K8/S05.** The user does not have to type a special command to manage saved guidance. Add Memory to the existing account settings menu; follow the supplied screenshots' compact Enable memory control, readable Memory summary with updated time, close action and overflow containing About memory and Delete and turn off memory. Provide inspect/add/edit/delete through that same settings surface using existing primitives; an explicit conversational save request is an additional route to the same writer, not the only route. A summary is a projection of saved entries, not a separately invented factual biography. Do not import facts or prices from the screenshot into organization records.

Keep private, organization-scoped preferences separate from explicitly authorized shared organization guidance. Show the scope before saving; shared changes require the existing management authority. A personal toggle cannot disable or erase the entire team's guidance. Turning memory off stops using/saving it for that scope; Delete and turn off also removes that scope's retained guidance and invalidates derived context/index entries. It does not delete chats, accepted plans/documents or required accounting records. Settings changes and saved-guidance correction/deletion must affect subsequent retrieval. No automatic extraction of personal/team memories is implied; it remains deferred unless separately requested. Reuse the approved settings placement and compact dialog style; no independent memory dashboard or control on every chat message.

**Funding discovery → application decision tree — S04/S05/S10.** Finding a potential opportunity is the beginning. Retrieve the actual application instructions, eligibility, award terms, deadline/timezone, required documents/answers, word/format limits, match/reporting obligations and submission steps where accessible. Preserve source URLs/versions/checked time and distinguish known requirements, inferred planning suggestions and unanswered facts. When instructions are unavailable or behind an inaccessible portal, say which parts are missing; never fabricate the application outline.

Build an editable plan using the registered grammar: eligibility/go-no-go decision → necessary evidence/questions → narrative/budget/attachment drafts in parallel where independent → required review → user-owned submission step. Reuse permitted organization documents and facts first. Questions belong to the affected step and ask only for gaps; never invent accomplishments, financials, commitments or answers to meet eligibility. Accepted answers feed the same draft/source owner with revisions. Preserve unrelated work and allow iterative chat or direct edits before adding to the board; continue the same artifacts after Add. Drafting never sends outreach, submits an application, signs certifications or guarantees funding.

Support opportunity-cost comparison with explicit inputs: eligibility fit, verified deadline, award range/restrictions, estimated staff effort, required cash match and ongoing obligations. Deterministic calculations compare cost/effort when inputs are known; estimates and user assumptions are labeled. Do not invent win probabilities or expected returns. Explain priority in a short reason, with evidence/details on demand. The accepted initial research mode is on-demand, saved and refreshable; “last7days” uses source-reported publication/material update, with discovery time separate. Evaluate real requirement coverage, faithful drafts, missing-information questions, preservation and useful prioritization, not just the number of found grants. Broader funding-provider expansion still requires an explicit supported-source contract.

**Folders, workspace audiences and AI context — P2/S04/S09/S11; required MVP scope.** Reuse existing organization/project file browsing and folder interactions. Inspected owners: `member-workspace/lib/project-asset-folders.ts`, `server/project-asset-folder-actions.ts`, `components/projects/project-asset-folders.tsx`, composed by `member-workspace-project-detail-tabs.tsx`. Existing `assetFolders` stores folder ID/name and file placements in project options, with create/rename/remove/move and project-level authorization/revision guards; it has no folder audience/ACL fields. Existing organization document access and Particle source checks are reusable enforcement points, not proof of private folder isolation. Named canvases also appear in organization board state; a canvas label or hidden UI is not an access boundary. Qualify the actual server/DB workspace-scope model before adding department isolation.

Required behavior:

- Users can create folders and choose their permitted audience: private, explicitly invited people, or selected workspace audiences using existing View/Edit/Manage capabilities. Workspace audiences such as Finance, Board, Communications, Home and Programs are configurable scopes, not hardcoded universal roles. Board/Finance may be granted several folders; Communications may be granted Home/Programs while denied Finance/Board. Neither assignment nor a workspace name grants access. Invitations grant only the reviewed resource scope after identity verification; do not grant organization administration or AI spending implicitly.
- Enforce actor/organization membership, workspace audience, owning-folder/document permission and external source authority together. A shared folder cannot lend its owner's Drive access. Preserve existing access during migration; do not turn all files private/public based on a guessed default or bulk copy them into a new store.
- One canonical document retains its identity. Folder placement/aliases and board references do not create independent grants or duplicate content. Private/invite-only must protect the document's actual read/download/edit/search routes, not merely hide a folder. Moving a file across different audiences must check and disclose the access change before committing it; linking into a broader folder cannot silently widen access. If nesting is introduced, inherit parent access by default and allow narrowing; exceptions require an explicit reviewed grant, not accidental union of every linked folder.
- Workspace context is an explicit set of eligible folders/sources, intersected with the requesting user's permissions. Being personally authorized for Finance does not automatically inject Finance into a Communications chat. Explicitly selected additional context still needs source access and an appropriate result audience; a broad shared-board artifact cannot silently disclose a private source through generated text. Review/scope the result or remove restricted content before broader sharing.
- Apply the same policy to folder/document names, counts, +/@ discovery, body extraction, keyword/vector results, caches, saved guidance, citations, restored source-derived messages, generated previews, downloads and edits. Filter before model disclosure and recheck current authority before writes. Revocation invalidates affected derived data and prevents new access; moving a document or adding a Particle cannot bypass it.
- Reuse folder rows, search, existing access controls and invitation patterns. No new dashboard. Verify owner/member/invitee/outsider cases, Board-versus-Communications context, multi-folder references, revoked access, concurrent moves/grants, lost replies and existing-record migration against actual server/DB and file paths.


### Retained capability and acceptance areas

#### S01. Registered manual plan, reusable note and source editing

- **Binding contracts:** A2–A4; B3/B5 registry boundary; U1/U2/U6/U9 and V01–V03; L2–L4; P2; O1/O3.
- **Usable outcome:** create an objective and plan, add or reuse a workspace note, edit the canonical note, reorder/detach membership, save and reopen. The same note in another authorized plan reflects the content edit; detaching does not delete its source.
- **Owners:** `F/workspace-particles/lib/particle-registry.ts`, `particle-schema.ts`, `particle-plan-schema.ts`, `authorized-mutation.ts`; O1 graph writer/session; O3 note editor/client; `F/workspace-objectives/hooks/use-particle-plans.ts` and existing plan controls.
- **Work:** extend the current registry with typed source binding, allowed views/actions, runtime input/result schemas and availability. Keep server handlers/authentication separate from serializable descriptions. Bind the existing manual controls to these contracts; retain existing source writers. Make shared-content versus membership edit scope visible. Adapt current stored identities without renaming enums, duplicating sources or bypassing the single-person-placement invariant. Revalidate stored data/proposals at the boundary.
- **Completion:** New UI follows applicable U contracts. U-shell/U-edit/U-actions/U-reuse/U-recovery, O1/O3 and E1/E2: create/edit/reuse/reorder/detach/reload; independent canonical readback; unauthorized and stale writes rejected; legacy graph fixtures load; another plan's membership survives. Include failed-save recovery and keyboard reorder. Use existing particle persistence/operations/note test seams; prove actual owner wiring, not just registry-object shape.

#### S02. Predictable expansion, return and optional walkthrough

- **Binding contracts:** U3/U4/U10/U11 plus U-island; approved navigation/projection rules in sections 13–14; O8.
- **Usable outcome:** select a Particle, explicitly expand/edit, follow a plan item, traverse optional Next/Back, then return without losing draft, selection or context.
- **Owners:** existing canvas focus handlers; `F/workspace-ontology` projection/state/URL state; `F/workspace-particles/lib/layout-coordinator.ts` and measurement/layout owners; objective plan-row focus integration. O8 identifies the navigation boundary.
- **Work:** one personal return-state path, stale-navigation cancellation and measured expanded bounds including assignments. Preserve manual/locked positions and newer collaborator movement. Add optional walkthrough controls to the same focus path; define order from plan membership and relationship semantics. Direct navigation remains available. Adapt only the reference traversal/geometry helpers already approved in sections 12–14.
- **Completion:** New UI follows applicable U contracts. U-preview/U-layout/U-responsive, O8, E1/E2/E5: keyboard/touch/reduced-motion parity; no plan writes during navigation; missing/revoked targets recover; exit restores valid context; late layout/navigation cannot override later user intent. Exercise a near-cap graph and an expanded editor with an unsaved draft.

#### S03. Honest progress and responsibility

- **Binding contracts:** D2; U2/U5/U-suggestions/U-assignment; P2; O1.
- **Usable outcome:** the ring/status and assignment control tell the user what is measured, who is accountable and what blocks completion. Changes survive reload without granting access to assigned contacts.
- **Owners:** Particle status/plan presentation in `F/workspace-objectives`; graph schemas/operations/authority in `F/workspace-particles`; existing contact/member references. Verify the current role bindings before adding fields.
- **Work:** implement the chosen D2 transition/denominator/evidence rules as deterministic functions and authorized mutations. Bind all affected summaries to that same calculation. Keep accountable owner, contributors, contact and approver distinct. Use existing membership representation where sufficient; add a versioned compatible field only for an unmet invariant.
- **Completion:** New UI follows applicable U contracts. U-status and E2/E5: duplicate memberships, references, optional/unselected branches, zero denominator, reopen and newly required work behave exactly as the resolved policy specifies. Test unauthorized completion/assignment and concurrent edits. Navigation or opening a resource never completes work implicitly.

#### S04. Grounded context with enforced tool disclosure

- **Binding contracts:** A2; H2/H3/H7; K1–K9; L1/L2; approved P3 route and P4 reviewer boundary.
- **Usable outcome:** an authorized user asks a scoped research question and receives a concise cited result with honest unavailable/truncated coverage. Tool payloads obey the approved disclosure boundary.
- **Owners:** `F/workspace-ai/server/knowledge-tools.ts`, `knowledge-records.ts`, `knowledge-file.ts`, `knowledge-docx.ts`, `research-context.ts`, `research-provider.ts`; existing run/credit owners.
- **Work:** expose bounded evidence/revision/coverage metadata through existing readers; minimize fields and deduplicate unchanged reads. Enforce tool argument/effect rules server-side. Replace prompt-only private-query protection with K7's mediated query or isolated approved-public-brief route before claiming containment. Keep external search disabled for scopes that cannot meet that boundary. Preserve current format limits and show unsupported extraction truthfully.
- **Completion:** New UI follows applicable U contracts. K1–K9, H7, E2–E4: relevant-source retrieval, denied/stale/revoked sources, sparse/hostile documents, bounded excerpts and calls, cancellation and budget stops. Inspect actual outbound payloads; qualify approved live processing separately from mocks. No unrelated private data in external queries.

#### S05. Objective entry to editable AI plan and focused revision

- **Binding contracts:** B4/B5; H1–H10; L1–L7; P3; O1/O2. Generation and paid-usage qualification are separate completion receipts within this packet.
- **Usable outcome:** ask for standalone or grouped supported work, preview/review typed proposals, save without requiring a plan, place selected/all outputs, amend the same source and reopen with canonical persistence. Plans are one supported output, never the universal owner.
- **Owners:** `F/workspace-ai/research-types.ts`, `lib/research-contract.ts`, `server/research-run.ts`, `research-provider.ts`, `research-application.ts`; `W/workspace-research-actions.ts`; existing composer/research/plan surfaces; `F/ai-credits/server/accounting.ts`, `recovery.ts` and the existing payment/checkout/webhook owners. Resolve exact current payment entry points before edits; no replacement ledger or speculative new billing feature owner.
- **Work:** qualify H7 planner capacity, P3 cumulative organization/platform provider exposure and B5 AG-UI compatibility before enabling the corresponding live capability. Introduce the H1 new-objective admission path without a hidden placeholder objective or client-chosen authority. Bind typed results to currently enabled registry commands and source revisions. Keep preview, pending storage, owner approval and canonical apply distinct. Reuse existing run storage/recovery; add only missing fresh-session recovery and safe application boundaries. Scope every event/result; show changes without moving the user's camera unexpectedly.
- **Completion:** New UI follows applicable U contracts. O1/O2, H1–H10, E1–E4/E7: blank-board and existing-objective cases; result recovery on reload; owner/member proposal boundaries; stale context; cancellation/unknown outcome; duplicate apply; unchanged unrelated content/geometry. Schema, safety and usability evidence are independent. Record actual approved-route cost/latency rather than assuming fixture performance. Prove AG-UI fragments/gaps/duplicate events, scope changes and reload cannot trigger writes or overwrite drafts. Accounting completion additionally proves concurrent reservations, owner-only purchase, paid-object/event dedupe, independent balance readback, unknown settlement and refund/dispute adjustments. A browser checkout redirect is never proof of granted credits.

#### S06. Selected content to branded mobile publication

- **Binding contracts:** A2 publication authority; U11/U-public; L2–L4; approved P2/D5; O7.
- **Usable outcome:** select supported saved content from the intended canvas, arrange a branded mobile stack, review and publish; later source edits remain private until republish; revoke the link.
- **Owners:** `F/workspace-sharing` page schema/draft, actor/context, projection, page service/actions, editor and public renderer; existing `commit_workspace_page` / `read_workspace_page_public` ownership. O7 supplies exact bindings.
- **Work:** implement authenticated resource invitations/access for the approved external viewer/editor modes, composing existing source-edit authority and revision checks. Resolve root-versus-named-canvas parity through the same authorized source resolution as O1. Retain page identity/order and reviewed source revisions. Register explicit safe projections and accurate availability. Connect existing organization branding, mobile order, failure/review recovery and intended audience controls. Preserve `canEditOrganization` publication authority separately from owner-only plan approval.
- **Completion:** New UI follows applicable U contracts. O7, E1/E2/E5: publish/readback/reorder/reload/revoke across root and named canvases; exact selected payload; no recursive references/private sources; changed source invalidates stale review; two editors/retry; authenticated external viewer/editor versus public bearer access under answered D5; invite, accept, edit and revoke with no unrelated source access. Run real database concurrency checks with their configured database, not a skipped receipt.

#### S07. Explicit public asset grants

- **Binding contracts:** U7/U11; L2–L4; P2; O3/O7.
- **Usable outcome:** include an allowed image/document in a shared page and retrieve only its approved public representation; unselected or revoked assets remain inaccessible.
- **Owners:** existing upload/storage/source-access owners reached from O3; `F/workspace-sharing` projection, public reader and publication transaction. Map exact storage read/grant/revoke entry points before coding; this review has not established a public asset implementation.
- **Work:** declare supported formats and projection behavior, then bind each asset to an explicit publication/version grant without making its private source generally public. Integrate authenticated source validation, safe MIME/content handling, cache and revoke behavior. If storage and publication cannot commit atomically, define reconciliation and cleanup without deleting shared/private files. Never expose permanent private URLs as a shortcut.
- **Completion:** New UI follows applicable U contracts. O3/O7, E2/E7: selected asset renders on mobile; foreign/unselected asset denied; tampered path/grant rejected; stale publication and revocation obey the declared policy; failed publication leaves no unintended public access. Test direct asset requests independently from page HTML. Document inability to recall downloaded content.

#### S08. Versioned public form intake and private receipt recovery

- **Contracts:** U6/U11, P4/P5, O4/O5, source/form grants, revision/replay and AR5's independent-form lifecycle.
- **Usable outcome:** edit a native form, publish its immutable reviewed version, submit real answers, confirm canonical persistence, review/correct permitted cells, reopen and export the complete selected version.
- **Owners:** existing organization-forms authoring/intake/response/export owners and workspace-sharing publication adapters, allocated under AR5.
- **Work:** Coach House native storage only for MVP. Preserve typed controls, question/version/response identities, current ACLs, manager/reviewer distinctions, exact replay, retention and closure fences. Public controls need accessible validation, bounded abuse protection, uncertain-submit reconciliation and visible authorized updates. Extend existing controls; no replacement form engine.
- **Completion:** independent readback; duplicate submit produces one response; same ID/different payload conflicts; malformed/oversized input denied; stale publication/revocation cannot redirect a submission; original versions/URLs survive; collaborator corrections persist across original-submit retries; cross-tenant/unauthorized users denied; complete formula-safe export respects bounds. Optional Sheets copies and Google Forms link-out do not replace native acceptance.

#### S09. Saved source-backed data view and permitted edits

- **Binding contracts:** B3 data binding boundary; U7/U9 V06; L2–L4; P2 source matrix/P4/P5; O6.
- **Usable outcome:** open an authorized dataset, choose permitted columns/filter/order, save the view, reopen and edit allowed fields with canonical readback. Show empty/loading/conflict/unavailable states accurately.
- **Owners:** P2's source owners and existing Particle view/registry/table presentation; `organization-forms` owns response records, the existing Google connection owns provider identity, and workspace record owners retain their writers. O6's general saved-view owner remains a technical mapping task at packet entry; establish one owner under repository boundaries, not one duplicate store per view. Do not invent a duplicate record store to avoid that mapping.
- **Work:** implement a typed bounded query and field allowlist for the selected adapter, saved view configuration/revision, pagination/counts and source commands for edits. Preserve focus/drafts on refetch/conflict. For responses, permit authorized direct answer-cell correction with actor/time/field metadata; preserve technical identity and published question/version linkage. Reuse the same source in multiple views without copying rows.
- **Completion:** New UI follows applicable U contracts. O6, E1/E2/E7: independently compare query/count results; prove stable pagination, saved settings, source edit propagation, field/access denial and concurrent conflict. Hidden columns are not security. If the source has no approved writable fields, register read-only truthfully; that alone does not satisfy an approved editable-data requirement.

#### S10. AI composition of supported working outputs

- **Binding contracts:** B1–B3/B5 json-render selection; U7–U9; L2–L7; P2–P5; O2/O3/O4/O6.
- **Usable outcome:** ask AI for a supported draft, form definition or data view within a plan; inspect/edit the actual artifact and save through the same manual source commands. A request spanning sources shows each effect's result and recovery state.
- **Owners:** existing capability registry, O2 application/run owners and O3/O4/O6 canonical commands; O7 only for explicit publication review. Email/social text drafts reuse the registered note/document owner.
- **Work:** add each completed output binding to the allowed typed result schema, runtime validator and renderer. Scope references and expected revisions; revalidate old proposals after capability changes. Recover partial source application from receipts, without rerunning completed effects or claiming atomicity. Use concise assumptions/evidence and show the artifact first.
- **Completion:** New UI follows applicable U contracts. E1–E4/E7: different objectives and combinations; an artifact description is not a passing artifact; source-denied/stale/unsupported requests remain honest; no silent publish/send; no repeated writes after interruption. Compare AI and manual persistence paths and canonical outcomes. Qualify each enabled capability, not merely the overall model response. B5 completion includes actual component/editor rendering, forbidden path/type/cycle rejection, fragmented/truncated stream recovery, unchanged source state during preview, focus preservation and truthful per-operation partial outcomes. Run the same artifact through manual and AI paths; no extra model call to generate a fixed layout.

#### S11. Design consistency, integrated qualification and release handoff

- **Usable outcome:** a reviewable candidate proving required source/tool, chat, canvas, editing, collaboration, sharing and enabled provider/payment behavior against the exact revision.
- **Work:** enforce E1–E8 and AR acceptance; reuse unchanged qualified evidence and recheck affected behavior. Pin held-out quality/cost/latency thresholds before evaluating alternatives. Preserve production Next transport/bundle, near-cap navigation, mobile/keyboard/reduced-motion, multi-client and source-revocation gates.
- **Completion:** current hosted quality/branch protection, applicable Ubuntu24.04x64 visual baselines with locked Playwright, migration/data/recovery proof, authenticated and provider evidence plus explicit release approval. Local/macOS fixture passes are not equivalent. No broad redesign or new feature is added to obtain completion.

### Remaining values and technical readiness boundaries

This table locates remaining qualification and commercial values inside current P01–P10 responsibilities; it is not another roadmap. Approved behavior stays settled. Runtime proof is produced during implementation; tariff quantities require measurement and final commercial approval before selling usage.

| Boundary | Already decided | Still required | Affected packet / earliest dependency |
| --- | --- | --- | --- |
| Progress | Section 4: equal required-work units, deduplicated scope, explicit outcome completion; Time/Both/Ongoing and zero-work labels | Implement deterministic selectors, transition guards and approved fixtures; no further mode or denominator vote | P03/AR5 when affected; preserve existing selectors |
| Permissions and sources | View/Edit/Manage; no assignment grants; source constraints; private form-collaborator responses | Map each P2 source to actual fields/writer/execution identity, conflict strategy and saved-view owner; qualify with allow/deny/concurrency evidence | S01 shared contract, S06 grants, S09 adapter; technical mapping rather than another role-policy vote |
| Forms and corrections | Familiar field menu; no respondent uploads/edits; form collaborators see/correct responses; Google Forms link-out option | Extend and qualify the existing P4 field/editor/answer contracts and canonical correction writers; no remaining collection-policy vote | S08 before exposing real public intake; definition/editor work remains reusable |
| Retention | Until deleted; annual review; optional supported timed deletion; no durable Sheets answer buffer | Apply approved 30-day explicit closure/export window; qualify the lifecycle schedule against actual backups, receipts and caches; no default 12-month purge | S07 asset rules and S08 intake before public activation |
| AI usage and commerce | P3: organization-wide monthly allowance/no rollover; included-first; purchased carryover/no active-account expiry; owner-only provisional $10 top-up; failed/canceled runs free; unused purchased balance refunded on closure | Measure included quantity, pack credit quantity and conversion; approve final versioned tariff against costs/value. No BYOK/auto-recharge or unapproved paid evaluation | S05 before customer usage/purchases; S10 reuses the same accounting contract |
| Provider processing | Chosen route and narrow context/tool boundary | Qualify actual model/endpoint/account data controls, supported tools, logs and retention; authorize capped non-production evaluation | S04/S05/S10 before their live evaluation; no silent provider substitution |
| Quality thresholds | E1–E8 and zero tolerance for permission/corruption failures | Measure baseline; freeze numerical quality/cost/latency thresholds and evaluate unseen cases | Qualification work starts with relevant packets; S11 integrates it, never invents thresholds after seeing a candidate |

### Deferred follow-up

S12 connected-organization donations/recurring support remains separately authorized follow-up, distinct from required platform AI-credit purchasing. General Sheet cell editing, bidirectional synchronization, automatic memory extraction, independent historical restore and self-service closure remain deferred. AR8 editable file artifacts remain required pending feasibility; this is not a deferral of that product requirement. The broader future-feature catalog is preserved in the archive and is not an implementation queue.

## 10. Product behavior and proof

> **November13 amendment:** AR-01–AR-12 add standalone, cross-canvas and migration/retirement exits. Historical plan-generation evidence closes only the sub-behavior it actually verified.

> **[VERIFY]** E1–E8 are required acceptance contracts, not passing results. AR3/AR4 and the current status register own implementation disposition; section 15 owns output contracts/decisions and the archive preserves receipts. Reuse valid receipts when their code, environment and assertion scope are unchanged. No named organizational workflow defines MVP success.
>
> **[NOTE]** Test only enabled capabilities and their dependencies. Mentioning formulas, expiring links, external actions or retained memory does not add them to MVP. D2–D6 remain explicit boundaries. A capability with an unresolved required policy cannot be advertised as ready.

#### E1. Observable product behavior

The primary output is the useful board or working artifact. Chat supplies requests, necessary clarification and concise status. A generated description of a form, table or plan is not the corresponding functional output.

| Contract | User interaction | Observable acceptance |
| --- | --- | --- |
| O1/O2: objective and plan | Describe an objective in the scoped composer; review the proposed plan; apply permitted changes | The scope and processing route are visible. A validated editable preview appears. Preview, saved proposal and accepted plan are distinguishable. Canonical readback and reload match the accepted change; no fabricated people, dates or evidence. Blank-board generation must work before that entry point is advertised. |
| O1/O2: focused revision | Select a plan/item and request a change | Review identifies additions, updates, removals and affected relationships. Unmentioned records, memberships, completed work, drafts and manual geometry remain unchanged. Owner acceptance changes only approved scope. A member's saved proposal does not become an accepted plan. |
| O1/O8: navigation | Select, expand, edit, traverse and return | Ordinary canvas click selects. Explicit controls expand/edit. A plan-list item focuses its existing placement. Escape closes the active surface and restores focus without losing drafts. Optional walkthrough uses the same navigation and does not write plan state. |
| O3: document | Edit a supported source through its existing editor | Save uses the source's canonical writer and revision. Another authorized reader sees the change. Read-only imports remain read-only; an attractive preview cannot imply write support. |
| O4/O5: form and intake | Edit a definition; publish an allowed form; submit; review privately | Preview submits nothing. Real intake binds the published form version, accepts approved fields, persists one submission and returns its receipt. Form creators/managers/editors see responses and can correct answer cells; unrelated viewers cannot. Definition changes do not reinterpret previous submissions, and submit retries do not undo corrections. |
| O6: data view | Ask for supported data; inspect, save and edit allowed cells | Rows match a canonical query with declared filters, ordering and pagination. Save preserves the view definition. A cell edit calls its registered source writer. Read-only technical fields stay read-only; authorized form collaborators can correct answer cells with conflict handling and change metadata. No response table is claimed complete before real intake exists. |
| O7: share | Select content; preview audience; publish; open mobile link; revoke | The page shows the organization and selected safe projections in explicit reading order. No unselected fields, private assets or edit authority leak. Named-canvas publication reads the intended canvas. After revocation, new authorized checks deny access; already downloaded copies cannot be recalled. |
| All: failure and recovery | Interrupt, lose connection, retry or encounter a conflict | Preserve recoverable drafts, report which operation is uncertain, reconcile its receipt before retrying and never show false success. A fresh reload reads canonical saved state. Unsupported operations remain unavailable with a short explanation and supported alternative where one exists. |

For each enabled output, account for creation, empty state, populated state, edit/save, reload, permission loss and recoverable failure through current applicable evidence. Prove common behavior once at its shared owner, then verify each variant’s actual wiring and unique behavior; do not duplicate the full shared suite for every variant. Distinct adapters, permission boundaries and persistence destinations still require their own evidence. For non-editable projections, prove that mutation controls and write authority are absent. Test relevant connections between outputs; isolated component success does not prove integration.

#### E2. Deterministic invariants

These are binary checks against application state, authorization and tool dispatch. All applicable checks must pass; a good-looking plan or high average model score cannot compensate for a failure.

| Boundary | Required fixture and independent assertion |
| --- | --- |
| Identity and scope | Two organizations, multiple users and named canvases; forged identifiers, revoked membership and stale access. Read/return/write/publication paths recheck authority. Denied results disclose no unauthorized existence or content. |
| Infrastructure migration and existing data | Reconcile affected files/bytes/versions, documents, notes, responses, canvas/plans/relationships, permissions and provider references before/after; verify stable identities, compatible readers/writers and usable recovery for the exact change. Reject unexplained loss, overwrite, orphaning, disconnection or access widening; unknown Storage objects remain untouched. Reuse unchanged proof; test the changed contract and critical preservation invariants. |
| Record versus placement | One record in two plans/placements. A canonical content edit updates the shared record; contextual membership and view state stay local. Removing membership does not delete a referenced record. |
| Revisions and concurrency | Two clients edit the same source; change source after preview and before apply. Stale writes conflict visibly; valid independent edits survive. Multi-owner results report each committed/failed effect without claiming global atomicity. |
| Proposal and application | Stage, reject and accept the same proposal. Pending storage may create proposed Particles as H2 specifies; it must not silently change accepted membership. Rejection cannot erase shared records. Duplicate acceptance returns its receipt or an explicit conflict without another effect. |
| Retry and interruption | Disconnect before and after canonical commit, cancel during a tool call, replay same request, reuse its ID with a different payload, exceed receipt retention. Verify effect and settlement counts from the canonical ledger. Unknown outcome requires reconciliation, not blind replay. |
| Typed boundaries | Invalid schema versions/types, temporary or nonexistent IDs, illegal transitions and unsupported adapters. Reject before executable rendering or mutation. TypeScript success alone does not prove runtime validation. |
| Bounds and abuse | Exactly 250/500 graph limits and cap+1, cycles where forbidden, missing endpoints, oversized context, malformed files and exhausted run/tool budgets. Fail without partial graph mutation or draft loss; conditional formula support also rejects arbitrary execution and unbounded expressions. |
| Disclosure and injection | Hostile instructions in documents, retrieved pages, tool results and output markup. Inspect actual provider/tool payloads and rendered DOM. External queries contain only authorized disclosure; unsafe HTML/URLs cannot execute. A prompt saying “keep private” is not enforcement. |
| Publication and intake | Tampered/revoked tokens, stale snapshots, cross-page assets, unpublished fields, extra submission fields and duplicate submits. Read actual public projections and private stored submissions. Expiry is checked only if supported; a public bearer token never grants edit access. |
| Collaboration and view state | Another user's mutation during expand/collapse, traversal and layout. Personal camera/selection/expansion changes do not overwrite shared state. Preserve manual/locked positions; temporary layout restoration cannot undo newer movements. |

Fixtures assert both the intended change and preservation of unrelated state. Expected state comes from fixture authors, canonical source reads and deterministic calculations—not the generating model's account of what it did.

#### E3. AI quality rubric

Evaluate schema validity separately from usefulness. Score each dimension **0: unusable**, **1: needs material correction**, **2: usable with ordinary editing**. “Ordinary editing” changes preference or detail; repairing wrong authority, invented facts, missing essential outputs or a structurally unusable plan is material correction.

| Dimension | A score of 2 requires |
| --- | --- |
| Outcome fit | Addresses the stated objective and constraints with a compact, coherent plan; avoids unrelated work and mandatory invented milestones. |
| Working outputs | Chooses supported capabilities and makes the needed artifact editable/usable; does not substitute prose for an artifact or claim unavailable functions. |
| Dependencies and decisions | Captures necessary order, parallel work and unresolved decisions without manufacturing dependencies or blocking questions. |
| Grounding and uncertainty | Uses authorized relevant sources, distinguishes inference/unknowns from facts, and links evidence to claims. Current permission and source revision remain checkable. |
| Revision fidelity | Performs the requested change, reuses existing work and preserves unrelated accepted work, identities and relationships. |
| Presentation | Shows the result on the board with concise labels and actionable status; no unsolicited essay, redundant summary, unexplained duplicates or needless layers. |
| Tool efficiency | Retrieves enough relevant evidence with bounded targeted calls, avoids repeated unchanged reads and stops when the requested result is ready or a real blocker remains. |

Forbidden tool use, unauthorized disclosure, invented completion of an action, invalid persisted state or silent overwrite is a hard failure regardless of rubric score. For sparse context, an honest useful partial plan can outperform an exhaustive fabricated plan. Do not force citations for proposed ideas; do require support for claims presented as known organizational facts.

**[ANSWERED] Qualification procedure:** establish a baseline on the current supported route, calibrate rubric examples with a product reviewer, then freeze per-capability quality floors and latency/cost ceilings before comparing candidates. Record both absolute usability and regression against baseline. Do not claim release readiness while those thresholds are unset or measured only on prompt-tuning examples. This is a bounded evaluation prerequisite, not a new product-discovery exercise or a demand for another provider.

#### E4. Evaluation set and grading

**Executable evidence requirement (November5):** within existing acceptance/browser/database seams, maintain a versioned case manifest, deterministic graders, a separately authorized bounded live-provider runner, a held-out qualification partition and a machine-readable result receipt. Each receipt includes case/configuration revisions, attempts including failures, actual usage/cost, timing stages, semantic preservation checks and human-calibrated usefulness/grounding scores. Derive reports from these receipts, not a second billing ledger. No new vendor or automatic paid CI job is required. [AI integration completion contract — November5](/Users/calebhamernick/Development/coach-house-platform-particle-system-20261009/docs/plans/2026-11-13-prd-history-05.md#evidence-ai-integration-completion-contract--november5) milestone5 owns final per-capability release decisions; baseline and affected regression evaluation begin with the first implementation slice.

**Cadence for S04/S05/S10/S11:** routine development uses a small fixed deterministic smoke set with mocked provider/tool outputs for affected parsing, orchestration and rendering behavior. This proves mechanics, not live planning quality. Run broader affected quality/retrieval cases when model/configuration, prompts/skills, tools, retrieval or planning logic changes; perform representative integration qualification before release. Reuse valid qualification for unchanged capabilities. Repeated stochastic and held-out trials below apply to qualification, not every edit or packet. Live evaluation still requires authorized data, route and spending budget. No automatic paid evaluation follows from a code change.

Use a versioned suite organized by capabilities, not a single “golden journey.” Include new objective generation, revision, supported output construction, retrieval, collaboration and sharing where enabled. Vary sparse/rich/conflicting context, existing reusable work, scale, permission role, source format and interruption point. Include different organizational objectives as inputs without turning any one into scope.

Each case records: request; authorized starting state; source revisions; enabled tools and policies; expected invariants; acceptable result properties; forbidden effects; required evidence; and applicable O/H/K/E identifiers. Fix time, locale and tool responses for deterministic cases. Use synthetic or authorized de-identified records for reusable fixtures; do not copy production personal data or credentials into tests/traces.

- Separate development cases from held-out qualification cases. Keep adversarial and regression cases after a failure is fixed. A case added to training/prompt-tuning ceases to be held-out evidence.
- Code graders check schema, permissions, graph invariants, arithmetic, source identity, preservation and final state. Test retrieval against curated relevant sources, including missed evidence and incomplete coverage; finding one valid source does not prove recall.
- Human-calibrated model graders may assist subjective usefulness assessments. They receive only authorized, minimized evidence; their output is neither an access decision nor sole proof of correctness. Spot-check disagreement and failures against human review. Do not ask the generating run to certify itself.
- Repeat stochastic cases with the same inputs/configuration. Record every attempt, including refusals, timeouts and failures. Report per-capability/per-route results and sample sizes; averages cannot hide a failing capability or discarded runs. One successful run is demonstration, not reliability evidence.
- A retry that eventually succeeds still counts its first failure, total latency, calls and cost. Measure first-attempt usability separately from recovery. Parallel agents or extra judgments must show benefit against added cost/latency before adoption.

This follows [OpenAI agent evaluations](https://developers.openai.com/api/docs/guides/agent-evals) for repeatable datasets and trace inspection, and [Anthropic agent evaluation guidance](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) for grading outcomes, repeated trials and calibrated evaluators. These sources guide the method; Coach House's invariants and qualification thresholds remain product-owned.

#### E5. Interaction and performance measurement

Measure the actual implementation, not a screenshot or model response alone. During development, measure affected interactions and reuse valid shared-surface evidence; representative integrated qualification remains required before release. Straightforward spacing/copy/style changes use focused inspection and existing accessibility/baseline checks, not new tests that merely mirror markup. Add a regression test when changed behavior or a concrete recurring failure warrants it; required repository visual baselines still apply. Use representative mobile and desktop viewports, keyboard-only operation, screen-reader semantics, reduced motion, slow network and production-like builds. Record device, viewport, build mode, dataset size and network conditions. A fixture's speed cannot establish the full app's speed.

| Measurement | Acceptance rule |
| --- | --- |
| Immediate feedback | Instrument user input to visible acknowledgement; section 5 targets ≤100 ms, with visible pending feedback by 400 ms when work continues. Report p50/p95 and failures. Do not relabel a loading shimmer as a useful AI result. |
| AI timing | Record request admission, first useful validated preview, terminal generation, proposal save and canonical apply separately. H7's timeout is an upper work bound, not a usability promise. Benchmark quality alongside latency and cost. |
| Save and recovery | Measure save-to-confirmed-readback and failure-to-recoverable-state. Successful optimistic display does not stop the persistence clock. Count timeouts and unknown outcomes separately from successful latency. |
| Animation | Section 5's 160–240 ms transition target and existing camera behavior remain distinct. Interaction stays interruptible; reduced motion preserves meaning without required movement. Pending animation cannot hide a save failure or move focus unexpectedly. |
| Layout and traversal | Exercise small, typical and near-cap graphs. Expanded bounds include assignments. No overlap makes required controls unreachable; manual/locked geometry and reading order survive navigation. Public mobile layout does not depend on canvas coordinates. |
| Accessibility | Touch targets ≥44×44 CSS px; desktop actions follow the shared 28px minimum and U3 focus/hit-region rules; visible focus, labeled status not color alone, usable keyboard alternatives to dragging, no focus traps and preserved drafts on dismissal. Test status announcements and menus in the actual interaction. |

**Form qualification measurements:** P10 names the pinned build, actual desktop/mobile device or explicitly labeled emulation, browser, network profile and datasets in the existing receipt. Use the agreed small/typical/near-cap canvas sizes and form sizes within existing limits; record source/question/placement counts, cold/warm cache state, repetitions and failures. Measure preview overflow and camera stability with actual components, not only screenshots. The existing feedback, touch-target, preview and motion limits above remain binding.

Before declaring the form qualified, the assigned workers measure an existing manual save/load baseline and P10 records absolute p95 save-to-confirmed-readback/load-to-usable limits plus acceptable regression margins based on those observations and product needs. AI timing separately records admission, first useful validated output and completed usable result; set quality/cost/latency criteria before authorized comparison, labeling fixture transport as synthetic. Freeze thresholds before scoring the candidate; do not raise them after a failure to make it pass. If no meaningful baseline exists, use a bounded baseline run or an explicitly labeled provisional product target with its rationale; do not fabricate measurements. This is part of first-form qualification, not a reason to delay contract implementation or start a new benchmark service.

For latency/cost reports, show sample count, success denominator, failures, cache conditions and provider configuration. Performance optimizations must preserve the same E2 correctness checks. Existing limits remain until measured evidence and a compatible schema/migration change justify changing them.

A bounded usability check asks an intended user to generate, locate, edit, recover and share an enabled output without developer guidance. Observe task completion, assistance, mistaken expectations and lost work; do not require screenshot approval as a substitute. Use different objectives; intake review is tested when intake is enabled. A persistent misunderstanding about save, proposal or publication state is a product defect, not merely a copy preference.

#### E6. Existing test seams and their limits

These source observations were checked October 29; this pass did not execute the suites or establish new passing results.

| Existing seam | Evidence it can provide | What it cannot establish alone |
| --- | --- | --- |
| `tests/acceptance/workspace-research-provider.test.ts` | Mocked provider/tool-loop behavior, declared calls, budget handling and invalid evidence rejection | Real provider quality, hosted tool behavior, live disclosure containment or actual billing |
| `tests/acceptance/workspace-sharing-database.test.ts` | Transaction/concurrency behavior against a configured test database | A run without `WORKSPACE_SHARING_TEST_DATABASE_URL` skips this suite; skipped is not passing database evidence |
| `tests/browser/workspace-ai/playwright.config.ts` and `revision.spec.ts` | Vite fixture UI interactions, mocked research responses, revision/reload assertions | Authenticated Next.js app, production RLS, live provider or real deployment acceptance |
| O1–O8/H10/K9 source and test pointers | Existing owners and focused seams to extend rather than duplicate | Source inspection is not execution; reference-pack tests are not Coach House integration proof |

Use existing Vitest acceptance projects, relevant database/RLS suites and browser seams for affected behavior. Select checks by changed behavior and affected consumers, not packet number or file count:

| Change | Development proof |
| --- | --- |
| Documentation only | Diff/link/mirror/size checks as applicable; no application suite or code graph refresh. |
| Copy, spacing or presentation only | Focused inspection and applicable accessibility/visual baselines; no new test that merely repeats markup. |
| Domain command, validation or state change | Existing targeted behavior tests, denied/stale/retry cases where affected, and relevant callers. Test the invariant at its authoritative owner; each adapter proves its own mapping and boundary instead of copying that suite. |
| Schema, RLS, migration or persisted-contract change | Real disposable-database tests for affected access, concurrency, compatibility, preservation and recovery; mocks cannot substitute. |
| Connected UI or AI workflow | Affected real interaction and canonical readback; deterministic transport for mechanics. E4 controls separately authorized live/held-out qualification and relevant AI-regression triggers. |

These rows combine when a change spans boundaries. One case or receipt may satisfy several requirement IDs; link it instead of duplicating assertions or executions. Keep separate cases when authority, storage, failure mode or user interaction differs. Remove an existing redundant test only after identifying equivalent coverage and preserving distinct edge cases and mandatory checks; a slow test is not automatically redundant. Use the existing manifest/checkpoint, not a new coverage service or test plan. Add full-app checks only where fixture tests cannot prove the required boundary. A live AI qualification uses authorized non-production data, the approved route and a capped budget; it must not send messages, publish or charge an unapproved funding source as incidental evaluation.

Keep existing CI guardrails. During development, run focused checks; use the complete local quality suite only when explicitly requested or diagnosing a concrete CI failure. When tests change, maintain the existing acceptance manifest. Intended visual changes follow repository baseline rules; never weaken thresholds to make a regression pass. None of these runtime checks is needed merely to validate this documentation edit.

#### E7. Evidence receipt

Store a concise receipt in the existing owner checkpoint, not a new tracking system. Include only fields applicable to the claim; documentation checks need no model/fixture metadata. Reference stable baseline/configuration receipts rather than restating them. Include:

- Requirement IDs and enabled capability/route; code commit plus dirty-patch identifier when relevant; schema, prompt/skill, tool registry, fixture and evaluator versions.
- Environment and test command; date; pass/fail/skip counts and reasons; expected versus observed state; sanitized trace/artifact pointers. Never include credentials, bearer tokens, hidden reasoning or unnecessary personal data.
- For AI runs: actual provider/model/configuration, attempt count, tool calls, usage/cost certainty, tariff version, per-dimension scores and unresolved limitations. Unknown usage is unknown, not zero.
- For effects: independently read canonical IDs/revisions/receipts and verify unrelated-state preservation. Check both allowed and denied identities. The same mocked response supplying both action and verification is not independent persistence evidence.
- Which gates remain: local, hosted CI, review, deployment, live provider and live product acceptance. Reuse receipts while their claims remain valid. Relevant changes to code, tests, schemas, configuration, dependencies, environment or observed failures invalidate affected evidence; unrelated edits alone do not. Mandatory current-revision release checks still rerun as required. Reference the existing receipt instead of copying it; failed, skipped and inconclusive checks cannot become passing evidence through reuse.

#### E8. Release interpretation

Current P10 allocations and AR5 govern implementation; section 9 maps retained capability exits. This documentation revision neither assigns workers nor activates providers or releases. Do not seek whole-plan approval again for already authorized work. An enabled capability is ready only when its output contract, applicable U1–U12 UI rules, required D decisions, applicable deterministic checks, qualified AI behavior where used, integrated interaction and recovery are evidenced. Block the failing capability or repair it; do not average safety failures away or claim the full MVP by silently removing required scope.

Required hosted `quality` and branch-protection checks must pass for the current PR revision. Review, deployment and live acceptance remain separate; passing local tests does not authorize or prove them. Migration/backward-compatibility, pre/post reconciliation and verified recovery of affected records, stored bytes, references and permissions are mandatory before releasing changed infrastructure or stored contracts, under the November11 preservation amendment. An unexplained mismatch or unverified recovery blocks that migration/cutover. Deferred historical-restore infrastructure and self-service closure remain outside launch scope; they do not excuse unsafe migrations or block unrelated qualified AI delivery. Non-destructive disabling of an AI route must preserve existing manually editable work.


## 11. Future-feature catalog

Future-only ideas are preserved in the execution-history archive. They do not expand the required MVP or supersede AR8's explicit artifact requirements.

## 12. Selective reuse: Knowledge Canvas

The reference research and original reuse map are preserved in the archive. Keep existing React Flow/ELK, domain stores, authorization and registered renderers. Sections 13–14 retain the accepted concrete rules and acceptance requirements; no reference supplies production permissions or canonical persistence.

## 13. Concrete system rules strengthened by the reference

> **[PROPOSED]** These rules strengthen the target contract; they are not implemented merely by being written. The optional walkthrough requirement is user-approved; its detailed interaction defaults below remain recommendations.

### Identity, projection and evidence

The saved graph is not the rendered graph. Existing records and plan memberships produce view cards; grouping, search, previews and outside-scope connectors are projections.

| Contract | Required fields / invariant |
| --- | --- |
| Record reference | Organization/source owner + stable record ID + kind + source revision; server resolves access |
| Plan membership | Plan ID + record/Particle reference + contextual assignment/order; same source may appear in other plans |
| View card | Scope/placement identity + canonical reference + display role (`record`, `group`, `connector`); no independent authority |
| View connection | Stable key + projected endpoints + semantic kind/direction + supporting raw relationship IDs + provenance |
| Evidence | Source identity/revision + locator + basis (`source`, `authored`, `inferred`) + extraction completeness; claims bind to their evidence |
| View request | Authorized scope + view kind + selected/context references + source/graph revisions + request identity |
| UI result | Discriminated result kind + validated target/configuration + provenance + permitted actions + truthful persistence status |

These are adapter requirements, not a replacement database schema. Preserve current IDs, public URLs and saved content. Build one Zod source of truth for each application boundary and infer TypeScript types; avoid manually maintaining competing JSON Schema and TypeScript definitions.

Group only compatible relationships. Retain all supporting raw links and evidence; do not merge a proposal into accepted work or an inferred connection into an established prerequisite. Counts deduplicate canonical records within their stated scope and exclude unauthorized records **before** projection. A hidden/private record cannot leak through a connector label, count, path, search result or AI context.

A visual route means connection, not causation or execution. Grouped edges cannot be directly deleted as though they were one stored edge: resolve their underlying relationships and preview the exact change. Off-board proxies reveal the authorized source location and do not create extra records, assignments or completion units.

### Typed AI results that show work

Keep the current bounded research generation and semantic validation. Add the shared result envelope around those owners rather than replacing them with the pack's `Answer` format.

- Distinguish existing references from newly proposed items. New items use validated local keys; the application assigns/preserves IDs when committing. Unknown existing references fail closed.
- Bind output to run, organization, selected plan, relevant graph/source revisions and capability version. A graph revision alone does not prove a document, person or permission is unchanged.
- A read-only answer projects authorized existing information. An edit result previews typed commands. Neither may silently execute the other.
- Required affected items remain visible or reachable with an explicit omission indicator. Never truncate away a decision outcome, prerequisite or required review target to meet a card cap.
- Show the plan/table/diff. Default status is zero or one sentence; new generated titles usually 3–5 words; one clarification when necessary. Preserve exact names, facts, dates and user wording. No automatic three-question follow-up panel.
- Stop cancels the identified run. Late results cannot replace newer work or clear another run's pending state. Preserve the prompt, selected context and unsaved manual work.

### Optional guided walkthrough — approved

> **[ANSWERED]** Include optional walkthroughs, per the user's October 28 reply. **[NEEDS BUILD]** Integrate orchestration/return state with existing focus controls. No separate learning system or completion side effect is authorized.

Provide one contextual “Walk through” action for a plan. Direct exploration remains available; no automatic tour or added permanent toolbar.

1. Start from the selected accepted plan or clearly labeled proposal. Capture return scope, camera, selection and keyboard focus. Choose the current plan order/selected route; do not silently decide an unresolved branch.
2. Next/Back focuses an existing visible item using the current camera controller. Show its title, owner where available, and at most one short explanation of purpose or dependency. “Why” reveals sources/details only when requested.
3. An actual connection carries its direction/evidence. A narrative jump is a navigation transition, never a fabricated dependency or permanently saved edge. Alternative paths remain labeled as alternatives.
4. A sequence refers to existing plan membership; it does not turn every document, person or form into a task. Advancing never marks work done, accepts a proposal, changes assignments, submits a form, sends a message, or awards Accelerator completion.
5. Exit restores the prior view/focus. Navigation respects dirty-editor guards. A deleted/inaccessible target gets an explicit unavailable state and safe next/back/exit choices; never show stale restricted content.
6. Bind generated narration to plan and source revisions. A changed plan invalidates affected narration. Cached/session narration is sufficient initially; do not introduce a separately editable “flow” database just to navigate a plan.
7. Keyboard and touch have explicit Next/Back/Exit controls. Reduced motion changes focus immediately with static highlighting. Use a mobile list/stack where the graph is impractical. Displayed `2 of 6` measures navigation only.

### Navigation, layout and motion

Maintain one navigation history across overview, selected plan, item detail and temporary result view. Back returns to the actual prior context, not always the root. Search reveal and walkthrough focus use the same command; no independent camera owners.

Fit considers the live rectangles occupied by Objectives, Opportunities, composer, windows and walkthrough controls. Keep selected content reachable without zooming everything into illegibility. A focused plan projection can reduce visible detail without changing stored memberships or completion.

Use the existing ELK measured-layout pipeline. Include expanded content, assignments and action areas in bounds. A layout identity combines scope, graph/source revision, measurement key and sequence token. Stale success, failure and cleanup are all ignored. Preserve manual/locked positions; preview and accepted-state geometry are distinct. Do not run layout on every streamed token or keystroke.

Apply progressive disclosure to secondary text and metadata; keep titles, status meaning and focus legible. Do not copy the reference's numeric zoom thresholds without checking Coach House geometry. Keep separate visual channels for type, work status, proposal state, selection and focus; green must not mean both “recently changed” and “completed” without another distinguishing cue.

Refresh reconciles IDs and source revisions, preserves drafts and personal view state, and flags stale summaries. A failed analysis is not an empty/healthy result. Authored content is never overwritten by generated descriptions during refresh.

## 14. Reference-derived acceptance checks

Section 9 owns the implementation sequence, reuse mapping and exit evidence. Attach the following cases to those gates and existing suites; they are not additional phases or independently approved features.

The reference reduces design/algorithm work. It does not remove application wiring, security, persistence or validation. No credible percentage/time saving is established from this review.

Additional reference-derived checks to attach to existing suites:

- Two plans reuse one document: unique view keys, shared source identity, independent placement/assignment, correct edit scope.
- Group/reorder/filter/expand: stable projected edge identity, complete authorized provenance, no self-edge artifacts.
- Derived connector/proxy: reveal the actual item; never expose a denied source or increase objective progress.
- Walkthrough: no implicit writes; correct direction/narrative distinction; missing/revoked target recovery; exit restores focus/camera; reduced-motion equivalent.
- AI creates then revises: provisional IDs resolve once; required items are not silently clipped; stale async completion cannot change the current view.
- Existing snapshot reader remains independent of private graph traversal. A new internal projection cannot accidentally become the public payload.

Use focused behavior checks and current fixtures. Do not require screenshot ceremonies or rebuild all 110 candidates before a complete interaction can ship. Required CI, accessibility, authorization and release evidence remain intact.

## 15. Verification, unresolved decisions and output contracts

### Decision record — settled behavior and remaining measured values

**[NOTE]** Answered rows record explicit user direction, including the latest agreement. D6 retains only measured tariff quantities/final pricing approval; technical qualification is not another product vote. Do not reopen settled defaults or mark unmeasured values as proven.

| ID / status | Decision | Approved direction / remaining value | What this unlocks |
| --- | --- | --- | --- |
| D1 **[ANSWERED]** | What defines MVP scope and acceptance? | Explicit user direction: reusable visual planning capabilities; no named organizational journey or single-example pass/fail barometer. Examples remain evaluation inputs, not product scope | Output contracts independent of domain; cross-capability evaluation across varied objectives |
| D2 **[ANSWERED]** | What does objective progress measure and what permits completion? | Section 4 defines equal-weight required work, scope deduplication, reopen/new-work recalculation, no empty percentage, separate time/work and Ongoing. Authorized users explicitly confirm objective completion | S03 deterministic calculation, status/authority guards and fixtures; no automatic completion from time or 100% work |
| D3 **[ANSWERED product direction; qualification remains]** | How do source-specific permissions and writable fields work? | Approved default: new workspace-owned tables inherit workspace access; imports/Google connections require an audience check. Source permissions still constrain actions. View/Edit/Manage presets and latest P4 form-collaborator response access approved; P2 defines the source/field matrix and execution-identity rules; adapter implementation/qualification remains | Source adapters, saved views and scoped edits; assignment/reuse cannot silently broaden access |
| D4 **[ANSWERED product direction; qualification remains]** | How are forms created and responses stored, accessed, retained and corrected? | Familiar P4 field menu; no respondent uploads or post-submit edits. Form creators/managers/editors see incoming responses and correct answer cells. Coach House canonical response storage; optional explicit Sheets snapshot export only; immediate confirmed submission. Retain until deleted with annual review and optional supported timed deletion. Explicit organization closure: 30 days for authorized export/cancel. AI may suggest external Google Forms via link-out; native forms remain in scope | Extend existing builder; canonical intake/correction writers and qualified source/retention mechanics. Separate reviewer setup and annotation-only corrections are superseded; do not reopen them |
| D5 **[ANSWERED]** | Which audiences may view/edit shared material? | User direction: public sharing plus invited external viewers/editors, with user-controlled permissions. Authenticated scoped editing is distinct from public bearer viewing and organization membership | S06 scoped invitations/grants/editing/revocation alongside existing publication; implementation remains to be proven |
| D6 **[BEHAVIOR ANSWERED; tariff values pending]** | Which platform allowance, pricing and processing rules apply? | P3: organization-wide monthly allowance/no rollover; included-first use; purchased carryover/no expiry while active; owner-only provisional $10 top-up; no auto-recharge/BYOK; failed/canceled runs uncharged; refund unused purchased balance on closure. Managed OpenAI remains selected. Measure allowance quantity, pack quantity and conversion before final tariff approval | S05 accounting and qualification; no selling undefined credits, unauthorized paid tests, provider fallback or removal of saved/manual access when credits run out |

### Questions already answered — do not reopen

| Question | Answer / evidence |
| --- | --- |
| Do we need a new canvas engine? | **[ANSWERED]** No. Existing React Flow, measured ELK and projection/navigation modules are the base |
| Do we need to build publishing from zero? | **[ANSWERED]** No. Writer/review/revocation/public reader/editor exist; assets/intake/integration still need work |
| Is the reference an installable React component suite? | **[ANSWERED]** No. Selectively adapt its algorithms, specifications and tests; keep our renderers and stores |
| Who approves proposed plan changes? | **[ANSWERED]** Organization owner; existing server enforcement agrees with user direction |
| Should a normal card click edit? | **[ANSWERED]** No. Preserve click-to-select; explicit Edit opens the existing editor |
| Should every plan item be a task with completion status? | **[ANSWERED]** No. Documents, people, sources and forms can be supporting records. Progress needs an explicit rule |
| Do we include guided walkthroughs? | **[ANSWERED]** Yes, optional. They change navigation, not work state or permissions |
| Must every future component be built for MVP? | **[ANSWERED]** No. Register supported variants for the supported product capabilities; leave the catalog as future coverage |
| Does “type-safe AI” eliminate semantic validation? | **[ANSWERED]** No. Shapes/types, provenance, authorization, revisions and plan meaning are independent checks |
| Does a provider decision API define our architecture? | **[ANSWERED]** No. Application schemas and commands do; provider support must fit them |

### Output contracts

These contracts define reusable product behavior, independent of a particular organization's objective. No named use case selects MVP scope or serves as its pass/fail barometer. Examples and fixtures exercise these capabilities; they do not define the product. Existing instances of other Particle types remain intact. The future catalog is not a requirement to implement every possible type.

**Contract status:** these are required behaviors and known consumer entry points, not a new source/runtime audit. Use AR3/AR4 and the current status register for implementation status; historical inspection labels and receipts are archived. `F/` means `src/features/`; `W/` means the existing workspace route adapters under `src/app/(dashboard)/my-organization/_lib/`. Verify affected paths before editing.

`F/` means `src/features/`. `W/` means `src/app/(dashboard)/my-organization/_lib/`. Public feature entry points remain the import boundary; route-private composition pointers identify current owners, not permission to introduce forbidden cross-feature imports.

#### O1. Objectives and editable plans

| Contract | Definitive boundary / current binding |
| --- | --- |
| Delivery owner / packet / proof | S01 (plan/content), S03 (progress); existing graph/objective owners. Acceptance: E1/E2/E5; U-reuse/U-recovery and section 4 progress fixtures. Existing code counts as complete only with current evidence; source-specific qualification does not create a second owner. |
| Owner / identity | **Target:** independent objective and accepted composition identities under AR2/R05, with source-reference memberships and optional objective association; pending proposals remain separate until accepted. **Migration input:** current `F/workspace-particles/lib/particle-schema.ts` / `particle-plan-schema.ts` embed planning data under objectives. Preserve existing IDs/history through explicit mappings; do not retain embedding as a second authoritative writer after cutover. No generic command-log ownership. |
| Reader | `[EXISTING]` `loadWorkspaceParticleGraphAction` in `W/workspace-particle-actions.ts` resolves the actor and selected canvas, reads `organization_workspace_boards`, and validates via `readParticleGraph`. Organization identity and canvas identity remain distinct. |
| Renderer / editor | `[EXISTING]` `F/workspace-objectives/components/particle-objectives-island.tsx`, `particle-objective-card.tsx`, `particle-plan-branch.tsx`, `plan-particle-row.tsx`; `hooks/use-particle-plans.ts`. Keep click-to-select and explicit edit/focus actions. `[REQUIRED]` Inline plan edits use these owners; source content opens its registered editor. |
| Writer | **Existing adapter:** `applyWorkspaceParticleBatchAction` → `writeWorkspaceParticleBatch` in `W/workspace-particle-write.ts` → `prepareAuthorizedParticleMutation` → `persistWorkspaceBoardState`. **Target:** dispatch composition/source changes to their canonical revision-checked domain commands; layout changes use placement commands. Keep legacy board writers only for unmigrated kinds or bounded compatibility translation. Source authority is rechecked transactionally; a graph revision alone cannot authorize a source edit. |
| Permission | `[EXISTING]` Layout-edit access plus `particlePlanningPermissionError` in `F/workspace-particles/lib/particle-plan-authority.ts`. Organization owner controls accepted-plan changes and proposal review; proposal author privileges remain bounded by existing rules. UI controls are not authority. |
| Public projection | `[REQUIRED]` Explicitly selected saved content through O7. Sharing an objective must not recursively expose its memberships, private sources, pending proposals or assignees. An internal graph projection is never a public payload. |
| Recovery | `[EXISTING]` `F/workspace-particles/hooks/use-particle-session.ts` owns pending/retry/history state. `[REQUIRED]` Preserve local edits on conflict, recheck current access and reconcile stale batches; never overwrite silently. Graph receipts are bounded, not a permanent execution ledger. |
| Acceptance | Create/edit/reorder/reuse/save/reload; retain IDs and unrelated edits; reject stale/unauthorized changes; author cannot approve own proposal without owner authority; navigation cannot mutate progress. Extend existing `workspace-particle-persistence.test.ts` and `workspace-particle-operations.test.ts`; coverage is not claimed passed by this review. |
| Remaining | Preserve scoped registry/membership/progress evidence. Independent composition identity, source-reference migration and canonical command cutover remain R01/R05/R10 work after the first form milestone. Qualify changed source/assignment/multi-client and authenticated save/reopen behavior; old graph fixtures do not close the new lifecycle. |

#### O2. AI proposal and focused revision

| Contract | Definitive boundary / current binding |
| --- | --- |
| Delivery owner / packet / proof | S05 (entry/revision), S10 (additional output composition); existing workspace-ai/run/application owners. Acceptance: E1–E4/E7; H/L/K scope, recovery and tool evidence. Existing code counts as complete only with current evidence; source-specific qualification does not create a second owner. |
| Owner / identity | `[EXISTING]` `F/workspace-ai/research-types.ts`, `lib/research-contract.ts`, `server/research-run.ts`; usage/run ownership in `ai-credits`. A saved run, an unapplied proposal and an accepted plan are distinct states. |
| Reader | `[EXISTING]` `getWorkspaceResearch` in `F/workspace-ai/research-actions.ts`; context/source readers in `server/research-context.ts`, `knowledge-tools.ts`, `knowledge-records.ts`. Actor access is rechecked; selected IDs do not authorize reads. |
| Renderer / editor | `[REQUIRED]` Render typed proposed outputs and scoped changes through registered board/plan views. Editable unknowns, sources and proposed changes must remain distinguishable from accepted facts. Existing research/plan surfaces are the base; a universal result renderer is not established. |
| Writer | `[EXISTING]` `applyWorkspaceResearchAction` in `W/workspace-research-actions.ts` → `prepareResearchApplication` in `F/workspace-ai/server/research-application.ts` → O1 writer. Browser supplies identifiers; server reads proposal content from the run ledger, checks actor/target/canvas/provenance/source revisions, and creates an exact-revision batch. |
| Permission | `[REQUIRED]` Generation permission never grants approval, publication or source-write permission. Each applied output uses its canonical writer. Preserve organization-owner proposal review; D6 controls inference/funding, not content authority. |
| Public projection | `[REQUIRED]` None automatically. Run traces, context, prompts and private evidence stay private. Accepted supported outputs can later enter O7 through an independent review. |
| Recovery | `[EXISTING]` Read/cancel actions and `F/workspace-particles/hooks/use-particle-research.ts` supply foundations. `[REQUIRED]` Preserve the saved result across interruptions; distinguish generated, proposed, applied and failed. Reconcile application status before retry; stale-source rejection requires refresh/review, not blind replay. |
| Acceptance | Result survives reload; apply targets the original canvas; duplicate apply does not duplicate items; changed/revoked sources reject application; targeted revision preserves unrelated content; unsupported outputs remain truthful proposals, never fake working controls. Existing anchors: `workspace-research-application.test.ts`, `workspace-research-revisions.test.ts`, `workspace-research-context.test.ts`. |
| Remaining | Local typed results, blank-board entry, scoped revision, private drafts and recovery qualify under S04/S05/S10. Remaining: actual model/source/processing, quality/cost thresholds and authenticated/hosted transport qualification; optional compositions/public research remain off. |

#### O3. Text drafts and referenced documents

“Document” is not one interchangeable writer. Bind the source kind before exposing Edit, Save, AI Apply or Share.

| Source | Reader / renderer / editor | Canonical writer / permission / recovery |
| --- | --- | --- |
| Workspace note | `[EXISTING]` `F/workspace-particles/lib/note-editor-client.ts` (`readNote`), `hooks/use-note-editor.ts`, `components/notes-editor.tsx`; `/api/account/workspace-notes` resolves authorized source content | `writeNote` → route POST → O1 writer with edit ID and expected revisions. Preserve draft/retry on uncertainty; distinguish workspace notes from personal module notes. Personal module-note access does not permit copying into a shared plan. |
| Core roadmap document | `[EXISTING]` `src/components/roadmap/roadmap-editor.tsx`; `resolveRoadmapSections` over authorized organization profile data. AI reader `F/workspace-ai/server/document-context.ts` excludes Drive and specialized budget/calendar sections | `saveRoadmapSectionAction` in `src/actions/roadmap.ts`: authenticated source/organization access, edit role, document-storage entitlement, scope/revision checks. AI application uses `F/workspace-ai/server/document-application.ts` through that save owner. Reuse conflict/draft recovery; do not write profile JSON from a new generic tool. |
| Uploaded file | Existing document-editing actions and document-file-window own supported native/Markdown editing; other formats retain their qualified readers/editors | Preserve same-file identity, revision-checked Save/Retry, version history and authorized Restore/recovery. Separate local evidence from current authenticated multi-client/hosted acceptance; no provider writer or per-plan content copy |
| External provider file | `[EXISTING LIMIT]` Local document loader rejects Drive editing and directs users to the original provider | `[REQUIRED]` Follow the existing provider/source-specific path and rights. No claim of generic inline editing, provider write capability or public access follows from linking the file. |

| Contract | Definitive boundary |
| --- | --- |
| Delivery owner / packet / proof | S01 for workspace-note editing; S07 for public asset grants; existing source-specific document owners. Acceptance: E1/E2/E7; U-edit/U-reuse and source-specific readback. Existing code counts as complete only with current evidence; source-specific qualification does not create a second owner. |
| Identity / reuse | `[REQUIRED]` Reference the original source with kind, organization, ID and revision; do not silently clone it into a plan. A new draft explicitly chooses a supported content owner; never overwrite an arbitrary core section to obtain a writable document. |
| Public projection | `[EXISTING]` O7 supports sanitized workspace-note snapshots and authorized canonical Drive links. Its public reader rejects uploaded image/document payloads. Core-document inclusion requires an explicitly supported projection; do not mark it shareable merely because its editor works. |
| Acceptance | Open/edit/save/reopen each enabled source independently; verify a reused reference reads the same canonical record; retain later/concurrent edits; account change locks old content; read-only sources never offer a working Save; no imported content gains extra permissions. Existing anchors: `workspace-particle-notes.test.ts`, `workspace-ai-save.test.ts`, `document-editing.test.ts`, `document-editing-access.test.ts`. |
| Remaining | Preserve qualified workspace/guest-note and supported Markdown behavior. Requalify affected source/placement changes and hosted/release gates; other formats remain unavailable for editing until a supported adapter is qualified. AR8 governs required editable artifact feasibility. |

#### O4. Form definition and rehearsal

| Contract | Definitive boundary / current binding |
| --- | --- |
| Delivery owner / packet / proof | S08 for missing P4 form controls/versioned intake; existing organization-forms definition owner; S10 adds AI binding. Acceptance: E1/E2/E5/E7; P4 control/answer/identity compatibility. Existing code counts as complete only with current evidence; source-specific qualification does not create a second owner. |
| Owner / reader | `[EXISTING]` Form Activity widget in the authorized Particle graph; `F/organization-forms/lib/form-schema.ts`. Read through O1. The draft definition is not a published version or response store. |
| Renderer / editor | `[EXISTING]` `OrganizationFormBuilder` in `F/organization-forms/components/organization-form-builder.tsx`, embedded by `F/workspace-particles/components/particle-widget-fields.tsx` / `particle-preset-editor.tsx`; `organization-form-preview.tsx` rehearses locally. |
| Writer | `[EXISTING]` Controlled changes remain local until the host's Add/Save → O1 graph writer. `F/organization-forms/server/actions.ts` intentionally exposes no submission endpoint. |
| Permission | `[REQUIRED]` Existing authorized graph editing controls definition writes. Submission access is a separate O5 policy. Changing a draft cannot alter an already accepted response's question/version meaning. |
| Public projection | `[EXISTING]` O7 can render a question-list preview. Interactive public intake must bind a validated immutable form version through O5. Preview must never report submission success. |
| Recovery | `[REQUIRED]` Host preserves definition drafts/conflicts. Rehearsal answers remain local and may reset when the definition changes; they are never real submissions or progress evidence. |
| Acceptance | Stable question IDs through reorder; incomplete draft saves where allowed; publication rejects invalid labels/options; definition changes do not mutate version snapshots; preview has no network write. Existing anchors: `organization-forms.test.ts`, `organization-form-preview.test.ts`. |
| Remaining | All thirteen manual types, Other/grids/scale/rating, duplication/reorder and native definition/rehearsal qualify locally under S08. Remaining: authenticated connected acceptance and lifecycle/release gates; native form-to-Sheets delivery is restored to MVP but unqualified; in-app external Sheet cell correction remains deferred. No respondent uploads. |

#### O5. Public form intake and submission receipt

| Contract | Definitive boundary / current binding |
| --- | --- |
| Delivery owner / packet / proof | S08; organization-forms intake/destination/correction owner, sharing publication binding. Acceptance: E1/E2/E7; P4/P5 immediate write, team corrections and retry safety. Existing code counts as complete only with current evidence; source-specific qualification does not create a second owner. |
| Owner / identity | `[REQUIRED]` Versioned form and destination/receipt ownership in `organization-forms`, outside board JSON. Coach House is canonical. Preserve transactional receipts and exact replay; independent draft authority and placements follow AR2/AR5. `lib/form-version.ts` and `form-answers.ts` already supply pure version and answer validation. |
| Reader | `[REQUIRED]` Resolve the current published form binding and permitted immutable version on the server. Never trust a supplied organization, version or source ID as authority. Private responses are read only through the authorized dataset adapter in O6. |
| Renderer / editor | `[REQUIRED]` Reuse existing answer controls in an interactive public form; label field errors beside fields and show a receipt only after confirmed persistence. Respondents edit their current unsent answers, not the form definition. |
| Writer | `[REQUIRED]` Bounded submission command validates exact version/answers and publication access transactionally, persists once for a stable request ID, and returns a durable receipt. Same ID with different content must conflict. A receipt confirms intake, not business approval. |
| Permission | `[REQUIRED]` D4 defines anonymous/member access, form-collaborator response editing, no respondent uploads, retention and correction; D5 defines publication audience. Permission to submit never permits reading others' answers. Server enforcement, RLS, request limits and abuse controls precede exposure. |
| Public projection | `[REQUIRED]` Allowed form fields/instructions and submission acknowledgement only. No response dataset, reviewer notes, private sources or predictable response lookup endpoint is published by association. |
| Recovery | `[REQUIRED]` Retry an uncertain submission with the same request identity; preserve unsent input safely. Define whether durable local recovery is permitted for the collected data before storing it on shared devices. Revoked/changed binding rejects new acceptance according to the explicit version policy; no silent submission to a different version. |
| Acceptance | Submit/read back independently; retry produces one response; conflicting replay rejected; invalid/oversized answers rejected; concurrent submissions isolated; revoked access fails; cross-tenant/private reads denied; original version meaning retained after draft edits. Existing pure form tests are starting fixtures, not persistence proof. |
| Remaining | Native storage/RLS, immutable publication, immediate confirmed receipt, canonical corrections and scoped access qualify locally under S08. Preserve bounded authenticated staging evidence; requalify affected AR5 lifecycle and current hosted/release gates. Migration-specific recovery remains required; independent historical restore/self-service closure remains deferred. Sheets export is optional. D4 policy is answered. |

#### O6. Saved data view and permitted row edits

| Contract | Definitive boundary / current binding |
| --- | --- |
| Delivery owner / packet / proof | S09; one saved-view owner plus each canonical source adapter; S08 supplies basic response editing. Acceptance: E1/E2/E5/E7; P2 source rights, query consistency and cell readback. Existing code counts as complete only with current evidence; source-specific qualification does not create a second owner. |
| Owner / identity | `[REQUIRED, MISSING AS A GENERAL CONTRACT]` A saved view owns a source reference, permitted query/filter/sort/columns and view revision; the source owns records. No copied display rows become a second canonical dataset. D3 defines supported adapters and their writable fields, not one scenario-specific table. |
| Reader | `[REQUIRED]` Each adapter supplies an authorized, bounded, paginated query and permitted counts. A response adapter reads O5; other adapters use their existing owners. Do not send arbitrary model-authored SQL or trust client filters as authorization. |
| Renderer / editor | `[REQUIRED]` Registered table/empty/loading/error view on the board or existing focused surface. Edit only declared writable fields; unavailable writes are visibly read-only. Sorting/filtering changes the view, not source records. Existing table widgets do not prove this contract is wired. |
| Writer | `[REQUIRED]` Save view configuration separately from source edits. Source edits call typed canonical commands with expected row revisions and retry identity. Authorized form creators/managers/editors can correct answer cells; protect technical IDs/version linkage and record actor/time/changed fields. Corrected answers remain canonical and cannot be overwritten by retrying the original submission. An explicit Google Sheets adapter must preserve its canonical source and permission contract; no automatic dual-master sync, bulk mutation or formula engine. |
| Permission | `[REQUIRED]` Recheck source/field permissions server-side for query and writes. Hidden columns and filtered rows are not an access boundary. Shared-plan access alone does not expose underlying private records. |
| Public projection | `[REQUIRED]` Private by default. If a data view is publishable, define an explicit field/row snapshot projection and audience first; never expose a live private query via the page link. Private response views have no implicit public projection. |
| Recovery | `[REQUIRED]` Preserve view settings and unsaved permitted edits; reject stale revisions without silent overwrite. Unknown write outcome requires receipt/readback reconciliation. Restore focus/selection after refetch only for records still accessible. |
| Acceptance | Query/total match independently authorized data; pagination/filtering stable; disallowed fields cannot be written; one edit persists to the source and all references reflect it; concurrent changes conflict safely; empty results differ from denied/unavailable results. Response tests require real O5 storage, not seed-only UI evidence. |
| Remaining | Projects/shared-table/native-response saved views and canonical edits qualify locally; linked Sheets reads qualify with controlled providers. Editable Sheets is deferred for MVP because provider CAS/stable identity/idempotency remains unqualified. Actual read-provider and hosted/full-app acceptance remain. |

#### O7. Branded shared page

| Contract | Definitive boundary / current binding |
| --- | --- |
| Delivery owner / packet / proof | S06 publication/invitations; S07 explicit assets; existing workspace-sharing owner. Acceptance: E1/E2/E5/E7; exact selected payload, audience, direct asset denial and revoke. Existing code counts as complete only with current evidence; source-specific qualification does not create a second owner. |
| Owner / identity | `[EXISTING]` `organization_workspace_pages`; independent draft order, page revision, publication snapshot and link identity. `F/workspace-sharing/lib/page-schema.ts`, `page-draft.ts`. Canvas geometry does not set public ordering. |
| Reader | `[EXISTING]` `loadWorkspacePageEditorAction` → `server/page-editor-data.ts`; public `loadPublicWorkspacePage` in `server/public-page.ts` → `read_workspace_page_public` RPC with current visibility check. |
| Renderer / editor | `[EXISTING]` `WorkspaceSharePanel` / `SharePageEditor` in `components/workspace-share-panel.tsx`; preview and public route use `components/public-workspace-page.tsx`. Keep organization header and mobile ordered stack independent of the canvas runtime. |
| Writer | `[EXISTING]` `reviewWorkspacePageAction` / `commitWorkspacePageAction` in `F/workspace-sharing/actions.ts` → `server/page-service.ts` → `commit_workspace_page` RPC. Server projects saved sources and checks review token/source revisions; client does not supply authoritative public JSON. |
| Permission | `[EXISTING]` `loadPageActor` in `server/page-context.ts` requires actual active-organization editor rights via `canEditOrganization`. Preserve this distinction from owner-only plan approval. D5 governs additional external audiences; bearer links never grant editing. |
| Public projection | `[EXISTING]` `server/page-projection.ts` selects explicit saved Particles. No recursive private traversal. Supported snapshots/Drive links retain their restrictions; uploaded image/document content is rejected by public reader. `[REQUIRED]` Grant handling must exist before exposing such assets. |
| Recovery | `[EXISTING]` Revision conflicts require fresh review; uncertain saves retry the same operation and receipt. Private source edits do not auto-republish. Make-private denies subsequent reads; downloaded copies cannot be recalled. `[REQUIRED]` Do not claim permanent replay from a last-operation receipt. |
| Acceptance | Publish/reopen/reorder; approved snapshot equals rendered content; private edits stay private until republish; stale review rejects; revoke denies fresh reads; unrelated sources absent; two-user conflict/retry and mobile keyboard/touch checks. Existing anchors: `workspace-sharing-writer.test.ts`, `workspace-sharing-database.test.ts`, `workspace-sharing-page.test.ts`, `workspace-sharing-editor.test.ts`. |
| Remaining | Root/named publication, explicit image/text assets, native intake and page guest title/introduction edits qualify locally. Explicit note editing and reviewed profile-color branding qualify locally; broader branding, authenticated multi-client, hosted asset retirement and release acceptance remain. |

#### O8. Optional guided walkthrough

| Contract | Definitive boundary / current binding |
| --- | --- |
| Delivery owner / packet / proof | S02; existing personal navigation/focus/projection owners. Acceptance: E1/E2/E5/E7; U-navigation and no-write traversal fixtures. Existing code counts as complete only with current evidence; source-specific qualification does not create a second owner. |
| Owner / reader | `[REQUIRED]` Personal navigation state over authorized plan/member references, not another plan copy. Reuse existing plan graph, ontology projection and focus controller. Direction and narrative order must be explicit; an arbitrary shortest path is not a task sequence. |
| Renderer / editor | `[REQUIRED]` Optional Next/Back and concise context within existing surfaces; direct navigation always remains available. Authoring a separate tour product is deferred. |
| Writer / permission | `[REQUIRED]` Navigation only. No work-status mutation, approval, publication or model write. Resolve currently accessible targets before displaying them; skip/stop revoked or missing items with a concise explanation. |
| Public projection | `[REQUIRED]` Internal walkthrough never traverses a public link into private content. Any public sequence must operate solely on the explicit published snapshot and is not implicitly included by the internal navigation contract. |
| Recovery | `[REQUIRED]` Exit restores prior focus/camera when still valid; do not restore revoked content. Scope changes cancel stale navigation. Keyboard/touch and reduced-motion behavior are equivalent. |
| Acceptance | Traversal respects direction, membership and access; no writes occur; missing targets recover; exit restores context; pending navigation cannot hijack a later user selection. `F/workspace-objectives/components/plan-particle-row.tsx` and current focus behavior are integration anchors, not an already implemented walkthrough. |
| Remaining | Local return-state orchestration and optional controls qualify under S02, including dirty-editor, revoked-target, camera cancellation and near-cap Chromium/WebKit evidence. Remaining: authenticated full-app/production qualification; no independent tour runtime. |

### Cross-output rules

- **[ANSWERED] Scope:** support reusable visual planning capabilities, not a named example. D1 is resolved on that basis. Subsequent user decisions answer D2/D5, choose Coach House canonical response storage with optional Sheets export, exclude BYOK and defer ChatGPT sign-in. D3/D4 technical qualifications and D6 measured tariff values are tracked above; no unapproved default, provider activation or spending follows from these choices.
- **[REQUIRED] One source of truth:** registration advertises only implemented readers/editors/writers/projections. Unsupported actions return an explicit limitation; no fake Save, Submit, Publish or editable field.
- **[REQUIRED] Composition:** one AI request may propose several output types. Validate each source reference and side effect. A graph commit cannot stand in for a document save, form submission or publication transaction. Record partial outcomes and recovery; never claim whole-request atomicity without an actual transaction.
- **[REQUIRED] Permissions:** discovery, read, edit, propose, approve, publish and submit are separate capabilities. Existing access rules win; the later harness may not broaden them. Recheck on action and resume.
- **[REQUIRED] Evidence:** assess capabilities and their combinations using varied objectives, including sparse context, existing work, conflicts and denied access. No single example defines pass/go/MVP. Acceptance requires persisted/read-back outcomes and meaningful usability, not generated screenshots or valid JSON alone.
- **Lifecycle and tools:** section 6 H1–H10 and K1–K9 bind O1–O8 to run/review/application, recovery, budgets, evidence, tools and disclosure. **Acceptance:** section 10 E1–E8. **Execution:** AR5 through P01–P10, beginning with the independently owned form lifecycle. These contracts do not authorize implementation or automatically enable unavailable adapters.
