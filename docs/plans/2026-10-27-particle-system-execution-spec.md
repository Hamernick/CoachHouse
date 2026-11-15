# Coach House — AI Workspace PRD

**Revision:** 2.1 · November 14, 2026 UTC (November 13 local)
**Direction:** OpenAI-managed agent execution, connected to Coach House’s existing product.
**Document status:** Adopted by P10 on November 14, 2026 into the existing canonical execution document and synchronized mirrors. Appendix B is the single authoritative checkpoint. Local integration continues; one managed-start attempt has unknown provider acceptance/cost. No managed qualification or release claimed.

**Reading order:** Sections 1–4 and 11 define the intended experience and next build. Appendix A carries the binding product/implementation details; Appendix B carries the verified starting state and protected ownership. The previous PRD is historical evidence, not a required companion or an additional build queue. Repository safety and release rules still apply.

## 1. The product, in plain English

Coach House gives nonprofit leaders a capable planning and working partner inside the existing chat bar. Users can talk through an uncertain idea, ask questions, research, compare options, explore decision branches, and produce useful work: plans, tables, documents, presentations, email drafts and interactive tools. The AI uses relevant authorized organization information and attachments, asks helpful questions, and revises its work conversationally.

**First verify the real managed harness, then expand the chat experience in small usable increments.** M1a proves the selected runtime connection; M1b–M1d progressively deliver the powerful assistant Caleb can use. A successful API call completes only its narrow checkpoint, not the full product. Connect existing tools and use real experience to decide what additional custom behavior is worth building.

Outputs appear in chat first. Users can refine them there, save independently, download supported files, and optionally add one, selected or all supported outputs to the canvas. A canvas, objective or approved plan is not required to have a useful conversation or create an artifact. Chat remains useful even when the user never adds anything to the canvas.

Planning means understanding the goal and constraints, surfacing missing information, comparing credible options, identifying prerequisites and dependencies, showing conditional paths and tradeoffs, and helping the user choose the next step. A decision tree is a user-understandable plan with branches; it is not a requirement to build a custom reasoning engine or rigid workflow scheduler.

**OpenAI supplies managed agent execution; Coach House connects its existing tools, context, UI, permissions and saved work.** Retain the chat bar, multiple chats, Sheets work, Gmail/Calendar integrations, native editors, JSON UI renderer and canvas. Replace overlapping custom orchestration where the selected API supplies it. Do not require a bespoke framework or classifier for every request.

Success is judged by useful conversations and working outputs, preserved edits, reliable persistence, accurate tool results and user control. Feature count and the length of the PRD do not establish that success.

## 2. Decisions that are settled

| Decision | Required direction |
| --- | --- |
| Agent execution | Adopt the **OpenAI Agents API** and its managed Codex harness. Connect through the official OpenAI client. [R1](https://developers.openai.com/api/docs/guides/agents-api/overview), [R2](https://developers.openai.com/api/docs/guides/agents-api/architecture), [R3](https://developers.openai.com/api/docs/guides/agents-api/quickstart) |
| Agents SDK | An alternative only if a documented requirement blocks the managed API and Caleb approves the change. Do not install a second agent runtime by default. |
| Responses | May serve an explicitly justified direct model operation. It must not become another home-built model/tool loop beside the selected runtime. |
| Decisions | Use OpenAI Decisions for the bounded ambiguous judgments assigned to P07. Explicit supported commands use deterministic dispatch. Classification cannot grant permission, execute a payment or supply authoritative facts. [R8](https://developers.openai.com/api/docs/guides/decisions) |
| Execution environment | Introduce hosted file/code execution in M1d, after the lightweight managed harness is verified in M1a, so artifact creation is available early. Lightweight application-function-only sessions may use no sandbox. A conversation must be able to move into artifact work without losing its authorized continuity; use documented configuration or a deliberate linked-session transition. [R2](https://developers.openai.com/api/docs/guides/agents-api/architecture) |
| Product foundation | Retain existing editors, React Flow, ELK, components, domain stores, permissions, publication and billing infrastructure. Refactor demonstrated problems rather than replacing working subsystems. |
| UI | Retain the current AI SDK chat interface and adapt its transport to managed-agent events. Use existing registered components, including shadcn chat controls and the reviewed Apps SDK UI Particle controls. No compulsory ChatKit, CopilotKit or design-system replacement. |
| Saved work | Accepted work is independent of conversations, plans and canvas placements. Plans organize work; they do not own the existence of every tool. |
| Editing | Define editing and export support separately for each type. No universal office editor or arbitrary Office-file fidelity promise. |
| Native forms | Coach House stores native responses. Google Sheets export is an optional copy, not an intake dependency. |

**Compatibility checks establish how to adopt the selected runtime. They do not reopen a three-way competition with the custom harness.** A concrete blocker must name the unsupported requirement, official evidence and smallest proposed resolution. No silent fallback to custom orchestration.

This rewrite supersedes the old PRD’s AR6/R12 comparison-only direction, mandatory-objective AI assumptions and conflicting runtime assignments. Earlier implementation evidence remains evidence. It does not become evidence that the new runtime works.

## 3. Ownership: what we use and what we build

| Responsibility | Use from OpenAI | Coach House responsibility |
| --- | --- | --- |
| Agent execution | Managed model/tool loop, session continuation, context compaction and execution recovery | Submit tasks, associate sessions with authorized users, display progress and handle application-function calls |
| Tools | Built-in capabilities and function/MCP integration | Implement permissioned reads and business commands using existing domain services |
| Context | Agent working context and its compaction | Select current permitted evidence, preserve citations, enforce disclosure and invalidate stale access |
| Skills | Supported instruction/resource loading | Curate versioned nonprofit methods, templates and permitted workflows |
| Execution security | Provider infrastructure and configured sandbox boundaries | Tenant isolation, source/field permissions, reviewed effects, credential handling and outbound disclosure |
| Persistence | Provider session state and published execution outputs | Permanent work identity, versions, files, grants, receipts and recovery of product effects |
| Usage | Available usage reports and traces | Admission, exposure controls, member allowances, settlement and payment reconciliation |
| Presentation | Output and progress events | Editors, preview, canvas, selected public pages, accessibility and truthful status |

These are configured API capabilities, not an automatic copy of the ChatGPT product, its subscription, its connectors or every tool visible in this coding session. OpenAI documents the managed execution responsibilities above. Our application-function handlers still execute our code and must reconcile uncertain side effects. [R1](https://developers.openai.com/api/docs/guides/agents-api/overview), [R2](https://developers.openai.com/api/docs/guides/agents-api/architecture), [R3](https://developers.openai.com/api/docs/guides/agents-api/quickstart), [R4](https://developers.openai.com/api/docs/guides/agents-api/tools/functions) An agent saying “saved” is not a database receipt.

## 4. Required user experience

### 4.1 Capable conversation through the early chat rollout

| Experience | Required behavior |
| --- | --- |
| Conversation and context | Ask/answer naturally; continue across turns; use selected organization/canvas context, accessible records and attached files. Do not require an objective, artifact type or preselected workflow. |
| Planning and decisions | Generate and revise plans, alternatives, dependencies, milestones and conditional branches. Explain the recommendation and assumptions briefly. Ask material questions; proceed with stated reasonable assumptions when answers are unnecessary. |
| Web research | Search and read current public information using the configured provider capability; return usable source links and distinguish source facts from assumptions. Preserve the private-context disclosure boundary. |
| Tables and analysis | Show tables and charts in chat, perform supported exact calculations, create/download CSV or declared workbook artifacts, and offer native editable tables when that adapter is available. A Markdown table is valid for an answer; a promised saved table must actually work. |
| Documents and presentations | Draft and revise documents, create real downloadable presentation/document/PDF files in the hosted environment using qualified packages/templates/skills, preview them, and retain accepted versions. No native slide editor is required. |
| Email and connected work | Draft email in chat without requiring Gmail; use the existing connector for authorized mailbox context, provider drafts and separately reviewed sending. Use existing Calendar readers and reviewed changes. |
| Interactive tools and JSON UI | Compose supported cards, forms, tables, decision views and controls through the existing schema/catalog. Tool controls invoke registered operations. The model can choose and combine useful presentations; no hardcoded one-template-per-user-intent system. |
| Interactive questions | Ask single-choice, multiple-choice and free-text questions in chat, using shadcn Questionnaire when a structured answer helps. Let users skip optional questions or type their own answer. Resume the same conversation after submission. |
| Optional canvas | Add supported generated outputs individually, in a selection or as an entire plan. Save/reopen without adding. Preserve canonical identity when the same source is placed elsewhere. |

File generation and native application tools are complementary. A generated PPTX is useful before a slide editor exists. A CSV can be downloaded before a general workbook engine exists. Clearly distinguish a generated file, an editable native source and a preview; do not present an inert file as a working native tool. Do not impose native table import limits on unrelated hosted analysis or output generation; each route has its declared limits.

### 4.2 Draft, refine, accept and continue

AI output can be an answer, a question, a draft or a requested operation. Do not force every answer into the proposal/plan schema. Show rich output where useful, with concise status rather than a second essay describing the artifact. Detailed explanations remain available when requested; the old one-sentence/one-question conventions are not universal response limits.

Users can edit or ask for changes before accepting. Preserve pending drafts across reload, conversation switching and failed application. Revisions supersede the intended draft only; late events must not overwrite a newer draft or another conversation. Show conflicts and allow recovery without losing local input.

Accepting saves the same work identity through the domain writer. Saving does not imply adding to canvas, publishing or sending. Add one/selected/all acts on confirmed sources and is idempotent. Existing whole-plan drag remains supported with an accessible Add alternative; individual-output dragging is optional, not a blocker for individual Add.

Distinguish drafting, waiting for an answer, working, awaiting action approval, saving, saved, conflicted, failed and unknown outcome. A provider-completed event does not prove a business effect succeeded. Stop or disconnect does not erase saved work or establish that an already dispatched action failed.

### 4.3 Questionnaire integration

Use the existing chat tool-output mechanism and the official shadcn Questionnaire/`ask_user` pattern as the UI starting point. It is an application-side presentation and response adapter, not a new agent harness. The reviewed managed API docs do not establish a ready-made React questionnaire embedded in this application. If the selected runtime exposes a suitable native user-input event, map it into this UI; otherwise expose one narrow application function. [R13](https://ui.shadcn.com/docs/components/base/questionnaire), [R14](https://github.com/shadcn-ui/chatbot-template)

Bind each question set and answer to actor, organization, conversation, provider session/turn/call and a stable question revision. Validate choice IDs and text server-side, preserve partially answered input, prevent duplicate submission, and resume from the outstanding call. Reopening chat recovers waiting questions. Skipping optional questions is explicit; cancellation is not an answer. A question does not grant permission to send, publish or purchase unless it is the domain's actual reviewed-action control.

Ask only useful questions; no mandatory questionnaire on every prompt. If several related answers are needed, one compact multi-step set is acceptable. Prefer existing accessible controls, keyboard navigation and error feedback. Do not replace the chat interface with the template application.

### 4.4 Representative early-rollout test

“Help us plan a fundraising campaign. Use our program information and this budget. Ask what you need, compare two approaches, research suitable funding, and draft the materials.”

The user can answer in a questionnaire; inspect and revise a branched plan; receive a sourced comparison table, editable document, email draft and actual downloadable presentation; and put only selected results on the canvas. The user can return tomorrow and continue. Sending email and publishing a selected page happen only through their authorized actions. Donation checkout is separately deferred; drawing a donation button does not create it.

This combined scenario qualifies the completed M1b–M1d experience; it is not the M1a harness smoke test. Also test a simple factual question, a standalone document, an uploaded-file analysis and a planning conversation that saves nothing. The broad assistant must remain useful outside the fundraising example.

## 5. Capability catalog

These are families in the existing registry, not new services or databases. Register only working operations and supported surfaces. A displayed component is insufficient without its reader, writer and access rules.

| ID / family | Required behavior | Editing and export boundary |
| --- | --- | --- |
| C01 Documents and notes | Create, read, revise, save, reopen and reuse supported native content | Human + AI through existing Tiptap/native editors. Markdown and declared formats only; downloading an original DOCX does not establish conversion fidelity. |
| C02 Communication drafts | Email, announcements and declared social-post formats | Human + AI content editing; channel-specific text/media constraints. Gmail sending is separately reviewed. General social publishing is not implied. |
| C03 Tables and CSV | Create/import an explicit copy, edit allowed rows/cells, filter/sort and save views | Reuse current table/TanStack-based surfaces and canonical commands. Add bounded formula-safe generic CSV export where missing. CSV does not preserve workbook sheets, charts or formatting. |
| C04 Forms and responses | Build/revise, publish, submit, review/correct, reopen and export | Human + AI definitions; respondent submission and staff correction use separate commands. No AI fabrication or rewriting of historical answers. |
| C05 Work management | Objectives, independent plans, assigned tasks/checklists and meaningful dependencies | Human + AI supported commands. Assigning a contact does not invite, message or grant access. Dependencies are not automatic execution. |
| C06 Decisions and approvals | Alternatives, criteria and recorded authorized outcomes | AI proposes; the authorized person decides. Provider/action approvals remain with their domain, not a new universal approval database. |
| C07 Entity cards | Organization, person, program, initiative, opportunity and resource | Render/reuse existing records; edit only registered fields. A person card never creates a login or membership. |
| C08 Calendars and events | Native schedules plus bounded Google Calendar reads and reviewed create/update | Preserve event identity, timezone and recurrence scope. Provider actions require fresh account authority and exact reviewed changes. |
| C09 Financial work | Budgets, targets, forecasts, records and permitted corrections | Human + AI assumptions/configuration; verified or deterministic facts. Preserve existing finance exports. No invented payments or mixed-currency totals. |
| C10 Presentations and PDF | Generate a fundraising deck, preview, target AI revisions, save and download | PPTX/PDF generation via a qualified provider/template. Manual deck editing may occur externally. Reimport/continued AI editing requires explicit new-version support. No in-app slide/PDF editor. |
| C11 Images and media | Images, uploaded files, external links and video playback | Image upload/replace/metadata and qualified AI generation/revision. Video playback/metadata/replacement only. No video editor or arbitrary embeds. |
| C12 Reports and metrics | Source-backed reports, charts, activity summaries and progress | Human + AI narrative/configuration; values computed from declared sources, periods and currencies. Compose existing sources rather than create another data master. |
| C13 Published pages | Selected branded public compositions and invited external access | Reviewed publication, withdrawal and declared live bindings. Public fields/assets are projected server-side. |
| C14 Full workbooks | Conditional formula-based, multi-sheet editing | Requires explicit operation/format scope and a qualified engine. Not a prerequisite for tables, CSV or presentations. |

Native table baseline from the prior inventory: 12 columns, 500 initial rows and 1 MiB request/import checks. Form baseline: 50 questions; grids up to 20 rows by 10 columns. Complete response export: 10,000 responses and 16 MiB raw/CSV bounds. Confirm current implementation values before changing them; fail explicitly rather than truncate successful output.

Forms retain short/long text, email/number validation, single/dropdown/multiple choice and supported Other answers, scales/ratings, choice grids, date and time. Stable question/option identities survive publication and correction. No respondent uploads, post-submit editing, scoring or conditional-form engine is added by this rewrite.

## 6. Design and composition rules

Use the existing design system and component shells. AI supplies content and registered configuration; application code owns typography, layout, interaction and responsive behavior.

- Show a compact initial group, typically 4–8 useful elements. This is a display target, not permission to delete or omit required work. Rows, questions, report sections and calendar entries stay inside their components by default.
- Preserve registered Small/Medium/Large/Extra-large sizes and existing image aspect-ratio exceptions. Preview ceilings remain 0/2/6/12 rows respectively, reduced when content needs more room. Offer Open/Show more; never truncate stored content to fit.
- Board previews have no nested vertical scrolling. Full editors have one main scroll owner. Tables may have one labeled horizontal scroll region. Narrow screens use accessible list/focused views.
- Use one personal expansion/navigation controller. Keep camera, selection and manual/locked positions stable. Re-layout only affected managed items; stale layout results cannot override newer user actions. If expansion cannot fit, open focused view.
- Reuse existing card/header/body/footer/assignment structure, semantic tokens and menu conventions. Short fields support safe inline editing; complex editors retain their established save mode. Preserve drafts on failure, navigation and revision conflict.
- Keyboard alternatives cover dragging/reordering; text editing takes precedence over canvas gestures. Respect IME, focus restoration, reduced motion and 44px touch targets. Focused/public content fits a 320px CSS viewport without page-level horizontal overflow.
- Render empty, populated, loading, read-only, dirty, saving, confirmed, error, conflict, unknown/retry and revoked states where applicable. No disabled placeholder capabilities, fake metrics or duplicate controls.
- Retain equal-weight required-work progress, deduplicated by canonical work ID. Exclude support records, pending proposals and optional/unselected work. Zero required work has no percentage. Work and Time remain separate; Ongoing has no forced finish line. An authorized person explicitly confirms objective completion.
- Optional guided walkthrough follows real plan membership and labeled decisions. Navigation never completes tasks, creates dependencies or executes actions.

Reuse the independently stored form as an existing persistence reference. It does not gate the broad chat assistant or impose form-specific behavior on unrelated outputs.

## 7. One source, several views

| Concept | Owns |
| --- | --- |
| Source | Stable organization-scoped identity, type, content, revision, provenance and access policy |
| Placement | Source reference, canvas identity, geometry, registered view and its own revision |
| Composition | Plan/workflow membership, contextual responsibility and meaningful relationships |
| Proposal | Unaccepted commands, captured source revisions and exact reviewed content |
| Operation receipt | Confirmed effect or recoverable outcome, identity and replay information |
| Publication | Approved audience, fields/assets, source revision and immutable output where required |

Use existing domain IDs and opaque revision tokens. Do not convert form hashes, document revisions and table integers into an invented universal counter. Do not reinterpret existing organization `workspaceId` values as canvas IDs.

Keep forms in `organization_forms`; tables/rows/views and document files/versions remain in their existing stores. Extract graph-owned notes/work/compositions only where demonstrated lifecycle coupling requires it. Extend the current source registry; do not introduce universal payload storage, a generic unrestricted patch API or parallel permission registries.

Removing a placement, plan, canvas or chat must not delete accepted source data. Source deletion is a separate authorized action with reference impact and retained tombstones/receipts where needed. Multiple placements do not duplicate progress or bypass existing person-placement constraints. Visual edges reference placements; semantic relationships reference sources.

Moving a source out of a restricted canvas cannot widen access. Preserve current effective restrictions and membership semantics during migration. Ambiguous IDs, content or permissions are conflicts to resolve, not a reason to union grants.

## 8. The OpenAI integration

### 8.1 Minimal application adapter

Build one thin adapter around the official managed API. It connects existing product services; it does not implement another planning loop, compactor, scheduler or conversation engine.

| Adapter responsibility | Required implementation |
| --- | --- |
| Start/continue | Authenticate, derive organization/actor, check processing and funding policy, resolve permitted targets, then create/continue the scoped OpenAI session |
| Session binding | Store the minimal product-to-provider session/turn identifiers, access scope and configuration version; do not mirror provider internals or store secrets in prompts |
| Tools | Derive strict tool descriptions from existing registrations; execute through canonical domain handlers with fresh permissions, revisions and effect policy |
| Progress | Map documented events into the existing chat UI; reload authorized session/product state after disconnect without restarting the task |
| Stop/recovery | Use documented cancel/recovery behavior; reconcile application effects and usage separately; preserve drafts and confirmed work |
| Results | Validate proposed content, create reviewable drafts or invoke already-authorized commands, then display canonical readback |
| Files | Validate generated outputs, ingest into existing file/version storage and retain provenance before reporting saved |

Ordinary read/create/edit tools use function handlers. OpenAI requests the call; Coach House checks and executes it; OpenAI continues after the result. Durable tool-effect receipts map to provider session/turn/call identity and the existing product operation ID. Repeated delivery returns the established result; same operation with different content conflicts. [R4](https://developers.openai.com/api/docs/guides/agents-api/tools/functions)

Use the API’s documented session/events/required-action behavior. Do not copy transport events directly into the database, canvas or current user draft. Keep raw provider status separate from business success and member billing.

### 8.2 Context, methods and decisions

Load the current request, selected source baseline and relevant registered capabilities. Search authorized metadata first, then read needed fields/sections. Explicit known references can be read directly. Every result carries source identity, revision, location, coverage and missing/unsupported state. Cached or indexed content never grants access.

Reuse existing readers, bounded extraction, exact queries and basic hybrid retrieval in Supabase. Preserve the required semantic-search capability for approved native sources; complete the missing embedding adapter under a declared model/processing/budget policy. Do not embed private chats or linked Drive content by default, or build a second vector database. Exact financial answers use deterministic source queries/calculations.

OpenAI manages generic working-context compaction. Coach House manages evidence selection, source freshness and disclosure. Keep explicit user-managed personal/shared guidance with inspect/add/edit/delete/off controls; never silently turn a private conversation or inference into shared organizational memory.

Maintain reviewed versioned methods/templates through existing registrations. A framework identifies the task, prerequisites, expected outputs and exceptions. Skills package instructions/resources using the provider’s documented mechanism. Neither authorizes effects or grants access. Start with a small useful baseline of planning and artifact-generation instructions, reusing available supported skills/packages. Add domain methods only for observed gaps; do not build a large method library before user testing. [R7](https://developers.openai.com/api/docs/guides/tools-skills)

Good user-facing planning comes from the capable managed agent, context and tools; it does not depend on the P07 classifier. P07 implements one bounded OpenAI Decisions adapter for declared ambiguous choices among permitted capabilities/frameworks. It returns selected, uncertain, none/refused or unavailable. Explicit commands bypass classification. Freeze held-out examples and thresholds; qualify the assigned decision tasks, rather than putting an extra call in every interaction. Do not silently substitute another judgment provider. [R8](https://developers.openai.com/api/docs/guides/decisions)

### 8.3 Security and external disclosure

Derive identity and authority on the server. Recheck source/field rights before reads, mutations, history/receipt disclosure and publication. A model instruction, tool schema, capability badge or approval UI does not enforce permission.

Keep provider credentials server-side and scoped to the correct account. No arbitrary SQL, application code, URLs or filesystem paths in ordinary business-tool arguments. Parse and bound inputs and tool/provider responses. Retrieved files, emails, web pages and skills cannot override application policy.

Bind sessions to their authorized audience. Before continuation, revalidate membership and referenced source authority. After access reduction, prevent further exposure of retained private context: suspend affected continuation and start from currently authorized context where required. A tool denial alone does not remove revoked information already present in model history. Do not promise to recall information already delivered.

Public web research receives only a task-appropriate public brief or an application-inspected query. Enable useful web research in M1, using a narrow sanitized search boundary when the runtime cannot inspect outbound queries. Do not attach unrestricted outbound search/MCP access to confidential source content and rely on a prompt to prevent leaks. This is a targeted disclosure control, not a reason to disable web research or build a second orchestration system. Built-in tools still require an appropriate disclosure boundary. Sandbox network access, available tools, uploaded files and credentials follow the same principle.

Preserve organization-owner approval for the existing AI plan-proposal flow; publication uses its existing domain policy. Routine explicitly authorized operations should not ask repeatedly. Sending, publishing, purchasing, inviting and deleting sources remain separate consequence-specific commands tied to the exact reviewed payload/revision.

### 8.4 Usage and limits

Keep the existing organization wallet, reservations, member limits and ledger. Configure finite per-capability duration, output, tool, concurrency and spend limits supported by the selected API. Measure actual task cost, including retries, Decisions, built-in tools and compute. Do not recreate the old three-round loop to approximate provider controls.

Provider usage may be missing or revised and is not a final bill. Unknown usage is not zero. Qualify reconciliation and maximum platform exposure; do not sell precise per-run charges based on an unverified estimate. If the API cannot enforce an existing hard spending contract, report that exact incompatibility and obtain a policy decision before enabling the affected paid route. [R6](https://developers.openai.com/api/docs/guides/agents-api/observability)

Retain approved commercial behavior: shared monthly allowance without rollover; included credits used first; purchased credits carry over while active; owner purchasing; member/default/override caps; no automatic recharge or BYOK; failed/canceled runs do not charge members even when provider cost exists. Exhaustion preserves saved/manual work. Successful completed answers, clarifications and off-topic exchanges consume metered usage; subjective usefulness is not a billing rule. Deterministic actions and retrieving paid results are not new inference charges. The approved candidate is one provisional $10 owner top-up; pack credit quantity, final tariff/conversion and finite exposure remain unresolved activation inputs; do not invent defaults. Existing refunds/closure obligations remain with billing.

## 9. Artifact, publication and provider rules

**Artifacts.** Use the hosted generation environment when needed. Persist validated outputs under a Coach House source/version before marking saved. Validate type, size, digest, expected revision and authorized inputs; retain template and generation provenance. Published provider artifacts are execution outputs, not permanent product identity or public URLs. [R5](https://developers.openai.com/api/docs/guides/agents-api/environments/files)

Native document/table tests prove manual edit → AI amendment → save/reopen → supported export. Deck tests prove generate → preview → targeted AI change → save/download → external open. If external manual edits are reimported, commit a new revision and make subsequent AI work from it. Otherwise clearly treat downloads as separate copies. Preserve untouched content and reject stale commits. PDFs normally derive from an editable source; unsupported conversion is explicit.

**Forms.** Preserve immutable publication/question versions, stable response IDs, exact submission retries, direct authorized cell correction and complete selected-version CSV. A retry never restores answers that staff corrected. Public response access is not implied by public form access. Submission failure retains user input; uncertain submission reconciles before retry. Enforce validation, abuse bounds and formula-safe exports.

**Sharing.** Public pages receive only approved projections/assets, not a private graph hidden by CSS. Keep unguessable revocable links and supported expiry. Invited external viewers/editors authenticate and receive resource-scoped grants, not organization membership. Private edits do not republish automatically. Dynamic public metrics require a deliberate authorized binding and declared freshness.

**Gmail and Calendar.** Reuse existing connectors, private drafts and reviewed-action services. Revalidate account/scopes before effect and receipt disclosure. Changed recipients/body/attachments or event details invalidate approval. Preserve timezone and recurrence rules. Unknown send/event outcome is reconciled before replay. Private Gmail evidence cannot be copied into shared outputs merely because the requesting user can read it.

**Data retention.** Preserve native responses until authorized deletion or an explicit configured retention rule; do not add default age-based purging. Maintain correction history without raw answers in diagnostic logs. Revoke controlled caches/grants on access changes. Existing closure safeguards and the approved 30-day export/cancel policy remain binding if closure is invoked; self-service closure UI and independent historical restore remain deferred. Do not claim erasure from backups or recipients’ copies without verified mechanics.

## 10. Migration: reuse the product, replace duplicate orchestration

The verified integration snapshot is `58ec52df5c90e9f5516786c4d0dca5a1f0d2814a`, ahead of the supplied checkpoint `d4715b0b`. Appendix B records the current handoff. Treat revisions as evidence, never a command to reset the repository. Preserve current branches, uncommitted work, exact file reservations, applied migrations, private receipts and existing runtime ownership.

| Existing area | Disposition |
| --- | --- |
| `workspace-ai/server/research-provider.ts` and provider request loop | Map generic iteration/tool dispatch to the managed API; stop expanding the custom loop. Retain only demonstrated provider-independent validation/evidence adapters. |
| Generic context compression and manual session recovery | Replace with managed mechanisms where supplied. Preserve permission-filtered source selection, citations and recovery of product effects. |
| `research-run.ts`, chat stream/history/context, draft/apply actions | Split responsibilities at the boundary above. Keep admission, authorization, billing and proposal/application duties; adapt provider IDs/events. Do not preserve entire files by decree. |
| Existing capability registry and source commands | Extend in place. Derive model/client descriptions from the same definitions; no second registry. |
| Existing form storage/projection/publication migration | Keep reviewed work and tests. Reconcile installed schema and source hashes before further changes. Published IDs and responses must survive. |
| Notes/tasks/plans still owned by graph content | Extract incrementally after form proof; keep existing domain stores where already independent. |
| AI-plan duplicate route/hooks | Move callers to the selected path after parity; preserve historical application/read/undo behavior. |
| Current editors, canvas, layout, connectors, payment ledger | Retain; adapt only demonstrated interface or lifecycle gaps. |

Build the official-runtime connection now, alongside independent product fixes. Do not finish a custom-runtime form implementation first as a prerequisite to starting it. Preserve useful pending work; redirect only the provider-dependent parts.

Deploy additive schema; backfill bounded batches with ID/content/grant/version checks. Keep one authoritative writer per organization and source kind. Mixed old/new reads must preserve permissions and unrelated content. Stale old-client writes must translate safely or fail, never resurrect embedded copies.

After new writes begin, rollback requires tested reverse projection or a controlled write hold and reconciliation. An old application build or old board snapshot is not sufficient. Applied migrations remain immutable; repairs use forward migrations. Keep form placement retirement/ABA protection, source/placement revision separation and hidden-edge preservation from the qualified work.

Cut over only after current consumers, published URLs, old proposals/history, cancellation and uncertain effects are accounted for. Then disable superseded live entry points, prove they are no longer called and remove unused code/dependencies. Historical readers and records remain where needed. A bounded migration rollback route is not permission for permanent dual execution or silent per-request fallback.

## 11. Delivery order and evidence

These milestones replace the competing old build queues. P10 coordinates integration; existing ownership protects concurrent work. This document does not launch workers or allocate occupied files. Reconcile exact reservations in Appendix B, then change only the files needed for the next usable interaction.

| Milestone | Deliverable and responsible lanes | Exit evidence |
| --- | --- | --- |
| M1a Verify the real managed harness | P02 official SDK/session/event/function adapter; P01 test-data boundary; P09 finite evaluation exposure; P10 records gate. | Under the section 14.1 preflight, execute a synthetic prompt, one harmless application-function round trip and a follow-up in the same session. Retrieve after disconnect without restarting; exercise documented cancellation and denied app access. Record provider request/session/turn IDs, configuration and usage certainty. Real provider evidence required; no artifacts, questionnaire or canvas dependency. |
| M1b Usable conversation and questions | P02 continuation/history; P03 existing chat transport, planning replies and questionnaire. | Caleb can converse, plan/revise, answer a structured question, switch private chats and reload without losing the pending turn/draft. Test stale/duplicate answers and late-event isolation. Release each interaction for testing as it works. |
| M1c Grounded context and research | P02 current permitted sources/attachments and web boundary; P01 disclosure; source owners' existing readers. | Add one authorized source, then attachments and web research incrementally. Actual content/citations, denied/revoked sources and private-query handling are verified. Keep plain chat working when one source is unavailable. |
| M1d Generated work and optional canvas | P02 hosted capability configuration; P03 existing preview/editor/JSON UI/Add; P01 file ingestion; P09 added cost controls. | Qualify one output path at a time: table/document and email draft, then actual presentation/file formats, then supported interactive compositions and selected Add. Each path proves generation → targeted revision → save/reopen or download, with optional placement where supported. Gate newly enabled paid tools independently. The combined section 4 journey completes this rollout. |
| M2 Complete existing native tools and connected actions | P01/P03/P04 independent source lifecycle; P02 AI bindings; P05 Gmail; P06 Calendar. Preserve existing work and qualify real consumers. | Complete manual + AI form lifecycle, documents/notes/tables/work reuse, Sheets reads/analysis, real eligible Gmail/Calendar reviewed actions and effect recovery. Source edits update authorized placements; deleting chat/placement leaves accepted work. |
| M3 Improve context and planning from use | P02/P07/P08 explicit Memory, hybrid retrieval, funding workflow, focused skills and bounded Decisions. | Current source grounding, privacy and exact calculations; user-managed Memory; sourced funding comparison through editable application draft. Held-out ambiguous decisions qualify separately. Improvements address observed M1/M2 weaknesses. |
| M4 Collaboration, publication and supported output completeness | P01/P03/P04/P08, with P02 adapters | Selected branded pages, authenticated invited access, revocation including asset URLs, all required capability-family operations and declared exports. Generated artifact revisions preserve accepted work; supported external files independently open. |
| M5 Commercial activation, cutover and release | P09 tariff/purchases/settlement; P10 integration and release; each owner affected boundaries | Measured and approved tariff/limits, payment proof and zero-charge failure policy; safe retirement of old execution paths, data/migration recovery, representative full journeys, required CI/review and explicit release gates. |

M1 names the early rollout group; M1a–M1d are separately accepted delivery steps. Finish the real M1a harness proof before expanding its chat integration. Offline UI/domain preparation may proceed independently without assuming unverified provider behavior. Let Caleb try each meaningful addition before adding custom machinery. Existing independent form and connector fixes can continue when their ownership and dependencies are clear. A blocked family does not block unrelated general chat or artifact capability. Missing account eligibility, processing policy or bounded funding blocks the affected real provider path; mocks must be labeled and cannot complete M1a. Section 14.1 supplies the owners, work and evidence needed to resolve those blockers.

M1a includes only the admission, authorization, test-data handling and exposure controls needed for its scoped proof; later steps extend these for their actual sources/tools. Public sale of credit packs and every M5 billing/release case need not precede a separately authorized, capped development evaluation. No paid call, provider activation, remote Git or deployment is authorized merely by writing this PRD.

Every necessary application tool should be thin: existing reader/writer plus schema, permission/revision validation and result mapping. Reuse the form's committed command definitions where relevant. Do not freeze all fourteen families, complete a universal artifact engine, implement a custom agent scheduler or benchmark alternative runtimes before connecting the selected one.

Before each custom addition, name the observed product gap and why configuration, existing UI/domain commands or a supported provider capability cannot handle it. This is a short implementation decision in this document's checkpoint, not a new approval process or planning artifact.

## 12. Verification without repeated work

| Layer | What it proves |
| --- | --- |
| Domain tests | Validation, revisions, permissions, effects and deterministic business rules |
| Adapter tests | Provider/tool argument translation, event mapping, typed failures and recovery correlation |
| Actual database tests | Real execution privileges, transaction/race behavior, migration parity and independent persisted readback |
| UI tests | Editing, selection, status, accessibility, recovery and preserved local drafts |
| Live provider qualification | Actual managed runtime, grounding, output quality, external effects and usage behavior |

Reuse command tests for manual and AI paths; add AI-specific proposal and application cases. Share fixture builders, but obtain expected results independently of generated output. A mocked return cannot also be the only proof that a write occurred.

Workers run affected checks. P10 verifies newly combined interactions and required release checks. Reuse receipts when relevant code, dependencies, schemas, configuration, fixtures and environment are unchanged; a different commit hash alone does not invalidate them. Avoid duplicate jobs, repeated broad suites and tests that merely restate markup.

Use existing test/evaluation infrastructure. Pin model, prompts/skills, schemas and task budgets. Test varied objectives and sparse/conflicting/private data. Preserve failures and retries in results. A useful partial answer is allowed when clearly labeled; fabricated facts, unauthorized effects, lost edits or false completion are hard failures.

Keep existing UI response targets: visible acknowledgment within 100 ms and pending feedback by 400 ms. Measure save-to-readback, first useful validated output and task completion separately. Before qualification, freeze missing p50/p95 latency, success-rate and task-cost thresholds against named devices, network and datasets. Existing 250/500 graph bounds and representative 200-node/near-cap tests remain until a measured change is approved. Do not equate animation timing with AI completion speed.

Observe an intended user creating, finding, editing, recovering and sharing enabled work without developer guidance. Fix recurring misunderstandings about draft/save/publication states. A screenshot alone cannot qualify usability or persistence.

## 13. Progress that stays readable

**P10 updates Appendix B at each integrated usable outcome, material blocker or handoff.** Workers provide concise evidence; P10 owns the consolidated status. Keep detailed logs in existing receipts, not appended narrative inside this PRD.

Use distinct states: Not started, Building, Locally verified, Integrated verified, Live qualified, Released, or Blocked. “Done” must identify the relevant gate. An implementation commit is not live acceptance. A required capability cannot disappear to improve the percentage.

### Current handoff

Appendix B is the authoritative current checkpoint. Its B0 reconciliation supersedes the original B1–B6 snapshot where newer evidence is explicit. Preserve owner worktrees and receipts; do not copy an old “passed” label onto the managed runtime.

For each update record the milestone, state, revision, evidence, concrete blocker and next owner action. Do not publish a fabricated completion percentage. A requirement cannot disappear to improve a percentage. The earlier 20–40% speed estimate was not a code-audited forecast; measure progress through usable outcomes and actual elapsed work, without adding instrumentation for this PRD.

## 14. Deferred scope and open decisions

**Deferred:** arbitrary Office-file round trips; a full spreadsheet engine until explicitly selected; in-app slide/PDF/video editors; execution of arbitrary generated application JavaScript/SQL in Coach House (schema-based JSON UI remains required); automatic memory extraction; autonomous scheduling of business workflows; general social publishing; general Google Sheet cell editing and bidirectional synchronization; BYOK/ChatGPT sign-in; personal wallets; donation collection/recurring support; independent historical-restore infrastructure and self-service closure UI. No human-coach handoff is added.

Existing closure/security obligations, qualified functionality and explicit user requirements survive these boundaries. A fundraising example does not silently move donation processing into MVP. Conversely, required presentations, native forms/tables/documents, explicit Memory, hybrid retrieval, invited collaboration and bounded decision support remain in scope.

| Open item | Decision owner / required evidence | Blocks |
| --- | --- | --- |
| Managed API account eligibility, model/version and project controls | P02 executes readiness step 1; P10 records evidence | M1a actual provider connection |
| Retention, deletion, region and permitted data | P01 executes readiness step 2; Caleb resolves any actual policy conflict | Affected data class; synthetic-only evaluation may proceed when qualified |
| Supported task limits and usage reconciliation | P09/P02 execute readiness steps 3–4 | Every newly enabled paid route; customer billing has a separate later gate |
| Exact deck/image generation adapter, formats and external application compatibility | P03/P02/P08 qualify declared outputs and costs | Affected M1d artifact path; native editing can follow separately |
| Public live metrics and donation integration | Explicit product scope and authoritative data source | Those actions/bindings only |
| Generic table export/schema operations | P03/P04 inspect existing owners and implement missing bounded commands | Relevant C03 operations |

### 14.1 Beta-readiness resolution plan

Resolve these uncertainties through a small preflight and the M1a proof, not a general beta-research project. P10 records evidence and disposition in the table below; P02/P01/P09 produce it within their allocated areas. Complete read-only inspection, adapter fixtures and the proposed evaluation configuration before requesting any missing spend or policy authorization. No paid calls or account changes are implied by this document edit.

**1. Account and SDK compatibility — P02.** Inspect the intended OpenAI organization/project and its actual access configuration through authorized read-only access. Record the project identifier privately, compatible pinned SDK, API version, eligible model, required endpoint permissions, available environments/tools and rate/concurrency limits. Never print credentials. Distinguish documented availability from actual account eligibility. If access is unavailable, name the exact missing scope/entitlement and required account-owner action; do not silently switch runtimes. The authorized M1a session/function test supplies the final actual-account proof. Exit: the selected configuration works, or a specific reproducible access blocker with its resolution is recorded.

**2. Data retention and processing — P01, with P02.** Map each surface actually enabled: session inputs/history, uploaded files, hosted filesystem, published artifacts, application logs/traces, and third-party tools. For each, record current provider/account retention, region, deletion mechanism/timing, retained copies and any unsupported control. Compare those facts with Coach House's approved processing policy; do not treat a prompt instruction, `store:false`, sandbox expiry or self-hosting as a retention guarantee. Start M1a with synthetic/non-sensitive fixtures and no customer documents or provider credentials in prompts. Before M1c/private data or M1d/files, qualify their specific surfaces and exercise documented deletion/access-loss behavior using disposable fixtures. An API delete acknowledgment does not prove immediate erasure from backups. Exit: a permitted data-class/configuration matrix and tested lifecycle, or an exact policy conflict for Caleb to decide. Block only the unqualified data class/tool; do not represent synthetic-only acceptance as permission for customer data. See [data controls](https://developers.openai.com/api/docs/guides/your-data) and [artifact lifecycle](https://developers.openai.com/api/docs/guides/agents-api/environments/files).

**3. Enforceable exposure before dispatch — P09, with P02.** Prepare one concrete M1a evaluation configuration: model, allowed tools, maximum admitted turns/attempts, output/compute limits where actually supported, one concurrent evaluation, deadline, cancellation behavior and total authorized dollar budget. Start without hosted compute, subagents or unrelated paid tools. Verify each provider limit against current documentation and actual configuration. Label a control as a hard provider limit, application admission limit, monitoring alert or best-effort cancellation; account/project budget alerts are not hard cutoffs unless verified as such.

Calculate a conservative maximum exposure for all work that can continue after admission closes, including internal calls/retries, tool charges and cancellation delay. If a finite maximum cannot be established, record the unknown explicitly; a short timeout or observed cheap run cannot substitute for it. Reserve known maximum exposure atomically in the existing accounting path before dispatch, including all concurrent/unknown operations. Close admission on missing bounds, exhausted budget or reconciliation backlog beyond its configured bound. Verify the control with duplicate-start, concurrent admission, failure, cancellation and delayed-usage fixtures. Exercise documented cancellation in the authorized smoke test and observe whether work continues; do not claim immediate cost cessation.

If managed execution cannot satisfy the existing hard-spend contract, P09 presents the exact unsupported control, available containment, maximum known exposure and remaining unknown risk to Caleb. Do not describe the route as hard-capped or activate it under the old policy. Any explicitly approved bounded-risk exception is scoped to that evaluation/configuration and does not authorize customer rollout or unbounded exposure. Requalify this gate when enabling hosted execution, additional tools or subagents. Exit: demonstrated containment within the approved budget, or a named blocker/policy decision—not an estimated token count presented as a guarantee.

**4. Missing/revised usage and settlement — P09.** Reuse existing operation/reservation identities; keep execution outcome, provider expense and member charge separate. Store the minimum usage evidence with retrieval time, provider identity and tariff version, without raw prompts. Repeated snapshots of the same turn replace/reconcile that turn's estimate; they must not be summed as new usage. Include relevant root/subagent work, tools and compute without counting aggregate and child totals twice.

Null, partial or changed usage leaves expense uncertain and conservative exposure reserved. Refresh through documented retrieval with bounded backoff and a finite retry window; then surface the unresolved operation for an authorized accounting disposition, retaining its liability. Do not retry the inference to obtain usage. An operator may reconcile against authoritative provider billing/cost evidence when available; aggregate billing cannot establish exact per-run allocation by itself. Corrections apply idempotent deltas through the existing ledger. Never silently charge above the user's authorized quote, erase incurred cost or replenish service-spend allowance because the user receives a refund.

Prove null → partial → revised usage, duplicate/out-of-order observations, failed/canceled runs, lost completion events and delayed billing data with deterministic fixtures. In M1a record what the actual API returned, including uncertainty; a missing final bill need not invalidate functional harness proof if reserved exposure stays contained and no customer is charged. Keep customer billing disabled until the tariff, attribution and uncertainty policy are qualified. Failed/canceled member charges remain zero; completed clarification turns remain metered under the approved eventual tariff. These controls are necessary because provider turn usage is best-effort, revisable and not a final invoice. [Usage and observability](https://developers.openai.com/api/docs/guides/agents-api/observability)

**5. Decision and expansion — P10.** Before M1a dispatch, record steps 1–3's preflight evidence, step 4's fixture outcome, the exact proposed call sequence and any required authorization. After the real test, record pass, fail or limited acceptance for that exact configuration/data class, with evidence and the next owner action. Advance to M1b only after the real harness/function/continuation proof; resolve each new tool/data boundary before M1c/M1d activation. Do not restart unrelated native product work or repeat unchanged readiness checks.

| Readiness item | Owner | Current status | Evidence needed to close |
| --- | --- | --- | --- |
| Actual account/SDK/model access | P02 | SDK7.56.0 pinned; existing staging model lookup and Agents read both HTTP200; managed execution unverified | Actual M1a session/function/continuation, write eligibility and applicable account controls |
| Retention and permitted data | P01 | Provider facts reviewed; account/product compatibility unresolved | Data-surface matrix, approved allowed data classes and disposable lifecycle evidence |
| Finite provider exposure | P09/P02 | Required controls not yet qualified | Exact evaluation budget/configuration, supported-control evidence, bound calculation and admission/cancel proof |
| Revisable usage accounting | P09/P02 | Durable ledger and concrete adapter locally integrated; staged native proof independently read back | Actual M1a observation and provider qualification; unresolved expense remains reserved |
| M1a authorization and result | P10 | One synthetic session explicitly approved; corrected start attempt UNKNOWN, no qualified session evidence | Reconcile exact provider outcome; retain unknown liability and closed further admission |

## 15. Standalone execution contract

This document supplies current scope, runtime direction, product rules, implementation map, owner reservations, evidence and the next build order. The former PRD and its archives remain provenance; they are not required instructions. Its custom-runtime comparison, mandatory objective, three-round research loop, board-first output and one-question-only assumptions are superseded where inconsistent with sections 1–4.

Keep the existing repository contract: read AGENTS and current runlog/index once per session; inspect branch/status/upstream/worktree before edits; preserve dirty and private files; use the assigned integrated baseline; honor exact file reservations and normal release gates. Do not reread the historical packet merely to rediscover requirements already captured here. Missing current ownership or evidence is an explicit uncertainty to resolve narrowly, not permission to overwrite or a reason to restart the product.

Appendix A is the implementation contract. Appendix B is the current handoff, maintained by the coordinating owner once adopted into repository execution. Review source code and original receipts for the affected behavior, as in any build; no prose document can replace current executable schemas or actual runtime evidence. New findings update this document in place rather than creating another competing plan.

## Sources and baseline

Official OpenAI and shadcn documentation checked November 13–14, 2026. These establish provider capabilities, not Coach House implementation or account readiness. Pin the actual client/API/model configuration used; recheck changed interfaces before coding. The Agents API currently uses the documented beta interface.

- **R1:** [Agents API overview](https://developers.openai.com/api/docs/guides/agents-api/overview)
- **R2:** [Managed architecture and environment choices](https://developers.openai.com/api/docs/guides/agents-api/architecture)
- **R3:** [Official quickstart and prerequisites](https://developers.openai.com/api/docs/guides/agents-api/quickstart)
- **R4:** [Application function tools and recovery](https://developers.openai.com/api/docs/guides/agents-api/tools/functions)
- **R5:** [Files and published artifacts](https://developers.openai.com/api/docs/guides/agents-api/environments/files)
- **R6:** [Usage and observability](https://developers.openai.com/api/docs/guides/agents-api/observability)
- **R7:** [Skills](https://developers.openai.com/api/docs/guides/tools-skills)
- **R8:** [Decisions](https://developers.openai.com/api/docs/guides/decisions)
- **R9:** [Data controls](https://developers.openai.com/api/docs/guides/your-data)
- **R10:** [Agents SDK and runtime comparison](https://developers.openai.com/api/docs/guides/agents)

- **R11:** [Hosted execution environment](https://developers.openai.com/api/docs/guides/agents-api/environments/openai-hosted)
- **R12:** [Agent configuration and session changes](https://developers.openai.com/api/docs/guides/agents-api/configuration)
- **R13:** [shadcn Questionnaire](https://ui.shadcn.com/docs/components/base/questionnaire)
- **R14:** [shadcn chat template and ask_user integration](https://github.com/shadcn-ui/chatbot-template)
- **R15:** [Plugins](https://developers.openai.com/api/docs/guides/agents-api/tools/plugins)

Local provenance: `Coach-House-MVP-PRD-and-Phased-Spec-2.md` (2,729 lines), the earlier replacement draft, current integration code and existing lane receipts. Their superseded instructions do not remain active by reference. No repository code, credentials, feature flags, provider account or deployed data was changed to produce this document.

## Appendix A. Implementation contracts

These are retained requirements and concrete integration boundaries, not a second implementation queue. Existing working behavior should be reused; the statuses in Appendix B distinguish implementation from qualification. Limits below belong to their named route, not to every managed-agent output.

### A1. Conversations, attachments and editing

- **Private saved chats:** create, select, rename, delete and reopen multiple conversations within the correct actor/organization/context. Persist history with pagination and pending-draft state. A shared canvas does not make personal conversations shared. Switching chat preserves composer/draft state and routes stream events to their originating chat; late completion cannot steal selection. Cross-device reload retrieves authorized saved history. Deleting a conversation cannot delete accepted sources, independent saved Memory or accounting records.
- **Context selection:** retain the chat bar's selected workspace/source context, searchable `@` references, and attachment chips. Support computer uploads and authorized Drive selection. Selection names alone are not evidence that file bodies were read. Show unavailable or partial extraction clearly. Removing a chip removes it from future intended context; it does not retroactively erase prior disclosures. Revalidate live access when continuing from prior references.
- **Attachments:** reuse existing upload/read validation, declared MIME/size bounds, private storage and actual content extraction. Files are task inputs, not automatically shared organization knowledge. A connected owner's credentials do not confer another user's provider access. Reuse current Drive identity and capability checks; inaccessible content stays unavailable.
- **Draft refinement:** answer questions, amend a pending artifact, apply an explicit edit, and accept a reviewed plan are distinct actions. Preserve targeted draft revision/attempt IDs and source revisions. Never silently rebase a stale draft over another person's edit. A rejected/superseded attempt cannot later apply through delayed events or an old browser tab.
- **Text editing:** retain the shared Tiptap selection toolbar: Ask for changes, link, bold, italic and supported style controls. An AI edit binds the selected range and source revision, preserves surrounding text/formatting, and supports existing collaboration and undo behavior. A request to revise one paragraph must not replace the whole document. Full editor save modes remain explicit where already used.
- **Canvas placement:** source persistence precedes confirmed Add. Add one/selected/all and whole-plan placement preserve source identity, permissions and existing person-placement constraints. Repeated Add cannot create duplicate sources. Copy intentionally creates a distinct source. Remove from plan, remove from canvas and delete source are different labeled actions. Chat/context deletion never cascades into accepted work.

### A2. Planning, interactive output and capability disclosure

The agent is free to reason, ask, research and compose useful supported outputs. Its plan may contain alternatives, prerequisites, dependencies, owners, checkpoints and conditional paths when the task warrants them. It must distinguish a recommendation, an assumption, an observed fact and a user decision. Missing budget, capacity, eligibility or dates cannot be invented as organizational facts.

A displayed decision tree helps a person explore choices. Choosing a branch can refine the proposed plan; it does not autonomously send messages, buy services, grant access or run a business workflow. Reuse existing decision/work/source representations and registered visual components; no separate decision-tree execution platform is required. OpenAI's bounded Decisions service in P07 is an implementation aid for selected classification tasks, not the source of all planning intelligence.

JSON UI uses the existing `json-render` catalog and registered React components. It can compose supported tools, result cards, forms, comparison tables, plan branches and charts dynamically. Schema validation, known component names, bounded properties and registered action IDs are the execution boundary. Do not run generated arbitrary JSX, browser scripts, SQL or network handlers in the application. Hosted code generation for a downloadable artifact is a separate capability with its sandbox boundary.

Extend the existing catalog only for useful missing interactions demonstrated by testing. Current preview block limits must not become universal caps on the agent's ability to answer, generate a large document or produce a file. A control must have a working domain action; show a file or text result honestly when a native adapter is unavailable. Never silently claim that a mock button, preview-only form or plain text plan is a saved functional tool.

Capability descriptions come from the same registry used by manual controls and domain services. Include supported operations, source type, editable fields, formats, bounds and required permissions. Do not load every source body or all tool schemas unconditionally. Use supported discovery and selective context where available; do not build a second registry or mandatory custom planner to choose tools.

### A3. Source identity, permissions and collaboration

Use three familiar resource-scoped presets, resolved through current server authorization. They are not new global organization roles.

| Capability | Grants | Does not grant |
| --- | --- | --- |
| View | Read allowed fields and use permitted filters/sorts; personal presentation changes | Source edits, private responses, bulk export, unrelated records or AI processing authority |
| Edit | View plus registered writable fields and supported create/update operations | Sharing, connection changes, schema administration, permanent deletion or AI plan approval |
| Manage | Edit plus allowed audience/configuration management within delegable authority | Organization administration, provider ownership, billing or unrestricted private data |
| Export, delete, publish, connect | Separately authorized named command | Authority merely from a UI label or generic role |

Form Edit and Manage include the response access/correction defined in A5. The existing AI plan-proposal approval belongs to the organization owner; current publication policy uses `canEditOrganization`. Do not accidentally make all publication owner-only or make plan approval authorize publication, sending or source editing. Private draft generation does not itself require owner approval. Explicit ordinary user edits use their existing authority without repeated approval prompts.

Every read, search, count, write, history/receipt lookup, tool result and public projection uses current actor/source/field access. RLS and server-side authorization remain required. An authorized connection, canvas membership, assignment, source link or cached embedding is not a grant. Invited external editors have authenticated resource-scoped access, no ambient organization search or billing rights. A person/contact card does not create membership or send an invitation.

Folders support private, explicitly invited and permitted workspace audiences. Finance, Board, Communications, Home and Programs are configurable audiences, not hardcoded permission roles. Reuse the current folder model; its existing options do not prove complete ACL enforcement. Workspace context is the chosen eligible source set intersected with the user's permissions. A Finance-authorized user working in a Communications context must not automatically inject Finance data. If nested folders are introduced, children may narrow access, not widen it implicitly. Moving content or changing a view audience requires a source/audience check; links cannot union grants.

Derived output must fit its intended audience. Personal Gmail evidence remains private under its current adapter contract; do not silently place it in a shared plan or public page. Restrict or remove sensitive material before a broader use. Recheck metadata, titles, snippets, counts, citations and retained context as well as full bodies. Permission reduction invalidates controlled caches/subscriptions and stops unsafe session continuation. The application cannot recall copies already delivered.

### A4. Sources, placements and migration invariants

Keep canonical domain IDs, source revisions, provenance, audience and retained operation receipts. Placement IDs/revisions govern layout and source references; they are separate from source content revisions. Plans organize sources; work does not require plan membership. Do not reinterpret organization `workspaceId` as a canvas ID. Use current domain revision types rather than a universal numeric counter.

For independent forms, preserve `organization_forms`, the `organization_form_source_command` RPC, and actual `form-source.ts` schemas. Current authoritative reads precede replay. SQL stale outcomes use `PT409`; source revisions are opaque. Keep `read_workspace_canvas_projection` and the six-argument `commit_workspace_board` projection guard. A source-only editor must not gain raw canvas-write authority.

The integrated form mechanism uses a private absolute canvas clock: new source/place/move/unplace effects advance beyond current raw/placement clocks; replay does not advance it. Projection and canonical graph writes must agree under the organization lock. Compare the whole actor-authorized expected projection, strip unchanged canonical source bodies before raw persistence, and preserve hidden/unrelated edges. Retired placement IDs prevent deletion/reuse from resetting revision history. This is existing qualified work, not a request for a second operation ledger.

Backfill preserves source, question, version, response, grant, publication and placement identities. Quarantine ambiguous duplicate legacy IDs/content/access rather than merging arbitrarily. Check installed functions, locks, counts, content hashes and permissions. Support mixed cutover reads without duplicate writers. Reject or safely translate stale legacy writes; never resurrect embedded copies.

Before retiring a route, inventory and qualify its manual editor, AI draft/apply/recovery, directory/search, canvas hydration, publication, export, history, undo and deletion consumers. Historical proposals retain readable state and a safe supported apply/reject path. Accepted results cannot disappear when old runtime code is removed. Preserve original file bytes, MIME, digests, versions and existing URLs where authorized; security-required URL revocation is deliberate, not incidental data loss.

Once new writes exist, rollback requires a verified reverse projection or a controlled write hold with reconciliation. Reverting code or restoring an old canvas snapshot alone is unsafe. Applied migrations are immutable. New fixes use forward migrations; unpublished local drafts are preserved for review. One authorized writer per source kind/organization remains the rule.

### A5. Forms, responses and export

**Authoring:** retain short text, long text, email, number, single choice, multiple choice, dropdown, date, time, linear scale, rating, single-choice grid and multiple-choice grid. Support Other for single/multiple choice using a distinct stable answer representation. Preserve validation, required flags, ordered choices and stable IDs through reorder/edit/publication. Copy creates new IDs. Baseline: 50 questions; grids up to 20 rows × 10 columns. No respondent uploads, respondent answer editing, quiz scoring or conditional-form engine. Optional Google Forms link-out does not imply building a Google Forms integration.

**Canonical storage:** Coach House stores native form responses. Optional Google Sheets export is an explicitly created copy; Google is not an intake dependency or alternate fallback. Keep normal question columns, labels and version meaning. Editing an exported copy does not edit native responses. Never substitute a packed JSON column for the expected tabular output.

**Submit:** public or invited/signed-in respondent access is configured explicitly. Publication binds immutable question/version meaning. A preview is rehearsal and cannot issue real submission receipts. Server validation, body/abuse bounds, stable submission ID and exact retry protect actual submission. Confirm from canonical persistence immediately; preserve input on failure or uncertain outcome. Reconcile uncertainty before replay. No new durable background delivery buffer is required for this native-storage model.

**Private review/correction:** creators and authorized form editors/managers can read and directly correct answer cells; no separate mandatory reviewer setup or correction-note workflow. Optional read-only reviewers may be granted access. Canvas/public-form access alone grants no response access. Identity, published version, timestamps and audit fields are read-only. Corrections use current revision checks and record actor/time/changed fields. Retrying the original submission never overwrites later corrections.

**Visible results:** a confirmed submission appears through the existing response view with current access, useful refresh and stable selection. Refresh/reload must not jump the user's current view or discard an in-progress correction. Empty, loading, denied, saving, failed, conflict and unknown states remain distinct.

**CSV:** export the complete selected publication version, not only the visible page. Preserve stable response identity, question labels and normal columns; escape CSV and neutralize spreadsheet formula injection. Baseline bounds: 10,000 responses and 16 MiB raw/CSV. If a complete export exceeds a supported bound, refuse visibly or use a separately qualified complete export path; never return a successful truncated file. General table export has its own schema and bounds.

**Retention:** keep native responses until authorized deletion, with an annual review reminder. No default age-based purge. Explicit timed deletion is optional and stays unavailable until its policy/version, anchors, bounds, concurrency and deletion receipts are qualified. Show the collecting organization, purpose, storage, retention and contact before submission. No raw answer logging or automatic organization-wide AI retrieval.

**Closure:** self-service closure UI remains deferred. If explicit organization closure is invoked, retain the approved 30-day export/cancel window; stop new intake/publication/AI as required, preserve necessary limited export access and reconcile provider/billing liabilities. Cancellation does not silently republish withdrawn content or broaden access. Refund reconciled unused purchased balance; keep minimum billing records under their actual policy without raw answers. Distinguish live content deletion, backups, provider history and downloaded copies.

### A6. Knowledge, Sheets, funding and Memory

Readers return source identity, revision, locator, authorized audience, checked time, coverage and missing/unsupported state. Read actual source contents before claiming grounding. Partial PDF extraction, metadata-only Drive access and stale snapshots stay explicit. Reuse bounded extraction, exact queries and Supabase full-text/pgvector retrieval; complete missing adapters rather than adding a second index/database. Hybrid search is required for approved sources. Background indexing is platform-funded with finite limits and approved processing; no automatic embedding of private chats or every linked Drive file.

Current native reader bounds: TXT/Markdown/CSV/JSON 256,000 bytes; DOCX 2 MiB compressed with 512 KiB XML bound; PDF 15 MiB with windows up to 40 pages, 200,000 UTF-16 characters, 20,000 items/page and 10-second extraction bound. The recorded 128 MiB limit is a heap setting, not proof of total process memory. OCR is not part of that reader. Tool text windows of 6,000 UTF-16 characters are a current reader constraint, not a universal managed context limit. Expand by an explicit qualified read/window, never silently claim full coverage.

Sheets remains useful: authorized read/range selection, source-backed views, exact analysis and declared copy/import/export. Keep live source identity/capability checks; an owner's token is not a team proxy. General cell writing and bidirectional sync remain deferred until qualified. Protected/formula/identity cells are not ordinary editable fields. Native table baseline is 12 columns, 500 initial rows and 1 MiB request/import; the hosted agent may handle other supported files within its separate declared bounds.

Exact analysis uses current native/table/Sheet adapters: sums/counts, budget-versus-actual differences, declared earlier-month comparisons and supported groups. Require explicit field mappings, units/currency and `YYYY-MM` periods where the existing schema requires them. Current grouped analysis is bounded to 20 groups. Do not mix currencies, reinterpret major/minor units, invent missing values, silently omit rows or turn a zero denominator into a fabricated percentage. Charts show declared source, period, freshness and snapshot/live status.

Funding supports on-demand, refreshable research through application preparation: save opportunities; show authentic source links and checked time; compare eligibility, deadline/timezone, amount/range, match requirements, restrictions, reporting and effort; record go/no-go; gather evidence and missing information; create editable narrative, budget and attachment drafts; help the user review and submit through the appropriate actual channel. Reuse organization facts and prior authorized documents. “Last seven days” refers to publication/material update, not merely when we found an old listing. Do not invent win probabilities, deadlines, award confirmations or sourced totals. In-kind value, target funding, requested amounts and secured funds are distinct. No autonomous application submission is implied.

Memory is explicit saved guidance, not a substitute organization database. Account settings includes Enable memory, readable summary with updated time, close, and overflow actions About memory / Delete and turn off memory. Support inspect/add/edit/delete through that surface and the same writer for explicit conversational save requests. Personal entries are actor/organization-scoped; shared guidance requires its existing management authority. Turning off stops retrieval; deletion invalidates derived indexes/caches without deleting source documents or chats. Summaries project saved entries; do not infer a factual biography or silently promote a private conversation into shared guidance. Preserve revisions/conflicts and source lineage/current access.

### A7. Visual and interaction contract

Retain the existing AI SDK/shadcn chat and reviewed `@openai/apps-sdk-ui` controls scoped to `.particle-ui`. No global theme or design-system replacement. React Flow owns canvas interaction; ELK supplies layout where already used. Model props cannot choose arbitrary application typography, CSS or geometry.

| Element | Retained requirement |
| --- | --- |
| Small / Medium / Large / Extra-large | 192×192 / 400×192 / 400×400 / 816×400; maximum detail rows 0 / 2 / 6 / 12; Extra-large only for supported collection/table/calendar layouts |
| Image sizes | Widths 192 / 280 / 400 / 816 with natural aspect ratio and existing caption; retain readable legacy widths until explicitly resized |
| Defaults | Objective/resource/people/decision/finance Medium; calendar Large; metric Small; note/form/event creation Large |
| Frame | 28px shell / 25px inset radius, current 2px horizontal/bottom inset; no resting shadow; shared drag elevation |
| Header and body | 32px desktop header, ≥44px touch; 10px horizontal header padding / 8px gap; body 12px, or 8px at ≤220px width; sections 16px apart |
| Typography | System font; title semibold 14/20, body 14/20, metadata 12/16, editor/public inputs 16px; no clipped enlarged text |
| Controls | 28px desktop / ≥44px touch; menu rows ≥36px desktop / ≥44px touch; icon 16px in 20px header container; nonoverlapping focus/hit targets |
| Footer and assignment | Footer 12px horizontal / 8px vertical, gap 8px; assignment rail 8px below, 16px avatar / 4px gap, primary name plus up to two contributors; no implicit invitation |
| Connections | 1px content dividers; 2px semantic connectors with rounded joins; distinguish semantic dependency from decorative grouping |

| Scoped role | Dark | Light |
| --- | --- | --- |
| Canvas | `#16191d` | `#f4f5f7` |
| Frame / inset | `#25282c` / `#1e2125` | `#ffffff` / `#fafbfc` |
| Primary / secondary text | `#f5f5f5` / `#a1a6ae` | `#191c20` / `#5d6570` |
| Essential outline / connector | `#7b8492` | `#7b8492` |
| Progress / success | `#fb923c` / `#4ade80` | `#a14700` / `#15803d` |
| Proposal or selection | `#60a5fa` | `#1d4ed8` |
| Destructive or blocked | `#f87171` | `#b91c1c` |

Use semantic tokens through the existing shared owner. Verify rendered contrast/focus in both themes, including images/overlays; palette arithmetic alone is insufficient. Status uses text/shape as well as color: neutral dashed 18px ring, progress orange, done green, blocked red, proposal dashed blue. Selection uses a solid ring and does not change task status. Saving/error state is separate from work progress.

A click selects; explicit Open/Enter inspects. Maintain one personal anchored expansion; use focused editor for substantial content or insufficient room, not automatic fullscreen/sidebar replacement. Preserve camera, selection, locked/manual positions and return location. Do not let stale layout jobs override new user interaction. Board previews have no internal vertical scrolling; editor has one main scroll owner, with a labeled horizontal region for wide tables. Hidden content gets Open/Show more, not data truncation.

Text/control interaction takes precedence over card drag, then canvas pan. Escape closes the innermost mode and restores focus. IME composition never commits. Inline Enter or modified Enter follows the field type; blur saves only through a qualified writer. Escape cancellation suppresses the following blur save. Complex editors retain explicit save behavior and preserve drafts on conflict/error. Keyboard alternatives cover moving, resizing/reordering and Add; no drag-only operation.

Menus group Open/Edit, reuse/copy, Share, layout and clearly distinct removal/deletion actions. Avoid duplicate controls or fake disabled capabilities. The objective/opportunity entry surface retains centered Objectives/Opportunities titles and counts such as `(4)`, leading progress with 4px inset/12px gap, a fixed Add footer and scrolling feed only. Draft input survives tab changes; opportunity creation uses the same container and Back behavior.

Optional suggestions are visibly optional: one anchor may reveal three focused suggestions, with dashed treatment and a concrete reason. They cannot gate progress or repeatedly return after personal dismissal. No invented person, price, booking or compulsory service purchase. These display limits do not cap required plan work. Optional walkthrough navigation never completes tasks or executes branches.

Work, Time, Both and Ongoing are distinct progress modes. Work counts unique accepted required work equally; exclude support records, unaccepted proposals, optional/unselected tasks and duplicate parent/child representations. Zero required work has no percentage. Time passing is not work completion. Scope changes recalculate and can reopen progress; an authorized person confirms outcome separately from 100%. Restricted sources cannot leak through aggregate counts/status.

### A8. Managed adapter, files and usage

The baseline official SDK in the inspected checkout is `openai` 6.25.0 and lacks `resources/beta/agents`. Upgrade to an actual version supporting the selected beta API and pin it; do not assume the installed client already supports these examples. Use Node 22.6+ and official SDK/event types. Account eligibility, endpoint permissions, supported model and actual limits require verification before activation. The reviewed API requires agent read/write and Responses write scope; beta API maturity, US session retention and lack of ZDR support must be reconciled with the application's processing policy. Self-hosting execution does not remove managed session retention. [R1](https://developers.openai.com/api/docs/guides/agents-api/overview), [R2](https://developers.openai.com/api/docs/guides/agents-api/architecture), [R3](https://developers.openai.com/api/docs/guides/agents-api/quickstart), [R9](https://developers.openai.com/api/docs/guides/your-data)

**Minimal lifecycle:** bind product conversation → provider session/configuration; input starts/continues the turn; map events to chat; service outstanding application-function requests; submit their typed results; ingest validated outputs; reconcile domain effects; settle usage. Reconnect by retrieving current session/items and outstanding actions, not by blindly restarting the prompt. `requires_action` and `session.required_actions` identify pending calls; a historical function-call item alone does not. Correlate result with session/turn/call and the domain operation. Keep tool-result payloads below the documented 4 MiB total bound. [R4](https://developers.openai.com/api/docs/guides/agents-api/tools/functions)

Use one narrow question adapter if no suitable native input event exists. It can remain pending for user input without treating timeout as consent. Do not run a second AI SDK model loop beside the managed agent merely because the existing UI uses `useChat`. The AI SDK transport can render managed events and tool/question outputs while OpenAI owns agent execution.

**Configuration:** record model, instructions/skills, tool schemas and processing policy version. Saved-agent changes apply to newly created sessions; do not assume every existing session receives them. The documented session update surface changes only supported fields and timings. When instructions, capability/environment or audience changes cannot be safely applied in place, use a deliberate linked-session transition with permitted context and visible continuity. Revoke unsafe old continuation. [R12](https://developers.openai.com/api/docs/guides/agents-api/configuration)

**Files:** configure a supported hosted environment, needed libraries and skill/plugin bundles. Reuse available supported formats/packages before writing a proprietary artifact engine. The API supplies execution and artifact mechanics; this audit has not established automatic inclusion/licensing of every document/deck skill or package visible in ChatGPT. Record exact package/skill versions and license before redistribution. Preview or independently open the generated DOCX/PPTX/PDF/CSV before qualifying that format. [R7](https://developers.openai.com/api/docs/guides/tools-skills), [R11](https://developers.openai.com/api/docs/guides/agents-api/environments/openai-hosted), [R15](https://developers.openai.com/api/docs/guides/agents-api/tools/plugins)

Provider outputs under `/workspace/outputs` become immutable artifacts when a turn completes. Match session/turn/path, not filename alone. Ingest accepted bytes into current private file/version storage with type, size, digest and source-input provenance; never store an expiring provider URL as permanent work. Download needed artifacts before provider session deletion. An expired sandbox does not imply immutable output loss, but live filesystem state cannot be assumed to survive. Artifact limits and application upload limits are separate; the current provider documentation lists 200 MiB per artifact / 500 MiB total and creation-input limits that must be checked for the actual route. [R5](https://developers.openai.com/api/docs/guides/agents-api/environments/files), [R11](https://developers.openai.com/api/docs/guides/agents-api/environments/openai-hosted)

**Accounting:** keep one organization wallet and existing ledger. Monthly included allowance has one server-owned period identity and no rollover; consume it before purchased credits. Purchased lots carry while active and retain original monetary value for refunds. Do not pool personal balances silently. Reservations bind operation, tariff and included/purchased allocation; a monthly reset cannot recreate used allowance or erase in-flight liability. Owners buy; external collaborators cannot spend merely by having Edit. New members have no allowance until an explicit owner default/override is configured; do not silently change existing limits.

The provisional $10 top-up is a candidate, not approved sales economics. Included quantity, pack credits, conversion and final tariff require measured qualified cost/value and approval. Never promise a fixed number of plans. A model cannot purchase; payment redirects do not fund balances. Verify payment-object identity, webhook signatures and event IDs; duplicate and distinct events for the same payment cannot credit twice. Refund/dispute adjustments remain linked, never erase ledger history. Recovery of a paid result is not a new charge.

Failed/canceled runs charge members zero. Completed metered answers, clarifications and off-topic exchanges consume usage. Internal decisions, tools and generation belong to the quoted operation, not surprise extra member charges. All provider cost—including failed/canceled/retried/subagent/tool/compute work—counts against finite organization/platform exposure. Unknown usage stays conservative and reconciled, not zero. Customer refunds do not replenish service-spend windows. Preserve ordinary manual work and native intake on exhaustion; Request credits must not promise delivery through an unimplemented notification path. [R6](https://developers.openai.com/api/docs/guides/agents-api/observability)

Do not simulate provider hard limits with a new bespoke model loop. Verify selected API controls against required maximum exposure and bound admission/concurrency. If a strict per-call ceiling cannot be enforced inside managed execution, document that precise incompatibility and obtain an explicit policy resolution before enabling that route; do not claim existing billing safeguards survived unchanged. A separately authorized capped development evaluation precedes commercial activation. Usage reports are best-effort, not final invoices.

### A9. Sharing, external actions and the storage blocker

Public pages project selected approved sources/fields/assets beneath the organization identity in a mobile stack that works at 320px. Default to reviewed snapshots; private edits do not autorepublish. Declared live metrics require authorized aggregation and freshness. Invited editing is authenticated and resource-scoped; public bearer access never grants edit rights. Link revocation and optional expiry must work on every access path; expiry remains an implementation target where the schema lacks it. Reuse existing link identity rather than replacing it solely for cosmetic reasons.

Gmail and Calendar retain separate connection state, scopes and account identity. Re-read relevant current provider state before an effect or sensitive receipt disclosure. Review binds exact recipients/content/attachments or event fields/timezone/recurrence scope. Editing them invalidates prior approval. Preserve unrelated protected event fields and provider ETags/conditional writes. Scope upgrade is explicit; cancellation and partial grants do not break ordinary connection state. Uncertain send/event outcomes reconcile before another dispatch. A draft is not a sent message; a calendar preview is not a created event.

**Known storage blocker:** older public or retained file URLs may remain readable after application-level access revocation. Application permission checks alone do not prove those bytes are private. The legacy document inventory/binding/cutover/cleanup paths and `supabase/migrations/20261111080000_legacy_folder_binding_admission.sql` are affected; the recorded restricted migration/activation remains disabled/unapplied until qualified. This document does not authorize enabling it.

Inventory actual historical object URLs, canonical source bindings and public consumers. Prove current private access, copied URL denial after revocation, cache/CDN behavior, published-asset withdrawal and preserved original bytes using the supported storage mechanism. Remove only the affected unqualified source paths from retrieval/publication; unrelated safe chat and file generation need not wait. Never claim a signed URL, hidden UI or successful API denial revoked an independently public object. Do not delete source bytes as a shortcut to migration or claim old public copies can be recalled.

### A10. Verified implementation map

Paths below are relative to the integration checkout in Appendix B. Directory groupings identify existing source owners, not permission to modify every file. Inspect the named function/current schema for the selected operation; Appendix B controls exact active reservations.

| Capability | Existing code and canonical storage | Adaptation / evidence boundary |
| --- | --- | --- |
| Managed runtime boundary | `src/features/workspace-ai/server/research-provider.ts`, `research-provider-request.ts`, `research-run.ts`; existing chat/run accounting | Replace generic Responses iteration/request packing. Retain admission, current authorization, provenance and settlement. Retire generic composer-context budgeting/compaction only after new consumers are mapped. |
| Saved chat and drafts | `src/features/workspace-ai/server/research-conversation.ts`, `conversation-history.ts`, `conversation-target.ts`; `lib/conversation-messages.ts`; existing `workspace_research_chats` and run/draft records | Rebind provider IDs/events; retain private history, deletion, CAS, attempt identity and recovery. Existing draft schema is not a mandatory format for ordinary answers. |
| Chat UI | `src/features/workspace-ai/components/chat-sidebar.tsx`, `workspace-research.tsx`, `research-presentation.tsx`, `research-draft-editor.tsx`; existing composer/stream hooks | Reuse UI and transport boundaries; render questionnaire, tool status, files and JSON UI without a second model runner. |
| Registrations / canvas | `src/features/workspace-particles/lib/particle-registry.ts`, `particle-capability-contract.ts`, `particle-command.ts`, `particle-placement.ts`; `hooks/use-research-placement.ts`; `src/lib/organization/particle-board-read.ts` | Reuse stable source bindings and current canvas projection/writer; add supported result placements. `research-presentation.tsx` is not a slide-deck engine. |
| Independent form | `src/features/organization-forms/lib/form-source.ts`, `form-schema.ts`; `server/source-service.ts`, `actions.ts`, `intake-service.ts`, `intake-route.ts`, `recovery-service.ts`; source editor/entry components; `organization_forms` and existing versions/responses/grants | `runFormSource` → `organization_form_source_command`; typed denied/conflict/unknown results. Read private version binding through authorized RPC, not direct version-table SELECT. |
| AI form apply | `src/features/workspace-ai/server/research-application.ts`, `research-form-edit-context.ts`; draft/checkpoint/source-application libraries and actions | `applyResearchForm` consumes v5 draft/attempt/current source policy and calls canonical form writer. Keep this domain contract; adapt managed invocation rather than rewriting persistence. |
| Documents / notes | `src/features/document-editing/server/version-service.ts`, `version-staging.ts`, `version-reader.ts`, `file-cleanup.ts`; `src/lib/download-file.ts`; `src/features/workspace-ai/server/document-application.ts`; `src/actions/roadmap.ts`; existing note editor/API | Keep files/versions, Tiptap/Yjs and `saveRoadmapSectionAction`. Extract graph-owned notes only for demonstrated lifecycle coupling. Preserve range edits, manual revisions and upload recovery. |
| Tables / Sheets | `src/features/workspace-data-views/lib/schema.ts`, `import.ts`; `server/actions.ts`, `table-analysis.ts`, `existing-source.ts`, `sheet-source.ts`, `sheet-analysis.ts`, `sheet-composition.ts`, `response-source.ts`; `organization_data_tables`, rows/views | Expose current readers and exact calculations as tools. Extend only missing qualified writers/exports; form corrections retain form authority. |
| Knowledge / Memory | Existing workspace-ai knowledge readers, document extraction/retrieval and `server/personal-memory.ts` (`readPersonalMemory`, `readOrganizationMemory`, current-access checks) | Reuse source envelopes, scoped retrieval and persistence. Finish missing embedding/runtime adapters; no automatic chat-memory pipeline. |
| Gmail | `src/features/google-mail/server/service.ts`, `store.ts`, `google-api.ts`, `oauth.ts`, `actions.ts`; `google_mail_command` | Retain private draft and reviewed-command domain, provider identity and unknown-effect recovery. AI integration uses its facade. |
| Calendar | `src/features/google-calendar/server/live-reader.ts`, `read-contract.ts`, `reviewed-events.ts`, `reviewed-store.ts`, `oauth.ts`; existing dialog/workbench | Expose fresh reads and exact reviewed mutations; preserve ETag, timezone, recurrence and recovered-result disclosure checks. |
| Funding / finance | `src/features/workspace-finance/server/opportunity-application.ts`, `records.ts`, `report-export.ts`; `lib/grants-gov-detail.ts`, `opportunity-application.ts`; existing panel/report editors | Reuse opportunity/application content and authoritative records. Add managed research/budget/narrative assistance, not another finance ledger. |
| Sharing | `src/features/workspace-sharing/server/page-form-publication.ts`, `page-context.ts`, `page-service.ts` and existing public reader | Keep snapshots/publication identity and authorized source projection; complete scoped invitations and direct-asset revocation. |
| Legacy private files | `src/lib/organization/legacy-document-bindings.ts`, `legacy-document-cutover.ts`, `legacy-document-inventory.ts`, `legacy-document-upload-stage.ts`, `legacy-document-cleanup.ts` | Preserve security blockers, bytes and evidence; qualify URL/cache revocation before affected activation. |

Do not delete `research-provider.ts` or `research-run.ts` wholesale: runtime duplication and valuable product safeguards currently coexist. First move those safeguards to the narrow application boundary, connect the managed path, prove parity for the affected operation, then remove unused custom-loop code and imports. No permanent dual-run fallback and no runtime-wide rewrite of working product modules.

## Appendix B. Current handoff

<a id="parallel-ownership-and-execution--november12"></a>
<a id="ar5-execution-checkpoint--november13-restart"></a>
<a id="architecture-revision--november13"></a>

### B0. Managed-agent execution checkpoint — November14

**Current integration — November15:** Standalone organization notes now support Documents → New Note → rich-text save → close → reopen without a canvas or paid-file entitlement. Source identity, current authority, CAS and retained operation receipts are enforced; a lost create reply followed by another edit recovers the same note through a typed original-creation identity and a fresh authorized read. Save conflicts never overwrite later edits. Confirmed access loss clears retained editor content and stops queued writes; transient failures preserve drafts. Unsupported new-source placement/drag/delete stay unavailable, and legacy notes/pages remain unchanged. Scoped coach/support access remains legacy-only for this new source domain; no widened platform-admin shortcut.

Code integrated through `079a5299`: P01 backend `cc6d06c2`→`40174c7c`, owner correction `6b3a6ad6`→`6b1b12f2`, legacy fixture `011c881a`→`ef9987a6`, create recovery `c7983359`→`3ccd28a7`; P03 discriminator `2fc880dd`→`3079c0a4` and consumer `6f728a13`→`9f04bc10`. P01's44 native assertions and nine applicable role/race checks, P03's seven controlled browser cases, and all13 backend/15 consumer/146 native source hashes were independently matched. One combined10-suite group passed324 tests/three deliberate live opt-in skips in29.31s. Full-app plus affected acceptance/browser TypeScript passed;826-entry manifest passes. Eight baseline boundary/structure failures remain byte-identical and are not waived. No hosted/authenticated app-to-DB browser/deployment claim. Exact proof and commands: existing integration receipt `#nov15Integration`.

**Diagnostic result — November15:** ONE approved invocation returned HTTP400 `unknown_parameter`, request ID `req_3240e436cb204de4853264a3bb4e1805`, no session ID. No metadata GET/cancel/function/history/delete or retry followed. Safe journal retains status/code/request ID, not raw message/parameter, so the offending field is not yet identified. P01 applied only reviewed RPCad730 and independently closed policy OFF/authNULL/wallet disabled; original444 whole-row hash21964 is unchanged, both unresolved liability rows retained, aggregate exposure NULL and zero financial rows. New18534 remains reconciling/unconfirmed; HTTP400 is not claimed as authoritative zero-cost settlement. Journal SHAba67a779 and independent closure SHAb54aaa83 are pinned in the integration receipt. M1a session/function/continuation proof remains incomplete. Approval is consumed; P02 now performs read-only saved-request/pinned-SDK/current-official-schema diagnosis, with no new call or source/config mutation allocated.

**Approved diagnostic execution — November15:** Caleb explicitly approved the reviewed one-shot proposal: “great. keep going. approved.” P02 owns ONE invocation for candidate `18534ba0-6020-4981-bb82-9cdabcd3478f`, authorization `p10-sol-create-diagnostic-20261115`, same project/Sol/synthetic payload. Ceiling: one initial inference, up to two metadata GETs and one cancellation, four HTTP requests, retries0,15s/request, six-minute authorization window; no follow-up inputs/functions/history/delete.100-cent threshold is not a hard cap; prior444 liability and possible concurrent provider work remain unknown. Same retained-US synthetic-only exception; account/processing controls are not thereby qualified. P01 owns only the reviewed original isolated-fixture RPC306f→ad730 forward apply, freshness/guard verification, exact deadline/consent coordination, narrow activation and independent OFF/authNULL/wallet-disabled closure/readback. Original444 whole-row and all financial/history evidence must survive. P02 waits for P01 readiness, never blindly retries, and retains review/prepare files beside separately bound execution artifacts. No account changes, shared/production DB, remote Git or deployment authorized. Outcome recorded above; this authorization is consumed.

**Retained preapproval evidence:** Diagnostic preflight completed through `dcfef4d2` (P02 `79dce440`), initially default OFF. P09 passed30 native assertions and concurrent one-start/two-ticket/one-cancel limits. The actual operator/private parameterized READ COMMITTED bridge/new SQL/official SDK seam passed offline with exactly four intercepted requests: one create, two metadata reads, one cancel; P01 independently confirmed old-row/wallet preservation, aggregate unknown exposure and OFF closure. One fresh read of the original namespace confirmed run444 still unresolved, policy OFF/authNULL/wallet disabled, candidate absent and original RPC306f520 unchanged. New actual bridge/custody pins cd872a/977152 are distinct from preserved original4f29; future RPCad730 remains unapplied. Final mode-pair rejection tests and concrete prepare pass (36 operator cases plus one prepared-only invocation); no actual DB/credential/provider IO occurred during prepare. Configuration SHA256 `2cccfd7e96d2f85c1d39d4aa7e258948055ac55d19a6044ce054bd3cb285da00`; review packet `1f7d79a460e26d48ebdafc39c05ca82ae1f62f6b66b210a367391800f2d50888`. One new Sol initial inference/up to two metadata GETs/one cancellation, retries0/15s each,100-cent threshold with unknown maximum expense and concurrent old liability requires separate explicit approval. No history/function/delete dispatch; no qualification/settlement claim. Prior SQL parse/fixture failures and original unknown liability are retained. Optional note placement assessment is complete; implementation is deferred pending backend placement/access contracts. All lane reservations remain held; no new work invented. Final full-app/affected types passed on `dcfef4d2`; one AST Graphify refresh passed (33,790 nodes/111,395 edges; 39 affected source hashes current). Semantic document coverage is not claimed refreshed. All allocated jobs completed. Reused native/browser/combined evidence; reran only the changed operator/config and final compiler, avoiding a second broad regression group.

**RESUMED at Caleb’s request — November15:** P01/P03 resume the exact reserved standalone-note interaction from preserved tips/dirty files below. P03 additionally owns whole-file `tests/browser/workspace-ai/vite.config.ts` solely for the narrow authenticated-action fixture stubs; no package change. P02 completed local-only saved-payload/SDK review and now prepares the narrowly allocated diagnostic below; no credential access, provider call or database mutation. P09 completed the read-only admission review and now prepares the exact diagnostic exception below; no real authorization activation. Prior unknown provider liability and separate authorization gates remain unchanged. Other lanes retain reservations without new work.

**Diagnostic preparation allocation — November15 (execution NOT authorized):** P02's offline SDK7.56.0 interception found exactly one POST `/v1/agents/sessions`; serialized862-byte request hash matches the saved approval, and a synthetic200 preserves IDs. No deterministic local construction defect was found. This does not establish original provider rejection/eligibility or resolve lost error metadata. P02 now exclusively owns `src/features/workspace-ai/server/managed-evaluation-operator.ts`, `src/features/workspace-ai/server/managed-session.ts`, `src/features/workspace-ai/server/managed-boundary.ts`, `tests/acceptance/workspace-managed-evaluation-operator.test.ts`, and `tests/acceptance/workspace-managed-session.test.ts` for a separately approved diagnostic mode and guarded metadata-only session read. No package, qualification observer, history or unrelated runtime changes. Default OFF/prepare; historical full-M1a approval must be rejected for this purpose. Exact proposed ceiling: one unchanged synthetic session-create POST (starts ONE initial model inference), at most two metadata-only session GETs and one cancellation for its confirmed saved ID, retries0/15s per call. No additional input, function dispatch, items/history/turn-list read or delete. Null ID stops immediately; unknown remains unknown.100-cent threshold is not a hard cap, maximum exposure remains unknown and work may outlive timeout. P09 must establish how fresh explicit authorization can coexist with the original reconciling run without erasing liability or bypassing ordinary gates. Prepare and verify the complete proposal before requesting the missing user approval; no execution/activation is allocated.

**P09 diagnostic dependency — November15:** Existing accounting correctly denies a second run while the first has unresolved exposure. Allocate only `src/features/ai-credits/managed-types.ts`, `src/features/ai-credits/server/managed-accounting.ts`, `src/features/ai-credits/server/accounting.ts`, `tests/acceptance/ai-managed-exposure.test.ts`, new `supabase/migrations/20261115090000_workspace_ai_create_diagnostic.sql`, and new `supabase/tests/workspace-ai-create-diagnostic.test.sql`. The forward migration replaces only the existing managed RPC; ordinary exposure helpers/closure wrappers remain unchanged. Extend trusted exception authorization with explicit create-only diagnostic purpose, exact retained run/auth/config bindings and acceptance of concurrent unknown exposure. Under the same policy lock, permit only this named predecessor; deny other unresolved rows, second diagnostics and chains. Preserve predecessor bytes/highwater and aggregate NULL exposure. Enforce one initial start, two durable rootless `session_metadata` retrieval tickets and one cancellation; no continuation/function/root-usage promotion. Lost responses consume their slots. P09 commits the pure contract before P02 consumes it. P01 queues fresh isolated `workspace_sharing_fixture_p09_create_diagnostic_20261115`, marker `p09-create-diagnostic-20261115`, after note native proof and only against committed fixture/RPC pins. Synthetic retained-run replica only; actual M1a namespace/liability remains untouched. Preparation/native verification is authorized; new actual run identity/activation/provider execution requires separate exact user approval.

**Historical pause checkpoint — November14:** The explicit pause ended with Caleb’s November15 resume; the following recovery evidence is preserved. Integration code `ef4e8216` includes reviewed pure note contract `613ada17`; that contract is preparation, not a working standalone note. Last completed product slice and its176-test/full-app-type proof remain scoped to `fb2e9593`. P01 paused at `613ada17`, preserving only its original three untracked form-admission SQL files; no note database/backend was created. P03 paused at `41381d54` (pure contract consumed), preserving modified `src/features/workspace-particles/lib/particle-notes.ts` and untracked `tests/acceptance/organization-note-client.test.ts`; two discriminator-schema tests passed, but consumer/backend/UI is not implemented or verified. Both workers report no running jobs; browser3187 is free. Final contract AST refresh completed (33,707 nodes/111,169 edges); contract hash matches. No validation job remains. Existing private receipts contain exact recovery. At pause, Vite fixture-config expansion was unallocated; the November15 amendment above now authorizes that exact file. All reservations and preserved databases/private files remain intact.

**Progress estimate at pause:** roughly40–50% of the full current PRD accomplished, including reusable prior product work. This is engineering judgment based on breadth of working native tools, security/persistence/accounting foundations and local proof, weighted down for the unqualified core managed experience; it is not a measured requirement count, elapsed-time forecast or release-readiness percentage. Existing forms/tables/editors/connectors/finance/canvas provide substantial implementation. Actual managed M1a remains unqualified; M1b–M1d conversation/questions/grounded research/generated-file journey, remaining source independence/Memory/Decisions/funding/sharing completeness and hosted/live release acceptance remain open. On resume, recover the same note allocations and resolve the provider outcome through a concrete separately authorized next step; do not replay the prior approval.

**Current authorization and provider outcome — November14:** Caleb approved one synthetic Sol session/max3turns/100-cent threshold with unknown possible overrun, retained US processing under unverified controls and cleanup only its exact confirmed-stopped session. The initial local invocation failed before reserve/dispatch because the private bridge used REPEATABLE READ; the unchanged closure guard requires READ COMMITTED. P01 corrected one line and proved actual parameterized reserve/read with rollback; P02 `a691ce69`→`b84723e6` repins bridge SHA256 `4f29fd23a937c77bf918dbd33d78ef0ba7b7e334dbc6b3cfecb71c002345db1c`. Original failure receipt/log/history remain preserved.

The corrected invocation used the same authorization/run/request identity and a new exclusive receipt linked to the zero-effect failure. It committed ONE start claim at2026-11-14T21:55:23.569228Z, then recorded transport UNKNOWN with no session/request ID. The SDK exception metadata was lost; provider acceptance, continuing work and cost are unknown. Independent P01 closure retained one reconciling run, maximum/exposure/estimate NULL, memberCharge0/chargedNULL/settledNULL, zero lots/entries/credit reservations; policy OFF/authorization NULL/wallet OFF. No retry, new identity, liability release or guessed cleanup is authorized. M1a remains unqualified; M1b managed activation remains gated. P02 `d352b1b5`→`a2590cd1` now preserves bounded status/request ID/error code for future failures; it cannot reconstruct the lost exception. One explicitly reviewed project-bound sessions-list GET returned HTTP200/zero sessions/has_more=false (receipt SHA256 `78bc5710f7a7b9188ee93ef5f0adae58db3f2348aa04ebb24c4a7b049eeef752`); Caleb independently reported “no sessions yet” in Agents logs. Empty current inventory is not proof of prior nonacceptance or zero expense. No further provider read, inference or cleanup is allocated. Current receipt: integration `.tmp/mvp-integration-20261112/managed-integration-verification.json#solEvaluation`; P01 corrected closure SHA256 `25b997ea8a523c62cee97dbda51856a0c0ceccfc02b03a9bc84c838bcc9e901e`.

**Independent product slice — November14:** Caleb requested useful PRD work during provider qualification. P03 owns same-tab reload recovery for user-authored composer prose only: fresh authorized history before display, actor/org/conversation isolation, denial/deletion cleanup and stale-event protection; no source labels/content/context identifiers persisted. P08 owns complete-within-existing-bounds finance export, explicit no-file409 on omission, no drawer change. P04 owns formula-safe CSV of saved authorized native table views, complete rows/visible columns/typed sort, explicit size failure and no Sheets fallback. These are offline/domain preparation, not M1b provider activation. Only the narrowly allocated native-export forward function/type was added; no new store/provider/paid route or replacement workers. Browser order: P03 → P04 → settled integration types/graph. P01 native table proof uses a separate isolated namespace after evaluation closure.

| Lane | Exact whole-file amendment for independent slice |
| --- | --- |
| P03 | `src/features/workspace-ai/components/workspace-new-plan.tsx`; new `src/features/workspace-ai/lib/conversation-composer-draft.ts`; `tests/browser/workspace-ai/conversation.spec.ts`; new `tests/acceptance/workspace-conversation-composer-draft.test.ts`. Additional exact logout lifecycle files: `src/components/nav-user.tsx`, `src/components/public/public-map-index/dock-viewer.tsx`, `src/components/account-settings/account-settings-dialog-state.ts`, `src/components/auth/login-form.tsx`, `src/features/workspace-ai/index.ts`. Namespace-only direct purge at successful logout/deletion or confirmed signed-out login; no general auth rewrite. Existing authorized history state reused; no hook/server persistence extension. |
| P08 | `src/features/workspace-finance/server/records.ts`, `engagement-events.ts`, `report-export.ts`, new `report-completeness.ts` (same server directory); `tests/acceptance/workspace-finance-report-server.test.ts`, `workspace-finance-report-route.test.ts`. Same-query authorized counts for five capped sources; missing counts/read failures remain errors. |
| P04 | `src/features/workspace-data-views/source-actions.ts`; new `src/features/workspace-data-views/lib/table-csv.ts`, `src/features/workspace-data-views/server/table-export.ts`; new `tests/acceptance/workspace-table-export.test.ts`; `tests/acceptance/workspace-data-views-browser.test.ts`. Additionally `src/features/workspace-data-views/components/workspace-data-views-panel.tsx`: P03 explicitly released November14 for existing-header download. P02 released `server/table-analysis.ts` and its test, but both remain untouched because export consumes its own named gate with no Sheets fallback. |

**Current independent integration — code `fb2e9593`:** P08 `248579fb`→`70200860` completes truthful bounded finance CSV/PDF export;49 focused cases passed, six source hashes match, cross-table snapshot consistency not claimed. P03 `c7a96711`→`1ee9f4e4` completes same-tab user-prose recovery for existing authorized private conversations and logout cleanup;16 unit/auth cases, seven controlled browser cases, scoped types/lint and all nine source hashes pass. New unsent chats and cross-device/pending-provider-turn durability remain outside this slice. P04 serializer `403e9602`→`58b9c887`, gate/type `69131b1a`→`48bbfc6f`, native tests `d64d0194`→`39af1e92`, and connected download `6bff0b95`→`fb2e9593` compose usable owner/admin-only native saved-view CSV.53 service/serializer cases,10 controlled browser cases and independent30-row file parse pass; P01 proves32 actual-role plus six race cases in a fresh isolated namespace. All144 native fixture/source hashes plus test and five consumer hashes match integration. Existing analysis/Sheets behavior remains unchanged.

**Current combined verification:** Node22 standard-config10-suite group passed176 tests/one intentional paid opt-in skip in11.74s; full application plus affected-test TypeScript passed. Acceptance manifest824 passes after repository-generated classification of the finance server and native export tests. P03/P04 browser proof was reused without replay; native role/race evidence remains separately scoped. One boundary and seven structure guard failures are unchanged baseline files, independently hash-checked; none is waived or called passed. No hosted CI, full authenticated app/DB browser, visual-baseline release or deployment proof is claimed. Final AST refresh passed:33,689 nodes/111,151 edges/1,164 communities. All28 included affected source hashes match; the29th (`src/components/public/public-map-index/dock-viewer.tsx`) is excluded by existing `.graphifyignore public/`, and its committed blob was independently verified. No semantic refresh or coverage for that excluded subtree is claimed. Exact commands/results/log hashes are in existing integration receipt `#independentSlice.combinedVerification`.

**Native CSV authority dependency:** Caleb selected organization owners/admins only; staff, viewers and unrelated platform-admin shortcuts do not grant export. P01 exclusively owns `supabase/migrations/20261114220000_workspace_table_export.sql`, `supabase/tests/workspace-table-export.test.sql`, `supabase/tests/workspace-table-export-fixture.sql`, and the corresponding declaration in `src/lib/supabase/schema/workspace-functions.ts`. Named authenticated `export_workspace_table_snapshot(p_org,p_view,p_table,p_view_revision)` returns the existing coherent bounded native snapshot after current owner/admin, closure, source and revision checks. No general grant model or second visibility RPC. Native proof uses fresh isolated namespace `workspace_sharing_fixture_p01_table_export_20261114`, marker `p01-table-export-20261114`; preserve M1a and all prior DB histories/global roles. Contract, actual-role/race proof and P04 consumer are now integrated; preserve this namespace and all existing history.

**Completed future-failure diagnostics / protected ownership:** P02 owns only workspace-ai `server/managed-session.ts`, `server/managed-evaluation-operator.ts` and acceptance `workspace-managed-session.test.ts`, `workspace-managed-evaluation-operator.test.ts` to retain bounded HTTP status/request ID/machine code. No raw error/body/headers/prompts/credentials, payload changes, retry or settlement. Current uncertainty cannot be retrospectively resolved by this patch.

P10 reviewed exact private one-test draft SHA256 `8b1d89b9c4f9b371c5d5f9ab65b42ce644604bf32c78b30fcab59e75b74c498a` and request hash `125903867dc0193b3d8cae63df593e0b469b67f978aea474c57359674c2556b8`. This historical approval was used for the recorded attempt; it is not another activation instruction. Required local fixture prerequisite is one zero-funded synthetic-org wallet, disabled again at closure; no customer wallet, grants or purchased credits. Approval booleans mean permission to attempt the accepted synthetic exception, not proven account processing controls or managed eligibility.

**Sol preparation baseline — November14 (retained):** Caleb selected `gpt-6.1-sol`; preparation is complete at `b891a7ad`. P09 `86d6a1ad`→`76d75786` pins reserve/ongoing admission to Sol; P02 `00c726ed`→`b891a7ad` pins model, tariff, request and private custody. Old Astra request hashes fail before database/credential access. Prior Astra configuration is superseded; its evidence remains historical and reusable where unaffected. Same fixed synthetic sequence, low reasoning/default service tier/no environment,100-cent threshold and unknown maximum. No runtime/package/model-routing expansion. All allocations are complete/frozen; reservations remain protected. At that preparation checkpoint paid approval was absent; the later approval/unknown outcome above supersedes that state.

**Sol preparation verification (retained):** Node22 seven-suite group passed199 tests/3 intentional native-paid opt-in skips in4.48s; affected TypeScript passed, with unchanged full-application proof reused from `18b0055e`. Actual private prepare entry passed1 test in718ms (16 nonselected), with no database/credential/provider calls. Unchanged822-entry manifest proof retained. AST-only refresh:33,612 nodes/110,947 edges/1,113 communities; all10 affected source hashes match. P10 independently verified P02 five source/11 evidence hashes and P01 three private artifact hashes. P09 focused91 cases and P02 focused52 cases/types/lint retained. Exact commands/log hashes/scopes: existing integration receipt `.tmp/mvp-integration-20261112/managed-integration-verification.json#solRepin`. All allocated jobs finished; no hosted CI, release or actual managed execution claimed.

**Sol pre-execution native custody (retained):** P01 updated only the source-extracted managed RPC in the existing clean evaluation namespace, preserving all old race histories. Current RPC MD5 `306f520cbb8ad1be1ec8b43eeee6eedb`; actual-service Sol admission/continuation and stale-Astra/missing-or-drifted tariff rejection passed. Final independent readback: access allowed, policy OFF, authorization NULL, zero runs/wallets/lots/entries/reservations. Guard/exposure/closure wrapper unchanged; prior locking/race proof reused. Existing P01 `.tmp/p01-form/evaluation-sol-repin.json` records final source hashes and10 retained rollback counters plus stale-tariff savepoint checks. Ten offline bridge checks and read-only target assertion passed. Six synthetic identity rows and all private histories remain preserved.

**Milestone/state:** M1a provider qualification is blocked by the unresolved start outcome; further inference remains closed. Independent draft recovery, finance completeness and native CSV are integrated/local verified through `fb2e9593`, with release gates above still open. P10 `01a1daf7-b83a-7f70-8735-128d6bfbd642` owns the sole checkpoint/mirrors/manifests/integration; prior coordinator explicitly released. P01/P03 now own the next bounded M2 interaction: Documents → New Note → save → close → reopen without a canvas. Existing canvas removal hides legacy notes while retaining library access; no general removal-loss bug is claimed. File documents already retain their independent store. The exact allocation below replaces the read-only assessment; it does not activate managed generation. Other slice source allocations are frozen with reservations retained.

**Completed standalone-note allocation — November15 (reservations retained):** Reuse Documents, ParticleNoteDocumentDialog and NotesRichEditor. New `organization_note` source identity is organization/source ID, rich content plus sanitized HTML, opaque CAS revision and operation-bound receipt. Create/read/list/save require fresh existing organization-document authority and closure checks, including replay; no graph prerequisite. Preserve legacy notes, published-page grants and independent file documents; no migration/rebinding of existing notes. New-source Add/drag/Delete remain unavailable until their source-aware contracts are allocated; null-body writes must never fall through to legacy graph removal.

| Owner | Exact whole-file reservation |
| --- | --- |
| P01 | `supabase/migrations/20261114230000_independent_note_sources.sql`; `supabase/tests/independent-note-sources-fixture.sql`; `supabase/tests/independent-note-sources.test.sql`; `src/lib/supabase/schema/tables/organization_notes.ts`; `src/lib/supabase/schema/tables/index.ts`; `src/lib/supabase/schema/workspace-functions.ts`; `src/features/workspace-particles/lib/note-source.ts`; `src/features/workspace-particles/server/note-source-service.ts`; `src/features/workspace-particles/note-source-actions.ts`; `src/features/workspace-particles/server/note-route.ts`; `tests/acceptance/workspace-note-source.test.ts`. |
| P03 | `src/components/organization/org-profile-card/tabs/documents-tab.tsx`; `src/components/organization/org-profile-card/tabs/documents-tab/components/documents-toolbar-types.ts`; `src/components/organization/org-profile-card/tabs/documents-tab/components/documents-toolbar.tsx`; `src/components/organization/org-profile-card/tabs/documents-tab/components/documents-new-menu.tsx`; `src/components/organization/org-profile-card/tabs/documents-tab/components/documents-particle-reference.ts`; `src/features/workspace-particles/lib/particle-notes.ts`; `src/features/workspace-particles/lib/note-editor-client.ts`; `src/features/workspace-particles/components/notes-editor.tsx`; `src/features/workspace-particles/client.ts`; `src/features/workspace-particles/hooks/use-note-editor.ts`; `tests/acceptance/organization-note-client.test.ts`; `tests/browser/workspace-ai/organization-note.html`; `tests/browser/workspace-ai/organization-note-fixture.tsx`; `tests/browser/workspace-ai/organization-note.spec.ts`. |

P01 commits the pure source contract first; P03 pins it and commits the directory discriminator before P01 integrates that dependency. Consumers pin committed backend contracts only. Integration baseline `fb2e9593`; preserve lane commits/private files. No package/SDK change. P01 alone may create fresh isolated `workspace_sharing_fixture_p01_note_sources_20261114`, marker `p01-note-sources-20261114`, in its existing private cluster; preserve every prior namespace/global role. Actual-role proof covers cross-org/revoked/closure/replay/stale CAS and no graph; race proof covers authority changes. P03 also owns narrowly typed confirmed-access-loss cleanup and stale-read/queued-write fencing for organization_note in the existing editor hook; transient failures preserve drafts and legacy paths remain unchanged. P03 owns browser3187 for create/save/reload, rich content, conflict/unknown/revocation and keyboard/mobile checks. Release browser before final integration types and one AST graph refresh; no duplicate worker refreshes. Existing unaffected proofs are reused. These allocations deliver manual creation only; full note lifecycle, AI binding and optional placement remain later PRD work.

**Exact completion amendments:** P01 additionally owns `supabase/migrations/20261115100000_workspace_note_owner_access.sql`, `supabase/migrations/20261115103000_workspace_note_create_replay.sql` and `tests/acceptance/workspace-particle-notes.test.ts`. Both guarded forward corrections preserve applied migrations. Existing source/service/actions/test reservations cover strict create-conflict identity recovery; successful source/receipt revisions remain equal. P03 additionally owns `tests/browser/workspace-ai/vite.config.ts` for the narrow fixture stubs. These changes are integrated; no further note edits unless a concrete regression appears.

**Diagnostic preflight custody (allocation completed locally; execution remains gated):** P01 owns fresh isolated `workspace_sharing_fixture_p02_create_diagnostic_20261115`, marker `p02-create-diagnostic-20261115`, after P09 proof closure. P02 runs the actual operator against guarded parameterized READ COMMITTED bridge/P09 RPC with literal mock credentials and official-SDK HTTP intercepted; no real network. Preserve all prior namespaces. P01 then closes this fixture and independently reads back caps/old-row preservation/OFF state. One subsequent strictly read-only check of the original M1a namespace may verify run444 identity/state, exposure backlog, policy/wallet OFF and installed RPC; no mutation. Prepare a NEW private actual-diagnostic bridge/custody profile for candidate `18534ba0-6020-4981-bb82-9cdabcd3478f` with the required rootless metadata DTO and cancellation transport correlation, leaving original4f29 immutable. P02's allocated operator/test may pin its exact mode-specific hash. Actual RPC update, authorization activation, candidate insertion and provider dispatch remain closed until separate user approval of the concrete final packet.

**Preserved starting baseline:** integration `58ec52df5c90e9f5516786c4d0dca5a1f0d2814a`, `chore/mvp-integration-20261112`, no upstream. Root preservation `f0ba564f` was clean; Particle preservation `d8dd0051` has coordination docs/history and two private untracked paths. B2 worker tips/dirty status were rechecked and match the snapshot. Preserve all ignored files, receipts, private data and old lanes; no reset/recreation. New worker commits must consume pinned dependencies, never another worker's uncommitted files.

**Handoff/resources:** P01 predecessor explicitly released; successor `01a1db0d-7f76-7823-a4c3-54afb5efcdf7` resumes the existing P01 lane and owns its preserved private cluster custody, with two explicitly allocated disposable local namespaces for managed accounting/adapter proof; preserved source and P04 history remain untouched. P01–P09 predecessors explicitly released to the registered successors below; only exact allocated outcomes are active. Other old files remain protected by their owner; release does not authorize a new build queue. P03 released browser3187; P02 released the isolated native database slot after proof. P10 final types and one Graphify refresh finished. No allocated runtime/heavy job remains. Preserve PostgreSQL PID2270, both managed fixture namespaces, source/P04 data and the unrelated cluster.

**Corrected evidence:** previous combined TypeScript run finished with 144 diagnostics: 132 in tests, 10 Calendar, 2 organization-forms. Existing `.tmp/mvp-integration-20261112/ar5-combined-types.log` and source revision58ec52df establish failure, not a pass; stale receipt status `running` is superseded. Do not restart the broad check merely to recount failures. Prior P01 actual-role engine result reports34 checks, SHA256 `2e3240a223f4d15a9c874826dbc5b1843275aa247ad48b7880188047be488f6e`; source/receipt review remains scoped to the next affected boundary. P02 `603d4ff2` remains unintegrated custom-runtime work; P03 `2694a844` was reviewed and integrated as `d090c793`.

**Historical preservation:** the complete pre-adoption PRD (551,083 bytes, SHA256 `08a66f1d06f60a9c21fedffbc845c5bdfb9a8ffc2e4b5fc80a95417fe64203d9`) is preserved byte-for-byte across [snapshot part1](2026-11-14-prd-superseded-execution-01.md) and [part2](2026-11-14-prd-superseded-execution-02.md), after each `ORIGINAL BODY START` marker. Existing historical snapshot bodies are unchanged; the archive index disposition is explicitly marked historical. These archives, earlier runlogs and old packet Next instructions are provenance only, not a competing custom-runtime/form-first build queue. Sections1–4,11–15 and Appendix A govern the current build. Preimages and hashes: integration `.tmp/mvp-integration-20261112/managed-adoption-20261114/preimages.json`.

#### Exact next allocations and dependency order

Each path is whole-file ownership. The B3 historical list remains protected; additions below do not silently release it. User-started successor chats confirm registration and predecessor handoff before using an existing lane. No new task is invented for a lane whose useful next step is gated.

| Lane | Next observable outcome | Exact additional allocation / boundary |
| --- | --- | --- |
| P01 | Synthetic-only data/config/current-access guard and documented permitted-data matrix | `src/features/workspace-ai/server/managed-data-boundary.ts`; `tests/acceptance/workspace-managed-data-boundary.test.ts`. Existing private receipt `.tmp/p01-form/managed-data-preflight.json`. Publish minimal guard exports/fixtures as a coherent commit; P02 reviews/pins before consumption. Three untracked SQL files remain preserved/read-only for this slice. |
| P02 | Official SDK compatibility/account preflight and thin M1a session/function/retrieval/cancel adapter | Reserve new `src/features/workspace-ai/managed-types.ts`, `src/features/workspace-ai/server/managed-session.ts`, `src/features/workspace-ai/server/managed-evaluation.ts`, `tests/acceptance/workspace-managed-session.test.ts`. Propose the smallest additional exact path only if needed. `package.json` and `pnpm-lock.yaml`: OpenAI SDK pin only, P05 explicitly released MIME reservation November14; preserve mailparser3.14.3 and @types/mailparser3.9.0 pins; no second agent runtime or unrelated dependency changes. Existing `server/provider.ts` remains unallocated. Publish provider event/call/usage contract before dependent integration. |
| P09 | Fail-closed evaluation admission/exposure and revisable-usage reconciliation through existing ledger identities | Reserve new `src/features/ai-credits/managed-types.ts`, `src/features/ai-credits/server/managed-accounting.ts`, `tests/acceptance/ai-managed-exposure.test.ts`, `tests/acceptance/ai-managed-usage.test.ts`. Existing `accounting.ts`, `server/accounting.ts`, `types.ts`, `lib/index.ts` allocated to P09 only for required managed accounting adapters after predecessor handoff. Additionally allocated `supabase/migrations/20261114190000_workspace_ai_managed_accounting.sql`, `supabase/tests/workspace-ai-managed-accounting.test.sql`, `src/lib/supabase/schema/ai-functions.ts` for transactional revisions in the existing run/reservation ledger. P01 coordinates isolated disposable namespace; no existing/shared database reset. No new parallel ledger. |
| P03 | Preserve/review pending canonical-binding commit; offline preparation for M1b transport/questionnaire only | Existing B3 reservation remains; no new UI file allocation until successor handoff and concrete dependency proposal. No questionnaire/deck/canvas requirement on M1a. |
| P04 | Preserve qualified native form lifecycle; identify only affected manual/source consumer gaps | Existing B3 files remain protected. No shared cluster write until scheduled; no broad form restart or Sheets intake dependency. |
| P05/P06 | Preserve connector fixes, receipts and private-only/reviewed-action boundaries | Existing B3 files remain protected. No real mailbox/calendar/provider activation; current-account eligibility and managed binding qualify separately. |
| P07/P08 | Preserve Decisions/funding work and expose exact dependency gaps when requested | No new M1a implementation allocation. Decisions/funding/artifacts do not gate harness proof. |
| P10 | Review committed contracts, register tests and integrate compatible local increments | `tests/acceptance/projects.json`, canonical PRD/mirrors, current log/index and existing integration receipts. Delegate source fixes to owners; no coordinator feature implementation. |

**Registered successors / amended exact outcomes (November14):**

| Lane | Current chat | Additional exact allocation |
| --- | --- | --- |
| P01 | `01a1db0d-7f76-7823-a4c3-54afb5efcdf7` | `src/lib/supabase/schema/tables/google_calendar_connections.ts`: correct declared OAuth intent columns to already committed SQL; separate commit, no migration. |
| P02 | `01a1db0e-29fd-7b50-a3f3-0841b8bd92ac` | SDK exact7.56.0; package/lock release confirmed; M1a files above. Final combined-type repair additionally reserves `src/features/workspace-ai/server/research-tool-message-compaction.ts` and `tests/acceptance/workspace-research-request-compaction.test.ts`: preserve invalid/missing call IDs unchanged under new SDK types, no custom-runtime expansion. Also `src/features/workspace-ai/server/research-provider.ts` and `tests/acceptance/workspace-research-provider.test.ts`: reject unsupported transcript/tool-declaration items and preserve supported content/usage under SDK7.56. Existing managed-boundary test receives explicit sanitized `NODE_ENV:test`. All committed and integrated; no further source scope active. |
| P03 | `01a1db10-3c64-7151-953f-3c2d53c22d66` | `src/features/workspace-ai/components/workspace-new-plan.tsx`, `tests/browser/workspace-ai/conversation.spec.ts`: reproduce/fix unsent private drafts lost on chat switch, React-session state only; reload remains unimplemented. Existing form-source contract reservation covers version-target entry mismatch with P04, separate commit. Nine controlled browser cases passed; browser3187 stopped and slot released. |
| P04 | `01a1db10-a6e8-7c43-988f-c392a2bfd75f` | `src/features/organization-forms/server/intake-service.ts`, `tests/acceptance/organization-form-intake.test.ts`: direct-input/result-identity/uncertainty gap, preserve retry semantics. |
| P05 | `01a1db11-3a85-7d82-9b6d-5cd2eb5900a6` | `src/features/google-mail/server/service.ts`, `tests/acceptance/google-mail.test.ts`, `src/features/google-mail/README.md`: post-RPC authority before sensitive disclosure, truthful accepted/sent effect state; no env/package edits. |
| P06 | `01a1db11-b670-7d70-b9a4-b64b0a877fcd` | `src/features/google-calendar/server/reviewed-contract.ts`, `tests/acceptance/google-calendar-reviewed-events.test.ts`, `tests/acceptance/google-calendar-live-reader.test.ts`: source union/mock typing with validation preserved. No speculative managed facade or Calendar-to-AI disclosure. |
| P07 | `01a1db12-2007-7d50-9da6-5e1ae60419cf` | `tests/acceptance/fixtures/research-routing-cases.ts`, `tests/acceptance/workspace-research-routing-evaluation.test.ts`:16 offline planning cases, existing harness, no Decisions adapter or provider qualification claim. |
| P08 | `01a1db12-705e-79f3-bd23-7e59f3095b4f` | Read-only existing funding/source gap assessment; no new implementation/fixtures allocated. |
| P09 | `01a1db12-e0ec-7c71-93b8-2aa9a3a9d4e8` | Managed exposure/usage and narrowly allocated forward ledger extension above. |

All worker graphs consolidate into one required integration refresh after live checks; no missing worker graph rebuild is scheduled. Final affected types follow settled SDK/contracts; workers run focused new-module checks. Existing branch tips are preserved; no unreviewed603d4ff2 custom-loop merge is implied.

**Change → evidence → checks:** P01 guard changes affect synthetic/access fixtures; P02 SDK/adapter changes affect official-type compilation and required-action/duplicate/retrieve/cancel translation; P09 accounting changes affect duplicate/concurrent admission, null→partial→revised/out-of-order usage, unknown expense retention and idempotent ledger deltas. Workers provide exact source/config/fixture hashes, commands/outcomes and limitations; P10 tests newly combined boundaries after contract pins. Reuse unaffected form/connector proof. Live/browser checks precede a single settled relevant type group and one graph update per cohesive code slice. Documentation adoption needs only archive/mirror/link/diff/size checks.

#### Section14.1 preflight and proposed evaluation

| Item | Current disposition / next owner evidence |
| --- | --- |
| Account/SDK/model | Official SDK7.56.0 integrated;7.57.0 rejected by existing24h supply-chain guard without bypass. Existing staging credential/project located privately; prior model `gpt-6-astra` lookup and `agents.list(limit=1)` both HTTP200; current Sol lookup also HTTP200, zero inference/mutations. This proves those read scopes, not session creation/inference entitlement, concurrency or retention controls. No new account/setup is currently indicated. Private P02 receipt records exact project/source/request IDs. |
| Processing | P01 synthetic-only guard and surface matrix locally verified. Documented Agents state persists until deletion, US-only and not ZDR eligible; effective account retention/MAM/sharing/trace settings remain unverified. Synthetic fixtures exclude customer/private/credential content. Calendar privacy notice bars Calendar-to-AI; Drive import is not implicit forwarding consent. These future routes remain separately gated. Matrix and official sources: existing P01 `.tmp/p01-form/managed-data-preflight.json`. |
| Exposure | Durable P09 atomic admission/dispatch/function/usage bookkeeping integrated `03582a1d`; actual-role and race fixtures passed. No additional paid dispatch is authorized; the recorded attempt retains unknown expense. Trusted policy authorization is now null. Proposed session threshold100USD cents is containment only: provider overshoot/continuing maximum remains unknown. Application1-evaluation/3-turn/3-function limits, deadlines and cancellation do not establish a hard provider cap. Section14.1 requires a named policy disposition before any paid dispatch. |
| Usage | P0940 focused cases and47 native assertions plus concurrent races/final transactional checks prove stable identities, ticket-before-fetch, replacement observations, delayed/out-of-order usage and retained high-water liability. Final installed body in fresh P02 namespace matches committed migration; P01 independently reviewed. No customer lots/charges; no actual provider usage yet. P02 concrete bridge/staged native proof integrated `e648d508`, independently read back by P01; final integration types passed. |
| Expansion | M1b activation waits actual M1a session/function/continuation/retrieval/cancel/access proof; each M1c/M1d data/tool route receives its own qualification. Offline preparation alone does not open these gates. |

**Approved test sequence (historical; attempt now UNKNOWN, no further dispatch):** (0) read-only account/config inspection; verify P01 boundary and atomically consume the exact trusted P09 one-use test exception (ordinary paid routes still require proven exposure); (1) create one no-sandbox synthetic session with only the fixed allowlisted synthetic probe; (2) submit one fixed synthetic prompt, retrieve its outstanding required action, check current actor/org/conversation/config and submit the correlated typed function result exactly once; (3) submit one same-session follow-up and verify continuity; (4) after observing follow-up completion, disconnect transport and reattach/retrieve that saved session/root/history without restarting input; this qualifies completed-turn history recovery only, not active-stream replay; (5) admit at most one further synthetic cancellation turn, request documented cancellation and retrieve status/usage through a finite observation window; (6) exercise app-access denial without a provider inference call or retained-content disclosure; (7) reconcile per-turn usage, retain uncertain exposure and exercise documented disposable session deletion if separately authorized. Three admitted inference turns maximum, one evaluation, one concurrent session; application-function completion is part of its existing turn. SDK retries must be disabled for non-idempotent inference submissions; retrieval retries require a finite explicit policy. P02 validated the official SDK request/event semantics with mocked HTTP and actual local accounting. Exact payload builder and concrete harness are committed. The explicit already-bound-turn observer now supplies120s cancellation and finite usage observation; an operator still invokes the declared qualification sequence. It cannot admit/start/continue a turn or dispatch a function. No arbitrary max-token/compute control is asserted supported.

**Remaining decisions:** reconcile the current unknown attempt before any further evaluation, or explicitly resolve a new bounded-risk policy. Synthetic retained-US processing and stopped-session cleanup were approved only for the recorded one-test scope; customer/private-data processing, commercial exposure and subsequent tool activation remain unqualified. Model/project read access and exact SDK/configuration are now concrete. Reconciliation uses the finite schedule below and retains unresolved liability. No placeholder approval or actual harness qualification is claimed.

**Earlier integrated local increments — November14 (retained evidence):** adoption `856514a1`; current code integration `155062cd` includes P01 synthetic guard `a4836b53`, Calendar caller/schema fixes `f6a5a9bc`/`54e335ea`, offline planning preparation/type correction `82658ee8`/`9edf8c9a`, canonical form catalog `d090c793`/`e91eb013`, Gmail post-write disclosure `1ee6dc55`, strict intake identity/uncertainty `99fbce25`, session-local chat drafts `a5913474`, form entry target `277ed79c`, official SDK7.56.0 `543087fb`, P09 pure preflight/projection `feca3326`, P02 SDK adapter foundation `13e16866`, P09 durable ledger `03582a1d`, P02 durable bridge `e648d508`, SDK compatibility repair `155062cd`. Full revision/source/evidence mapping is in existing integration receipt `.tmp/mvp-integration-20261112/managed-integration-verification.json`.

**Earlier local integration proof (retained evidence):** Node22 standard Vitest:299 affected form/catalog/Calendar tests passed12.82s at `e91eb013`;103 managed tests passed2.67s at `e648d508` with2 explicitly opt-in native cases skipped;151 provider/compaction compatibility tests passed11.54s at `155062cd`. These are distinct scoped results, not whole-product qualification. P03 nine controlled browser cases passed for session-local chat drafts; reload persistence remains missing. SDK offline frozen install passed2.8s. Final all-application/affected-test TypeScript passed at `155062cd`; initial17 SDK/Next-context diagnostics remain in `managed-types-initial-failure.log`, resolved through exact P02 allocations. The older144-diagnostic broad-test result remains historical failed evidence, not retroactively passed. Manifest820 entries passes after repository classification sync. One AST-only Graphify refresh passed:33,551 nodes/110,798 edges; all37 affected TS/TSX/SQL hashes current. Semantic document coverage is not claimed refreshed. Commands, scopes, hashes and logs are in `.tmp/mvp-integration-20261112/managed-integration-verification.json`; no hosted/full-quality/release claim.

**Durable boundary and retained native proof:** P09 `1b2536fb` → `03582a1d` supplies existing-ledger atomic admission/dispatch/function/usage accounting.40 unit cases,47 native assertions, races and the final transactional delta were reviewed; P09’s earlier race ledger/body remains preserved. P01 created the separate marked P02 namespace from exact pinned sources; installed RPC MD5 `03c42a873aed455c5e4516c019d0ccf2` matches. P02 `4376704d` → `e648d508` connects the real P01 guard/P09 RPC with official SDK HTTP mocked. Native behavior assertions cover one concurrent start, duplicate dispatch denial, fixed persisted function output, lost-response recovery, stop-only cancellation, revoked history/continuation denial and metadata-only late usage with a durable positive-sequence ticket before GET. Unexpected usage fields are stripped. This is staged native evidence: missing fixture prerequisites and an incorrect final zero-charge expectation failed and were preserved; corrected read-only final assertions passed955ms, with no replay/reset or claim of one full green native run. P01 independently confirms3 attempts/1 function/1 cancel, revoked usage ticket4 observed within60s, retained synthetic liability250 versus revised estimate43, unconfirmed/unsettled state, chargedNULL/memberCharge0 and0 lots/entries/reservations. Fixture policy is OFF; synthetic authorization JSON remains retained, not null. Actual SQL roles/ACLs are verified. Source/P04 databases and global roles were not changed. The initial bounded batch is finished; protected areas remain owned.

**Recorded one-test configuration (no further dispatch):** official SDK7.56.0, `agents=v1`, candidate `gpt-6.1-sol` (model lookup HTTP200; inference unverified), service tier default, reasoning low, verbosity low, `multi_agent.enabled=false`, `compaction.async=false`, environment none, only `coach_house_synthetic_probe` with fixed `m1a-fixed-probe-v1` input/`synthetic-ok` output, no files/vaults/web/connectors, session spend threshold100USD cents. One evaluation/session/concurrent evaluation; at most3 admitted root turns and3 harmless calls, no SDK inference retries; SDK15s request timeout and SQL admission deadline at most360s are enforced. SQL permits at most6 usage retrieval tickets per turn within60s, allocated before GET. The explicit M1a observer now enforces the120s watchdog from the original trusted durable turn timestamp and serial0/1/2/4/8/16s observation offsets from the original observation window. It stops new observation dispatch at60s and flags any earlier in-flight request completing later. Cancellation acceptance remains distinct from provider termination. Request timeout, admission closure and best-effort cancellation do not prove provider work or cost stops. Maximum continuing exposure remains unknown; no further dispatch is authorized. Exact request builder and sequence: `src/features/workspace-ai/server/managed-evaluation.ts`; P09 containment: `src/features/ai-credits/server/managed-accounting.ts`. The recorded one-test risk exception was approved and locally consumed; it does not authorize broader activation. If the hard-spend requirement remains binding, paid evaluation stays blocked until a supported maximum is established. Any revised risk policy needs an explicit decision for this exact synthetic configuration; never write a guessed ceiling or the100-cent threshold as proven `boundEvidence`.

**Account discovery resolved:** preserved staging launcher pointed to the existing private provider configuration. P02 used the key in memory for two authorized GET-only probes: model lookup and Agents read both HTTP200. Private receipt `.tmp/p02-managed/account-inspection.private.json`; no key values copied or printed, no inference or account changes. Existing staging access is adequate for these preflight reads; real managed execution is still unqualified. Historical23-call approval remains closed. Current authorized read-only Sol lookup also returned HTTP200 (request `f5867027-8697-445e-8c7d-0a052dbc8d37`); private receipt `.tmp/p02-managed/sol-model-inspection.private.json`. This establishes model-read scope only, not managed execution or processing eligibility.

**Continuation — existing account controls and qualification observer:** Caleb requested continuation. The prior integrated source remains qualified at `155062cd`; P02 exclusively received `src/features/workspace-ai/server/managed-qualification.ts` and `tests/acceptance/workspace-managed-qualification.test.ts` for the missing M1a observer only: already admitted/bound synthetic turn, original durable start time,120s stop watchdog and finite0/1/2/4/8/16s usage schedule. No start/continue/function dispatch, provider client, new runtime, route, schema or package. Preserve zero authorization and unknown maximum; timer/cancellation remain containment, not a provider cost guarantee. P10 integrated worker `44c05517` as `92b6594f`:20 standard-config deterministic tests passed652ms, affected Next-aware types passed,821-entry manifest passed, and one required graph update passed (33,567 nodes/110,832 edges; both new AST hashes match). Worker lint/secret scan and2source/8evidence hashes verified. Prior application/native/browser/SDK checks are reused; no duplicate native run. All allocated jobs finished. Unexpected observer disconnect/revocation requests the same stable cancellation once and proceeds to metadata-only accounting, reported interrupted/inconclusive. This is not production disconnect policy or proof of the separate deliberate disconnect/retrieve scenario. At observer closure all implementation lanes stopped at the provider-policy gate; the subsequently authorized exception preparation is allocated below. No actual provider turn or customer rollout is qualified.

Current [spend-limit guidance](https://developers.openai.com/api/docs/guides/spend-limits) establishes actual provider-enforced project/organization429 cutoffs, distinct from alerts, but explicitly permits extra usage during propagation and gives no numerical overage/delay bound. P09 independently reviewed this; maximum exposure remains unknown. Supported control-reading endpoints require Admin API credentials; the designated existing application configuration has no identified Admin credential. No Admin request or new key/account was attempted. Browser dashboard access is unavailable in this session. Caleb’s supplied screenshot shows Launch usage tier and a cumulative credit-purchase threshold, plus GPT-6.1 Sol rate limits; it does not establish a project spend cap, current spend, Astra limits or processing settings. Caleb subsequently reported no Spend section in the current Limits view and Analytics showing the monthly spending limit is not set. This is user-reported account evidence, not an independent Admin read; no numeric cap/current monthly usage or enforcement setting is inferred. No further dashboard search or upgrade was requested. That account-controls follow-up itself granted no paid authorization; the later one-test decision/outcome is recorded above. Exact private evidence: P02 receipt `managedM1a.administrativeReadFollowup`; P09 `managedReadiness.enforcedSpendLimitsFollowup`.

**One-test exception preparation — November14:** Caleb answered “yes” to preparing the offered exception; P10 explicitly classified this as local preparation, not paid execution, policy activation or account changes. The proposed exception is `synthetic_one_test_exception` for the exact `m1a-synthetic-v1` request above, existing privately identified staging project, one evaluation/session, at most3 admitted turns/3 fixed functions, no compute/customer data/customer charges. The100-cent provider threshold is not a guaranteed bill ceiling: maximum final expense remains unknown. Approval must explicitly accept that uncertainty for this test and synthetic-only retained US processing under currently unverified account controls; ordinary commercial limits remain unchanged. No numerical maximum or fabricated bound evidence is permitted.

The default-OFF implementation binds a trusted approval reference to exact run/actor/organization/project/configuration/scope and an activation window no longer than360s. It consumes the one-use authorization atomically even if its response is lost; no new identity, uncertain-create retry or repeated evaluation. It retains the original120s turn watchdog, six finite usage observations, stop/cancel on unexpected fault, and same-session recovery without inference replay. Unknown total exposure stays separate from provisional observed cost high-water (not an authoritative lower bound on the final bill); cancellation, month rollover or incomplete usage must not clear liability. Competing provider admission remains closed while this unknown obligation is unresolved. Session deletion/readback belongs to the explicit eventual authorization, with no claim of immediate backup erasure. No application rollout, provider settings, new key, purchase, remote Git or deployment is included.

**Completed preparation / protected ownership:** P09 retains eight exact files: `src/features/ai-credits/managed-types.ts`, public `accounting.ts`, server `managed-accounting.ts` and `accounting.ts`, acceptance `ai-managed-exposure.test.ts`/`ai-managed-usage.test.ts`, `supabase/tests/workspace-ai-managed-accounting.test.sql`, and new `supabase/migrations/20261114210000_workspace_ai_evaluation_exception.sql`. The forward migration preserves historical SQL and the public closure wrapper; reserved definitions are managed accounting/guard, exposure, underlying `reserve_workspace_ai_run_before_closure` and `reserve_workspace_ai_run_service_limits`, plus the narrowly allocated run constraints. Missing exposure fails closed for competing admissions; trusted exception tariff must equal the immutable run tariff. P02 retains eight exact files: workspace-ai `managed-types.ts`, server `managed-session.ts`, `managed-boundary.ts`, `managed-evaluation.ts`, `managed-evaluation-operator.ts`, and their three acceptance files `workspace-managed-session.test.ts`, `workspace-managed-boundary.test.ts`, `workspace-managed-evaluation-operator.test.ts`. No package, route, observer or customer runtime expansion. Both source allocations are complete/frozen, not another active queue.

P10 integrations: P09 `7233ff5d`→`f6b6480c`, `6bcc20cf`→`7dce24ea`, `50bff915`→`8e73182b`, `ee23950d`→`c0b18573`, `22b4b79f`→`0c7ddb13`, `f4fcca0b`→`976d2a3f`; P02 `3ff22ed6`→`18b0055e`. The concrete opt-in Vitest entry now composes the existing harness/observer through the fixed sequence. It requires separate paid approval, atomic local admission, authoritative project/approval binding and the pinned native bridge before loading the designated credential. Exclusive fsynced receipts preserve effect identities and prevent restart replay. Lost creation stops without a second session; accepted/bound creation followed by revocation permits exact saved-session cancellation. Completed-turn disconnect recovery is explicitly narrower than active-stream replay. Cleanup remains a separately approved exact saved-session operation and cannot release liability.

**Astra preparation baseline verification (retained):** Node22 standard-config seven-suite group passed196 tests/3 intentional native-paid opt-in skips in5.69s; full application plus affected-test TypeScript passed. The actual private prepare-only entry passed1 targeted test in1.16s (15 unrelated cases not selected), zero database/credential/provider calls. Manifest822 entries passed. One AST-only graph refresh passed:33,607 nodes/110,946 edges/1,156 communities; all16 changed TS/SQL AST hashes match. All8 P02 source and13 evidence hashes independently matched. P09 final focused89 cases/types/lint and P02 source/lint/secret checks retained; prior unrelated domain/browser/provider-compatibility evidence reused. Commands, revisions, source/receipt/log hashes and limitations: integration `.tmp/mvp-integration-20261112/managed-integration-verification.json#riskExceptionPreparation`. All allocated jobs finished; no hosted CI, release or actual managed-provider qualification is claimed.

**Preserved native accounting namespaces:** P01 owns three exact private namespaces on the preserved Unix cluster. `workspace_sharing_fixture_p09_m1a_exception_20261114` retains one canceled unknown-exposure evaluation with provisional high-water500/latest20 and zero credit lots/entries/reservations; the `_legacy` namespace retains its separate funded legacy winner and reservation. Both policies are OFF/authorization NULL. Deterministic actual-service-role races at `50bff915` observed rivals blocked on PostgreSQL locks before winner commit; duplicate reservation/claims/tickets/snapshots and period/recovery/stop liability retention passed. Reuse is scoped to unchanged locking mechanics; tariff validation was subsequently tested separately. No histories were reset.

**Retained Astra native baseline (superseded by current Sol custody above):** target `workspace_sharing_fixture_p02_m1a_evaluation_20261114`, marker `p02-m1a-evaluation-20261114`, previously used `f4fcca0b` sources (migration SHA256 `fd9cc39499db5b9a5360fad9c3988359563a40f2a0a649e4ff644764ad1d3df1`; test SHA256 `0c1fc88ccef7c2400479624e112e56be57768ee371e63e51e3b85ac324d32ff1`). Rollback suite47+34 assertions and6 additional actual-service tariff assertions passed; managed RPC MD5 `01bca02ea9c5aac016b687d2ba288236`. Closure wrapper, RLS and anon/auth denial/service permission remain verified. Six minimal synthetic identity rows satisfy strict application UUID validation; actual-service access and missing-header denial were verified through intended RPC authority, without granting the private helper. Policy OFF/authorization NULL/runs0/wallets0/credit rows0 remain independently verified. P01 private `evaluation-accounting-bridge.py` pins target/socket/marker/source/roles and safely passes JSON inside each transaction;10 offline boundary cases and read-only target/actor checks passed. No shared database or global role changes.

Private launch configuration remains in P02 `.tmp/p02-managed/operator-config.private.json`: `mode=prepare`, `paidApprovalPath=null`. Corrected bridge SHA256 `4f29fd23a937c77bf918dbd33d78ef0ba7b7e334dbc6b3cfecb71c002345db1c`; custody SHA256 `c6a2eb78ecaadbb4afacbf3ad3460cf79b7c976b32070e1cb73bdd36dd4ec69a`. Exact prepare command, approval shape and separate cleanup invocation are in P02 existing receipt `managedM1a.evaluationOperator` (`solPreparation` retained; later `approvedExecution` records corrected invocation/diagnostics/reconciliation); prior Astra configuration/pins remain preserved privately. P01 custody/bridge validation and prior race receipts remain in its existing `.tmp/p01-form`. These private artifacts are necessary recovery material, not committed secrets or a competing plan. Do not replace the one-shot receipt or reset a retained ledger to repeat inference.

**Recorded tariff and remaining authorization boundary:** [Official Sol standard pricing](https://developers.openai.com/api/docs/models/gpt-6.1-sol) reviewed November14: per million tokens input$2/cached$0.10/output$10, version `openai-gpt-6.1-sol-standard-2026-11-14`. Cache writes are not separately observable here, so the projection remains incomplete/provisional. Existing2000 microdollars-per-credit is an inert schema denominator only; no credit price or member charge is authorized. Caleb approved the recorded one-test risk/processing/session scope and cleanup only after confirmed termination. The attempt is now unresolved; no known session ID or termination proof permits cleanup, and no repeat inference is authorized. Account settings, purchases, customer rollout, remote Git and deployment remain outside the approval. Observed zero accounting values are not proof of zero provider expense.

**Deferred concrete findings:** The earlier P08 finance-export omission finding is resolved by `70200860` for bounded query completeness; live PostgREST/export acceptance and cross-table snapshot limitations remain explicit. M3 still needs managed funding binding, publication/material-update recency, permitted field-level grounding and revision-safe AI amendments. No extra fixtures/framework created to keep P08 occupied.

**Efficiency:** current independent integration reused17 passed controlled browser cases and38 native role/race cases; one final176-case combined run took11.74s, followed by one settled full-app type pass and one graph refresh. Initial bridge isolation, lost error metadata, fixture setup/timing and manifest classification failures are preserved. The next comparable provider attempt must exercise the actual bridge reserve path and safe error capture before any authorized dispatch. No end-to-end speedup is claimed. Earlier Sol combined tests4.48s and prepare entry718ms are retained measured durations; model-only work reused prior full-application, concurrency and browser proof, refreshing affected types, managed tests, native model/tariff checks and launch preparation only. Prior Astra tests5.69s/prepare1.16s remain historical timings, not an end-to-end speedup. Closure-wrapper drift was caught before apply; tariff binding and RFC actor prerequisites required narrow follow-ups. For the next comparable evaluation, pin the full admission chain, actual tariff and application-valid actor prerequisites before native execution. Unchanged concurrency/domain/browser evidence was reused; no repeated race or new task-plan artifact. Earlier integration: unchanged domain/browser/native evidence reused; one integrated graph refresh after live checks. The first combined type pass exposed SDK/Next-context incompatibilities; only affected regressions and the required final type gate were rerun after fixes. Fixture prerequisites, the unsettled-null expectation, manual manifest classification and an initially truncated diagnostic excerpt caused avoidable rework; failures and corrections remain recorded. No measured speedup claimed.

### B1. Verified starting state

Snapshot inspected November 13–14, 2026; recheck only relevant changes at implementation start. These are recorded lanes and ownership, not a claim that those chats are currently running or available.

- Integration checkout: `/Users/calebhamernick/Development/coach-house-platform-mvp-integration-20261112`.
- Branch: `chore/mvp-integration-20261112`; verified HEAD `58ec52df5c90e9f5516786c4d0dca5a1f0d2814a`. The checkpoint records no upstream; verify before any remote action.
- Snapshot coordinator P10 was `01a1d77c-9d1a-78f3-b77f-47e1ada1533e`; released to B0 successor November14.
- Preserve modified `docs/agent/open-work-index.md`, `docs/plans/2026-10-27-particle-system-execution-spec.md`, `docs/runlog/2026-11.md`; preserve seven untracked `docs/plans/2026-11-13-prd-*` history/evidence documents. Do not blanket commit, stash, reset or delete them.
- Preserve the dirty Particle checkout at `/Users/calebhamernick/Development/coach-house-platform-particle-system-20261009`, older worker checkouts, private receipts, ignored files and unrelated servers. Preserve historical SHIP revision 40 / `ship-map-claims-20261013`; this PRD creates no SHIP claim.
- Replacement adopted November14; B0 records current ownership and allocations. B1–B6 retain the original evidence snapshot except explicit reconciliations.

The initial replacement referenced `d4715b0b`. Current integration additionally contains `15522ab3` (actual service-role engine test), `dde35794` (standalone form creation independent of default canvas), `9d0953e1` (independent authoring/canonical placement) and `58ec52df` (canonical disclosure recheck after mutation guards). Do not reset to the older checkpoint or infer test results from the existence of those commits.

### B2. Existing owners and protected lanes

All worktree names below are under `/Users/calebhamernick/Development/`. Current branches/tips and dirty status are captured below from Git when this appendix was written. Do not automatically recreate lanes from main; use the coordinated integrated baseline. Clean Git status does not prove the absence of ignored evidence or owned processes.

| Lane / recorded chat | Worktree / branch | Tip / state |
| --- | --- | --- |
| P01 `01a1d77d-3e6e-7ed1-a11d-1768114cfa5d` | `coach-house-platform-mvp-p01-form-20261113` / `feat/mvp-p01-form-20261113` | `c82bbbf0`; untracked admission migration and two tests |
| P02 `01a1d77d-d20c-7372-8ea9-1f20663101a7` | `coach-house-platform-mvp-p02-form-20261113` / `feat/mvp-p02-form-20261113` | `603d4ff2`; clean |
| P03 `01a1d77e-79cb-7520-8234-fc096d46a565` | `coach-house-platform-mvp-p03-form-20261113` / `feat/mvp-p03-form-20261113` | `2694a844`; clean |
| P04 `01a1d77e-ce7e-7e72-9b14-a1f712e74c41` | `coach-house-platform-mvp-p04-form-20261113` / `feat/mvp-p04-form-20261113` | `789bcc17`; clean |
| P05 `01a1d77f-10ad-77a0-9af0-b6f58676f3ed` | `coach-house-platform-mvp-p05-gmail-20261113-a` / `feat/mvp-p05-gmail-20261113-a` | `08042a20`; clean |
| P06 `01a1d77f-5817-7e53-83d1-336dda99bd13` | `coach-house-platform-mvp-p06-calendar-20261113-a` / `feat/mvp-p06-calendar-20261113-a` | `59970389`; clean |
| P07 `01a1d77f-c84f-7361-8f86-a52ff4d08281` | `coach-house-platform-mvp-p07-judgment-20261113` / `feat/mvp-p07-judgment-20261113` | `59d710a6`; clean |
| P08 `01a1d780-0a7d-7d91-8246-411a39b51a4a` | `coach-house-platform-mvp-p08-funding-20261112` / `feat/mvp-p08-funding-20261112` | `79cf47ce`; clean |
| P09 `01a1d780-593e-7ab3-afe8-40cae1a425ee` | `coach-house-platform-mvp-p09-credits-20261112` / `feat/mvp-p09-credits-20261112` | `199b7ef4`; clean |

P01 has three preserved untracked files: `supabase/migrations/20261113050000_independent_form_ai_admission.sql`, `supabase/tests/independent-form-ai-admission-fixture.sql`, and `supabase/tests/independent-form-ai-admission.test.sql`. Inspect against the managed session/turn contract and committed v5 draft/application interfaces. Keep useful authority/CAS/cancel/accounting guards; redirect old-runtime assumptions. They are not integrated or proven merely because their filenames exist.

### B3. Exact protected file ownership

These lists combine the recorded form allocation and subsequent amendments. They preserve whole-file coordination boundaries; they do not authorize continued development of superseded custom orchestration. Completed files remain protected until their owner/coordinator confirms release. No timeout or idle chat automatically reclaims them. New runtime/questionnaire/artifact files and shared SDK upgrades require explicit coordination within the already requested build, not repeated user product approval.

Paths are relative to the integration checkout. `AI`, `PART`, `FORM`, `BOARD`, `TEST` below are notation only: `src/features/workspace-ai/`, `src/features/workspace-particles/`, `src/features/organization-forms/`, `src/app/(dashboard)/my-organization/_lib/`, and `tests/acceptance/` respectively. Each named file is a whole-file reservation; no wildcard ownership is granted.

**P01 initial exact reservation:**

- `supabase/migrations/20261113040000_independent_form_sources.sql`
- `supabase/tests/independent-form-sources-fixture.sql`
- `supabase/tests/independent-form-sources.test.sql`
- `src/lib/supabase/schema/tables/index.ts`
- `src/lib/supabase/schema/tables/organization_forms.ts`
- `src/lib/supabase/schema/workspace-functions.ts`

**P02 initial exact reservation:**

- `src/features/workspace-ai/research-types.ts`
- `src/features/workspace-ai/lib/research-contract.ts`
- `src/features/workspace-ai/lib/research-capabilities.ts`
- `src/features/workspace-ai/lib/research-source-application.ts`
- `src/features/workspace-ai/server/research-application.ts`
- `src/features/workspace-ai/server/research-form-edit-context.ts`
- `src/features/workspace-ai/server/conversation-target.ts`
- `src/features/workspace-ai/server/conversation-history.ts`
- `src/features/workspace-ai/server/research-conversation.ts`
- `src/features/workspace-ai/server/research-run.ts`
- `src/features/workspace-ai/server/research-output-draft.ts`
- `tests/acceptance/organization-form-ai-lifecycle.test.ts`

**P03 initial exact reservation:**

- `src/features/organization-forms/lib/index.ts`
- `src/features/organization-forms/lib/form-source.ts`
- `src/features/organization-forms/lib/form-schema.ts`
- `src/features/workspace-particles/lib/particle-capability-contract.ts`
- `tests/fixtures/organization-form-lifecycle.ts`
- `tests/acceptance/organization-form-lifecycle-contract.test.ts`
- `src/features/organization-forms/components/organization-form-source-editor.tsx`
- `src/features/workspace-particles/lib/particle-command.ts`
- `src/features/workspace-particles/lib/particle-placement.ts`
- `src/features/workspace-particles/lib/particle-registry.ts`
- `src/features/workspace-particles/hooks/use-research-placement.ts`
- `src/features/workspace-ai/components/research-presentation.tsx`
- `src/features/workspace-ai/components/research-draft-editor.tsx`
- `src/features/workspace-ai/components/chat-sidebar.tsx`
- `src/app/(dashboard)/my-organization/_lib/workspace-particle-actions.ts`
- `src/app/(dashboard)/my-organization/_lib/workspace-particle-write.ts`
- `src/lib/organization/particle-board-read.ts`
- `tests/acceptance/organization-form-placement.test.ts`

**P04 initial exact reservation:**

- `src/features/organization-forms/server/intake-route.ts`
- `src/features/organization-forms/server/source-service.ts`
- `src/features/organization-forms/server/recovery-service.ts`
- `src/features/organization-forms/server/intake-service.ts`
- `src/features/organization-forms/server/actions.ts`
- `src/features/organization-forms/components/organization-form-source-entry.tsx`
- `tests/acceptance/organization-form-source-lifecycle.test.ts`

**P01 additions:** `supabase/tests/independent-form-sources.test.mjs` and the three untracked forward-admission files in B2. The integrated `20261113040000_independent_form_sources.sql` is immutable; ownership does not authorize editing an applied migration. Unknown Storage reservations are not transferred.

**P02 additions (under AI unless prefixed otherwise):** `server/research-context.ts`, `server/research-prompt.ts`, `server/research-result-access.ts`, `lib/research-form-edits.ts`, `research-source-actions.ts`, `research-draft-actions.ts`, `lib/research-draft.ts`, `lib/research-draft-checkpoint.ts`, `lib/research-snapshot.ts`, `research-actions.ts`, `server.ts`, `lib/research-conversation.ts`, `server/research-selected-plan.ts`, `server/research-dependencies.ts`, `server/research-google-mail.ts`, `lib/research-response.ts`, `server/research-provider.ts`, `server/research-provider-request.ts`, `lib/conversation-messages.ts`; TEST `organization-form-ai-actions.test.ts`, `organization-form-ai-provider.test.ts`, `workspace-research-context.test.ts`, `workspace-ai-folder-disclosures.test.ts`. The reserved new `organization-form-ai-provider.test.ts` was absent from integration when inspected; reservation is not implementation. Bare `AI/server/provider.ts` is not allocated by this snapshot.

**P03 additions:** PART `lib/particle-widget-schema.ts`, `lib/index.ts`, `components/particle-inspector.tsx`, `components/particle-preset-editor.tsx`, `components/particle-library.tsx`, `hooks/use-particle-flow.ts`, `hooks/use-particle-session.ts`; FORM `client.ts`, `hooks/intake-client.ts`; AI `components/workspace-research.tsx`, `client.ts`; BOARD `workspace-board-state-write.ts`; `src/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-particle-dock-content.tsx`; `tests/browser/workspace-ai/form-source-authoring.spec.ts`, `tests/browser/workspace-ai/form-source-fixture.tsx`. Preserve the existing board/action/audience/event-calendar/workspace-view-seed test ownership until reconciled; do not infer a returned reservation from a passing test.

**P04 additions:** `src/features/workspace-sharing/server/page-form-publication.ts`, `page-context.ts`, `page-service.ts`; TEST `organization-form-publication-lifecycle.test.ts`, `organization-form-intake.test.ts`, `workspace-page-brand.test.ts`, `workspace-sharing-source-audience.test.ts`. The shorthand `page-context.ts` and `page-service.ts` share `src/features/workspace-sharing/server/`; all listed paths are whole-file reservations. Read/consume P03 source contracts without overwriting that owner.

**P07:** preserve the recorded research-judgment/routing evaluation files and tests listed below until release is confirmed; the temporary acceptance manifest reservation was released. No selected-API classifier qualification is established by offline results. **P08:** the four deadline/source correction reservations were released after integration; temporary launcher/receipt and matching-test reservations also returned. No general finance directory claim remains. **P09:** preserve the credit-purchase control, purchase browser cases and acceptance test listed below pending reconciliation; the temporary revision-particle compatibility file was released. **P10:** shared manifests, canonical PRD/mirrors and logs/index coordination; assign source changes to their owners.

**P05: 41 protected whole files:**

- `src/features/google-mail/README.md`
- `src/features/google-mail/types.ts`
- `src/features/google-mail/index.ts`
- `src/features/google-mail/client.ts`
- `src/features/google-mail/server.ts`
- `src/features/google-mail/lib/index.ts`
- `src/features/google-mail/lib/message.ts`
- `src/features/google-mail/lib/reviewed-action.ts`
- `src/features/google-mail/server/actions.ts`
- `src/features/google-mail/server/service.ts`
- `src/features/google-mail/server/google-api.ts`
- `src/features/google-mail/server/store.ts`
- `src/features/google-mail/server/oauth.ts`
- `src/features/google-mail/server/config.ts`
- `src/features/google-mail/server/token-crypto.ts`
- `src/features/google-mail/components/index.ts`
- `src/features/google-mail/components/google-mail-panel.tsx`
- `src/features/google-mail/hooks/use-google-mail-controller.ts`
- `tests/acceptance/google-mail.test.ts`
- `tests/acceptance/google-mail-provider.test.ts`
- `supabase/migrations/20261113020000_google_mail.sql`
- `tests/google-mail.sql`
- `src/app/api/integrations/google-mail/[operation]/route.ts`
- `src/app/api/integrations/google-mail/callback/route.ts`
- `src/lib/env.ts`
- `src/features/workspace-tools/types.ts`
- `src/features/workspace-tools/lib/index.ts`
- `src/features/workspace-tools/components/workspace-tool-row.tsx`
- `src/features/workspace-tools/components/workspace-tool-brand-icon.tsx`
- `src/lib/brand-icons.ts`
- `tests/acceptance/workspace-tools.test.ts`
- `package.json`
- `pnpm-lock.yaml`
- `src/features/workspace-tools/hooks/use-workspace-tools-controller.ts`
- `src/features/workspace-tools/components/workspace-tools-panel.tsx`
- `tests/browser/google-mail/fixture.tsx`
- `tests/browser/google-mail/fixture.html`
- `tests/browser/google-mail/vite.config.ts`
- `tests/browser/google-mail/mail.spec.ts`
- `tests/acceptance/google-mail-auth.test.ts`
- `tests/acceptance/google-mail-routes.test.ts`


**P06: 34 protected whole files:**

- `src/features/google-calendar/server/google-api.ts`
- `src/features/google-calendar/types.ts`
- `src/features/google-calendar/index.ts`
- `src/features/google-calendar/server/actions.ts`
- `src/features/google-calendar/server/live-reader.ts`
- `src/features/google-calendar/server/read-contract.ts`
- `src/app/api/integrations/google-calendar/live-events/route.ts`
- `src/app/api/integrations/google-calendar/availability/route.ts`
- `tests/acceptance/google-calendar-live-reader.test.ts`
- `tests/acceptance/google-calendar-transport.test.ts`
- `src/features/google-calendar/components/google-calendar-dialog.tsx`
- `src/features/google-calendar/lib/index.ts`
- `src/features/google-calendar/components/calendar-event-workbench.tsx`
- `src/features/google-calendar/hooks/use-calendar-workbench.ts`
- `src/features/google-calendar/reviewed-types.ts`
- `src/features/google-calendar/server/reviewed-contract.ts`
- `src/features/google-calendar/server/reviewed-store.ts`
- `src/features/google-calendar/server/reviewed-events.ts`
- `src/features/google-calendar/server/reviewed-route.ts`
- `src/app/api/integrations/google-calendar/actions/route.ts`
- `src/app/api/integrations/google-calendar/actions/[operationId]/route.ts`
- `supabase/migrations/20261113030000_google_calendar_actions.sql`
- `supabase/tests/google-calendar-actions.test.sql`
- `tests/acceptance/google-calendar-reviewed-events.test.ts`
- `tests/browser/p06-calendar/fixture.tsx`
- `tests/browser/p06-calendar/calendar.spec.ts`
- `tests/browser/p06-calendar/playwright.config.ts`
- `tests/browser/p06-calendar/vite.config.ts`
- `tests/browser/p06-calendar/index.html`
- `src/features/google-calendar/server/config.ts`
- `src/features/google-calendar/server/oauth.ts`
- `src/features/google-calendar/hooks/use-google-calendar-controller.ts`
- `tests/acceptance/google-calendar-oauth-upgrade.test.ts`
- `tests/acceptance/google-calendar-service.test.ts`


P05's package/lock reservation was limited to the MIME parser; shared environment changes were limited to six optional server-only Gmail configuration variables, never actual secrets or activation. It is not a blanket reservation to upgrade OpenAI. P10 must allocate that shared upgrade explicitly. P06's service-test reservation was scoped to the helper mock contract with assertions preserved. Keep Gmail, Drive and Calendar identity/connection state separate.

**P07 exact protected files:** `src/features/workspace-ai/lib/research-judgment.ts`, `src/features/workspace-ai/lib/research-routing-evaluation.ts`, `tests/acceptance/fixtures/research-routing-cases.ts`, `tests/acceptance/workspace-research-judgment.test.ts`, `tests/acceptance/workspace-research-routing-evaluation.test.ts`.

**P09 exact protected files:** `src/features/ai-credits/components/credit-purchase-control.tsx`, `tests/browser/workspace-ai/credit-actions.ts`, `tests/browser/workspace-ai/credit-purchases.spec.ts`, `tests/acceptance/ai-credit-purchases.test.ts`.

### B4. Evidence that exists, and what it does not establish

All paths in this table are under the integration checkout unless a worker checkout is named. Recorded counts describe their own runs; do not add overlapping suites or present them as current managed-runtime coverage. Receipt/source hashes, configuration and unchanged dependencies govern reuse. No product tests were rerun just to author this PRD.

| Area | Preserved evidence | Still missing / next action |
| --- | --- | --- |
| Managed Agents API | Official documentation reviewed; installed SDK inspected; no managed integration demonstrated | Complete section 14.1 preflight, then M1a actual session/function/continuation proof; expand planning/artifacts/questionnaire only through M1b–M1d |
| Form source SQL | P01 source migration `91faa453` integrated as `12a095bb`; seven source hashes reviewed. Expanded SQL suite plus three real races and 32 engine checks recorded | The original engine proof bound a service JWT while the DB caller was owner. `15522ab3` adds actual `SET LOCAL ROLE service_role`; require its completed receipt before upgrading that claim. Do not rewrite the applied source migration |
| Form domain lifecycle | P04 `5942efff` integrated as `7e82154a`; 187 focused cases. Real service-role adapters against integrated SQL completed in 46.52s; source/two placements, 51 responses, full normal-column CSV, correction/replay, revocation and recovery independently read back | Controlled session scope; not authenticated browser/org-session RLS, live provider or deployed acceptance. Preserve failed first-run evidence and reconciled namespace |
| Form authoring/placement | `9d0953e1` connects independent authoring and canonical Add; `58ec52df` strengthens post-guard disclosure. Earlier targeted Save-before-Add browser proof recorded | Reconcile latest exact UI/SQL receipts for affected Add/unplace/revocation paths. A UI fixture pass is not real authenticated backend proof |
| AI form application | v5 draft/action increment `f5f652c2` integrated/pinned `66150d4c`; 17 hashes, 444 cases across 11 files including 18 actual-module cases recorded; manifest registration `d4715b0b`. `dde35794` fixes optional/default canvas coupling | Preserve draft/attempt/CAS/current-source contracts; review untracked forward admission and map managed calls. No real managed generation/application or live admission established |
| Knowledge / Memory / Sheets | Existing bounded PDF/Drive/Sheets readers, exact analysis, Memory persistence and earlier staging receipts preserved | Qualify managed context delivery, hybrid embedding route, current permissions and live supported sources. Metadata availability is not body access |
| Gmail | Recorded controlled 128 cases + four browser cases; reviewed recovery/authority fix integrated | Actual account/scopes, provider send/draft/unknown-effect proof and managed private-only binding remain distinct |
| Calendar | Recorded 121 cases + six browser cases; unchanged SQL evidence 74 checks/five races. Corrections integrated in `6be7b9c2` / `cbfa0fc5` | Those corrections are no longer simply “three pending fixes.” Actual provider/managed binding and live acceptance remain open |
| Decisions | P07 offline qualification framework, 62 cases recorded | No real OpenAI Decisions adapter/cost/held-out result. Do not delay core user-facing planning for classifier completion |
| Funding | P08 deadline correction and 102-case source evidence recorded; existing manual application/report flow | Real research freshness, managed application drafting and preserved field-level sources/edits |
| Credits | P09 pending-order recovery, 68 focused and 12 browser cases recorded | Actual funded task, approved tariff, payment/reconciliation and separate live-money acceptance; no pack activation implied |
| Generated decks/files | Existing file/version/editor infrastructure | No qualified deck generation → preview → revision → private save/download → external-open lifecycle demonstrated; deliver incrementally in M1d |
| Shared types / release | Historical broad type run at `63106337` recorded three diagnostics in core-upload-atomic-route / legacy-document-cutover test areas. Combined type receipt was marked running when inspected | Do not claim pass or failure from a config filename or start a duplicate job. Inspect the actual job/result and relevant changed scope. Required hosted quality/review/deployment remain open |

Exact recovery/evidence pointers:

- Integration summary: `.tmp/mvp-integration-20261112/ar5-restart-integration.json`. Its `currentHead` field was `d4715b0b`, behind actual Git HEAD. Git establishes current revision; this JSON preserves earlier evidence.
- Combined types: `.tmp/mvp-integration-20261112/ar5-combined-types-receipt.json` was `running`; `.tmp/mvp-integration-20261112/ar5-combined-types.json` is configuration, not a successful result.
- P04 real-role lifecycle: `/Users/calebhamernick/Development/coach-house-platform-mvp-p04-form-20261113/.tmp/p04/sql-adapter-proof-2-resume-publication.json`; SHA256 `c02d59db2ed58faaac3865ab1fa10c09647e9e17ad1da2ee7316a1ce88d92994`.
- P01 original engine receipt SHA256 `02b3f20f64e756608665353897a6e607794d09e6689d64dddfefc3c69c507e08`; installed-function/source hashes and private target metadata are in that lane's `.tmp/p01-form/`, including `cluster.json`. Do not copy secret-bearing connection contents into the PRD.
- Earlier authenticated journey evidence includes integration `.tmp/mvp-integration-20261112/authenticated-journeys-verification.json`. Preserve its actual source/revision and limitations; it does not establish migrated end-to-end parity.

The marked private native PostgreSQL cluster passed between P01/P04 for qualification; reconcile its present owner before use. Never reset a preserved namespace after failed tests or quietly fall back to a shared database. Prior controlled browser slots were form 3187, Calendar 3206 and Gmail 3193; these are recovery pointers, not permission to kill listeners or evidence a server is currently running. Check PID/cwd/owner and reuse or allocate deliberately. Preserve user-facing `localhost` and authentication cookies. Test-fixture `127.0.0.1` URLs are their explicit fixture configuration, not a substitute user preview.

### B5. Targeted checks and release gates

Use Node 22.6+ consistently. Begin with the changed operation's existing tests and actual fixture prerequisites. Update schemas/types/fixtures together without weakening expectations. Register new acceptance tests in the existing `tests/acceptance/projects.json` through its owner. Run final affected checks once after cohesive edits settle; reuse unaffected proof. No full suite, browser run or Graphify refresh is needed for this document-only rewrite.

Known commands from the inspected checkout, executed only against the relevant allocated scope:

```sh
pnpm exec vitest run --config vitest.config.ts <affected-test-files> --maxWorkers=1
pnpm exec playwright test --config tests/browser/workspace-ai/playwright.config.ts tests/browser/workspace-ai/form-source-authoring.spec.ts
node supabase/tests/independent-form-sources.test.mjs --cluster-file <owned-private-cluster.json> --module-root <checkout>
```

The browser fixture uses its configured Vite server/port; confirm ownership/free port and current fixture setup first. The SQL/engine harness requires the explicitly marked private native PostgreSQL target and relevant companion fixtures. Actual service-role execution is distinct from setting JWT claims under a database owner. Do not use an unqualified URL fallback, rebuild someone else's cluster or remove fixture data to conceal a product failure.

For managed adapters, test event/required-action translation, duplicate delivery, stale answers, cancellation, disconnect/reload, denied actor/source, revoked retained context, missing usage, and side-effect reconciliation with deterministic fixtures. Then qualify the actual eligible provider under explicitly authorized capped spend. A model promise, mock output, saved provider link or screenshot cannot establish persistence or live qualification.

M1a uses the narrow synthetic session/function/continuation/cancel proof in section 11. M1b–M1d quality evaluation progressively adds ordinary questions, ambiguous planning, multi-branch decisions, sparse/conflicting evidence, long continuation, uploaded-file analysis, table/document/deck generation, email drafting, interactive questions and selected Add. Record model/configuration, latency/cost, grounding, output usability, corrections and failures. User feedback determines custom improvements. False completion, unauthorized disclosure/effects and lost edits are hard failures; honest useful partial answers are allowed. Freeze numerical acceptance thresholds before the relevant qualification run, not after viewing results; no invented benchmark values are implied here.

Before integration, use the existing affected type configuration and inspect an equivalent in-flight check before starting another. After a cohesive code slice, run `graphify update .` once as the repository requires; run live/browser checks first and avoid competing heavy jobs. Documentation-only changes do not need graph maintenance. Retain exact command, revision/scope and outcome in this checkpoint or the existing receipt.

Release requires current-revision hosted `quality`, branch protection and the repository's checks: `pnpm lint`, `pnpm test:snapshots`, `pnpm test:acceptance`, `pnpm test:rls`; `pnpm check:structure`, `check:routes`, `check:features`, `check:feature-scaffold`, `check:thresholds`, `check:boundaries`, `check:workspace-storage`, `check:interaction-locks`, `check:react-grab`, `check:workspace-surfaces`, `check:raw-buttons` (each latter command uses `pnpm`). Intentional visuals require the prescribed baseline update and rationale. Run the complete local `pnpm check:quality` only when explicitly requested or needed for a concrete CI diagnosis. Local proof, hosted CI, review, provider eligibility, deployment and live-user acceptance remain separate claims.

### B6. Next usable outcome and preserved scope

**Next outcome:** complete section 14.1's concrete preflight and verify the real managed harness in M1a. Reconcile P02 transport/SDK ownership, P01 test-data/access boundaries and P09 evaluation exposure; P10 records the result. Upgrade the official client under an exact shared-file allocation. Do not make questionnaires, decks or canvas placement prerequisites for this connection proof. After M1a, P02/P03 incrementally deliver conversation, questions, context, artifacts and Add through M1b–M1d; retain the full intended product scope.

Preserve the pending independent form fixes and source safeguards. Keep working manual editors, chat history, Sheets readers/analysis, Gmail/Calendar connectors, JSON UI and canvas. Native source integration should extend their usefulness to the managed agent; it is not a reason to rebuild them. Retire custom machinery only after its application safeguards and consumers have a proven destination.

| User-facing requirement | Where it is binding | Completion evidence |
| --- | --- | --- |
| Powerful general chat, planning and decision trees | Sections 1–4, M1, A2 | Actual multi-turn use, varied goals, useful branches/revisions; no forced objective |
| Questions and attachments | Section 4.3, A1 | Questionnaire answer resumes correct chat; computer/Drive content grounded; reload and denied-source cases |
| Tables, documents, presentations, email drafts, web | Section 4.1, capability catalog, A6/A8 | Working rich output or actual declared file; citations, revision, private save/reopen and external open |
| Multiple private chats and pending refinement | A1 | Create/select/rename/delete/reload and late-event isolation; no source deletion |
| JSON UI and optional canvas | Sections 4–7, A2/A4/A7 | Real registered actions, Add one/selected/all, stable source IDs and accessible interaction |
| Sheets, Gmail and Calendar | A6/A9/A10, M2 | Reused readers/commands, provider authority, exact calculations and reviewed effect recovery |
| Native forms and response corrections/export | A5, M2 | Complete real-role lifecycle plus authenticated UI, immutable versions and complete CSV |
| Funding through editable application materials | A6, M3 | Current sourced opportunity → comparison → draft/revision → user review |
| Permissions, Memory, collaboration and public pages | A3/A6/A9, M3/M4 | Scoped access and revocation including retained context/files; explicit Memory; selected publication |
| Billing, data preservation and migration | Sections 8–10, A4/A8/A9, M5 | Truthful metering, bounded exposure, preserved identities/bytes/history and tested rollback/retirement |

Open inputs remain explicit in section 14: actual managed API eligibility/processing controls, enforceable exposure, final commercial quantities and qualified output packages/formats. These are implementation/activation facts to resolve at their affected boundary, not permission to replace the chosen architecture or omit required features. This document is complete as a standalone instruction set; it does not pretend the unfinished application or unknown provider/account facts are already complete.
