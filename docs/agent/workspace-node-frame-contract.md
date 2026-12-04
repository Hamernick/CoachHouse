# Workspace Node Frame Contract

This contract defines the visual and ownership pattern for cards rendered as nodes on the Organization Workspace React Flow canvas.

The goal is to make workspace nodes easy for an engineer or AI agent to identify, modify, and extend without guessing whether the correct owner is a shared primitive, a React Flow node wrapper, or feature content.

## Current Transitional State

The workspace canvas currently has mixed node shells:

- Generic workspace nodes use `WorkspaceBoardCardFrame`, built from `Frame`, `FramePanel`, `FrameHeader`, `FrameBody`, and optional `FrameFooter`.
- `accelerator` uses a card-style shell in `WorkspaceBoardAcceleratorCard`.
- `fiscal-sponsorship` uses a card-style shell in `FiscalSponsorshipPanel` when rendered as `surface="workspace-card"`.
- `organization-overview` uses a card-style shell in `WorkspaceBoardOrganizationCardShell`.

This mixed state is allowed only as a transition. Do not add new one-off canvas node shells.

## Target Pattern

The target product-level abstraction is `WorkspaceNodeFrame`.

`WorkspaceNodeFrame` should use lower-level UI primitives internally, but it owns the canvas node visual convention:

```tsx
<WorkspaceNodeFrame cardId="organization-overview" title="Organization">
  <WorkspaceNodeFrame.Body>
    <OrganizationOverviewBody />
  </WorkspaceNodeFrame.Body>
  <WorkspaceNodeFrame.Footer>
    <WorkspaceNodeProgress />
  </WorkspaceNodeFrame.Footer>
</WorkspaceNodeFrame>
```

Required anatomy:

- **Root shell:** muted rounded workspace node surface.
- **Caption:** center the canvas particle title below the card with `WorkspaceParticleCaption`.
- **Header:** status, metadata, and header-only actions.
- **Body:** primary card content inside the inset content surface.
- **Footer:** progress, summaries, and primary/secondary action buttons.

Primary content belongs in the body. Progress and action rows belong in the footer unless they are truly header metadata.

## Spacing Rules


- The workspace node root owns the outer card rhythm.
- The body content should sit in an inset panel.
- Header, body, and footer gaps must be visually balanced.
- If a node has no footer, the bottom gutter must still intentionally balance the shell.
- Do not leave a no-footer node with a collapsed bottom gap just because `CardContent` or `FrameBody` defaults to `pb-0`.
- In chat and on the canvas, use `ParticleFrame` and `ParticleBody` for Particle cards. Specialized renderers use the same `WORKSPACE_PARTICLE_CHROME.corner` and `insetCorner` styles. The inner radius equals the outer radius minus the frame border and padding, clamped to zero. Use the flush variant for edge-to-edge content.
- Chat plan reviews render through the Particle feature’s `ParticlePlanPreview`. Keep frame geometry and Particle content rendering there.
- Avoid nested floating card stacks. Use the inset body panel for the main content surface.

### Particle editor window standard

- Preset configuration fields belong inside the same Particle card as its interactive content. Do not place fields beside a separate preview card. Use the card’s optional editorFields slot, including Event and Image placeholders; canvas/library rendering omits that slot. Keep one card, a bounded responsive width, and one outer scroll region. Adding editorFields must not remove or flatten its existing card header, muted outer frame, inset body, or concentric radii. Window header ownership does not replace the card’s own anatomy.

- Do not add blanket Particle status badges or Backlog/status selectors to cards or editors. Preserve stored status and task-specific checklist behavior without generic status chrome.

- All Particle preset editors and metadata inspectors use `ParticleEditorHeader` from `src/features/workspace-particles/components/particle-editor-header.tsx`. The canvas card's own header is a separate surface.
- Inside a workspace content window, route the editor title and Back control through `WorkspaceWindowHeaderPortal slot="title"`; route editor actions through its actions slot. Do not add another heading/action row inside the editor body. Use the shared compact action class (28px desktop, 44px touch).
- Keep editor state and handlers with the editor. A portalled submit button must use `form={formId}` referencing its owning form so native validation, keyboard submission and save guards still work. Back keeps unsaved-draft confirmation and pending protection.
- Preset draft Back uses `ParticleDraftBackButton` with the shared shadcn AlertDialog: Keep editing / Discard draft, cancel-first focus and Escape behavior. Do not replace this in-app guard with `window.confirm`. Browser tab-close/refresh protection remains a separate browser-controlled `beforeunload` guard.
- Library layout switches belong to browsing only. `ParticleLibrary` owns their conditional portal: render while browsing, remove while configuring a preset. Its retained-panel header scope hides them when another tab or a Particle inspector is active. Do not mount these switches independently at the dock/window level.
- Only standalone editors without a window header may render an inline header. Enabled but not-yet-mounted header targets must not flash inline controls; inactive retained editors must not publish header content.
- Use `tests/acceptance/particle-editor-header.test.ts` and `workspace-window-header.test.ts` when changing this ownership. Preserve all presets and responsive/mobile behavior; a new preset must inherit this rule rather than add its own header.


## React Flow Boundary

React Flow owns canvas behavior:

- node and edge state
- positions and layout reconciliation
- drag behavior
- selection/connectability
- handles
- viewport commands
- node measurement and `useUpdateNodeInternals`

The workspace node shell owns visual structure only:

- root shell chrome
- header/body/footer anatomy
- internal spacing
- drag-handle class placement
- `nodrag` / `nopan` boundaries around interactive content

Do not move React Flow state, edge logic, handle IDs, viewport commands, or node persistence into the visual shell.

## React Flow Practices To Preserve

- Keep `nodeTypes` and `edgeTypes` stable, outside render or memoized.
- Keep custom node components memoized when they receive React Flow node props.
- Keep handles rendered through React Flow `Handle` components.
- Keep handles outside clipped or scrollable content.
- Use `.workspace-card-drag-handle` for draggable card regions.
- Use `nodrag` and `nopan` on buttons, menus, inputs, drawers, and other interactive regions inside a node.
- Use `nowheel` on scrollable regions that should not zoom the canvas.
- When dynamic node content changes size, keep the `useUpdateNodeInternals` sync path intact.

Reference docs:

- React Flow custom nodes: https://reactflow.dev/learn/customization/custom-nodes
- React Flow handles: https://reactflow.dev/learn/customization/handles
- React Flow performance: https://reactflow.dev/learn/advanced-use/performance
- React Flow utility classes: https://reactflow.dev/learn/customization/utility-classes

## Ownership Rules

When changing a workspace canvas node:

1. Identify the React Flow wrapper first.
2. Identify the workspace node shell.
3. Identify the feature body/footer owner.
4. Patch the highest valid owner.

Examples:

- Node position persistence belongs to workspace board state/persistence, not the visual shell.
- Handles and connections belong to the React Flow node wrapper and connection helpers, not feature body content.
- Header/body/footer spacing belongs to the workspace node shell.
- Checklist row, document row, or fiscal step behavior belongs to the feature component that renders that content.

## Anti-Patterns

Do not:

- Create a new one-off canvas node shell by importing `Card` or raw `Frame` directly into a feature component.
- Put the title in the body because it is easier to align.
- Put footer actions in the body because the footer is missing.
- Fix a React Flow drag/edge/persistence bug by changing card padding.
- Fix a visual shell bug by changing React Flow node state.
- Apply `overflow-hidden` to a shell if it clips handles, focus rings, or callout surfaces.
- Add broad `transition-all` or layout animations to node shell dimensions.
- Edit shared UI primitives when the bug belongs to a workspace-node owner.

## Migration Order

Migrate existing nodes only in small visual-neutral slices:

1. `organization-overview`
2. `accelerator`
3. `fiscal-sponsorship`
4. generic `WorkspaceBoardCardFrame` nodes

Each migration must preserve:

- current canvas node dimensions
- React Flow handles
- drag-handle behavior
- `nodrag` / `nopan` behavior
- visible content ordering
- existing focused acceptance tests

## Guardrail Expectations

Tests should enforce:

- header renders before body
- body renders before footer when footer exists
- no-footer body spacing remains intentional
- React Flow handles stay outside visual card content
- visual shells do not import React Flow state APIs
- feature body components do not own workspace shell chrome

## Proposed Canvas Sizing Foundation — November 17, 2026

**Status: detailed proposal, planning only.** The user requested a shared foundation for sizing, proportions, and usability. P10 allocated this existing document to the UI owner for that plan. The preceding contract and the active managed-agent PRD Appendix A7 remain authoritative; this proposal does not silently amend their requirements. Implementation allocations, visual decisions, and integration remain separate. No application, dependency, database, or provider changes accompany this documentation slice.

### Outcome and scope

Make chat, particles, workspace cards, and their controls feel related because they use shared rules for geometry, type, spacing, interaction, and adaptation. A contributor should be able to choose a supported role or variant without inventing another multiplier, padding scale, or zoom exception.

Start in the workspace canvas and its existing editor surfaces. Preserve the current theme, brand fonts, shadcn primitives, and scoped `.particle-ui` SDK adapters. This is not a global design-system replacement or a request to copy Apple's native point sizes into CSS. Apple is a reference for coordinated hierarchy, adaptation, and usability; the application still needs web-specific rules. See [Apple layout guidance](https://developer.apple.com/design/human-interface-guidelines/layout) and [typography guidance](https://developer.apple.com/design/human-interface-guidelines/typography).

Retain these product decisions:

- Chat occupies canvas space, pans and scales with the scene, and is not draggable for now.
- Chat remains a conversation surface; it does not require a plan, generated artifact, or new canvas particle to be useful.
- Screen navigation and editor windows have their own readable layout. They do not inherit canvas magnification.
- Existing manual/locked positions, saved size choices, drafts, chat history, access boundaries, and selection survive presentation work.
- Shared rules allow content-specific variants. A conversation feed, image, form preview, and collection do not need identical shapes or scrolling behavior.

### 1. Verified starting point and authority

The active PRD already specifies much of the intended system. The principal work is reconciling its implementations and resolving zoom/readability behavior, not choosing a new visual language.

| Area | Existing evidence | Planning consequence |
| --- | --- | --- |
| Primitive spacing and type | [design.md](../design.md) defines a 4px spacing base and complete type recipes; it is labeled alpha. [globals.css](../../src/app/globals.css) supplies runtime theme aliases and scoped Particle adaptations. | Audit actual computed values against Appendix A7. The alpha reference is not evidence that every consumer implements those values. |
| Native particle footprints | [particle-size.ts](../../src/features/workspace-particles/lib/particle-size.ts): 192-unit cell, 16-unit gutter; Small 192×192, Medium 400×192, Large 400×400, Extra-large 816×400. | Retain serialized presets, supported families, content limits, and image-specific widths/aspect ratios. |
| Legacy workspace footprints | [workspace-board-layout-config.ts](../../src/app/(dashboard)/my-organization/_components/workspace-board/workspace-board-layout-config.ts): 320/440/560-wide base families, content-specific overrides, 32-unit layout gaps. | Treat these as compatibility recipes, not aliases that can silently become native Particle dimensions. |
| Shell and controls | [workspace-node-frame.tsx](../../src/components/workspace/workspace-node-frame.tsx), existing `WorkspaceBoardCardFrame`, [button.tsx](../../src/components/ui/button.tsx), and [particle-ui adapters](../../src/components/ui/particle-ui). | Reuse the correct shared owner. A source default such as a shadow class is an audit lead; inspect caller overrides before declaring a rendered violation. |
| Chat | [workspace-canvas-chat.tsx](../../src/app/(dashboard)/my-organization/_components/workspace-board/workspace-canvas-v2/components/workspace-canvas-chat.tsx) currently uses a 1.5× local base scale, responsive bounds, and a canvas anchor. | Preserve this as a comparison baseline, not a permanent independent sizing standard. Capture text, controls, transcript, and bounds together before replacing it. |
| Camera and placement | [focus-viewport.ts](../../src/lib/workspace-canvas/focus-viewport.ts), [use-research-placement.ts](../../src/features/workspace-particles/hooks/use-research-placement.ts), and [particle-creation-placement.ts](../../src/features/workspace-particles/lib/particle-creation-placement.ts). | Classify rectangles by coordinate space. Placement and camera visibility need related measurements, but different obstacle rules. |
| Zoom limits | Current surface uses normal minimum 0.2, guide-stack minimum 0.05, maximum 1.25. The controlled chat fixture uses 0.5; a user's persisted camera can differ. | Test actual supported boundaries. Do not assume the fixture's zoom is the universal application default. |
| Current interaction report | User reports the Return control is erratic, feels oversized, and should morph to visible `return` text on hover. Current code has a 44px button and a moving destination; geometry helpers assume a 44px footprint. | Record the report without claiming a diagnosed cause. Use it as the first bounded motion/interaction pilot after planning; changing its width also affects edge placement. |

When sources disagree, retain the current managed PRD's scoped requirements, document the discrepancy here, and resolve it before a consumer migration. P10 owns the canonical PRD, mirrors, shared logs, and index. Do not introduce another competing plan or a runtime implementation queue.

### 2. Recommended approach and alternatives

**Recommended: consolidate the existing foundation and migrate representative consumers incrementally.** Keep existing component libraries and geometry contracts, add missing semantic relationships, and validate one real interaction before extending it across families.

| Approach | Benefit | Cost or risk | Disposition |
| --- | --- | --- | --- |
| Existing tokens + scoped canvas recipes + compatibility adapters | Uses current components and preserves saved boards; fixes the immediate inconsistency at its owner. | Requires careful mapping between screen and canvas dimensions. | Recommended. |
| Replace the global theme/component system | Could remove historical variation eventually. | Broad regression surface across auth, dashboards, editors, and native/SDK controls; unnecessary for this outcome. | Outside this plan. |
| Continue tuning each component with independent scale factors | Fast individual adjustments. | Repeats geometry, readability, and hit-target failures; makes future changes unpredictable. | Keep only as explicitly temporary compatibility behavior. |

There is no proposed universal aspect ratio or mandatory geometric progression. Ratios follow content and interaction roles. Optical corrections and content exceptions are allowed when named and justified.

### 3. Foundation architecture

Use three small layers, with explicit units and scope:

1. **Primitive values:** existing color roles, spacing steps, font families, type metrics, radii, and motion values.
2. **Semantic roles:** canvas header/body/metadata, editor input, compact action, touch action, section gap, placement gap, shell radius, selection/focus, and camera clearance.
3. **Component recipes:** native particle footprints, preserved legacy card recipes, chat footprint and transcript limits, and editor layouts.

Each recipe states its coordinate space (`canvas` or `screen`), content-growth policy, interaction target, and supported density. A component variant chooses a recipe; it does not override unrelated dimensions with anonymous constants.

Keep one authoritative value for each role. CSS consumers use custom properties in the existing scope; React Flow geometry consumes the corresponding typed numbers from the same owner. Reuse [particle-size.ts](../../src/features/workspace-particles/lib/particle-size.ts) for existing footprint arithmetic. If a small shared presentation module is needed, allocate it under the existing workspace-canvas area; do not create a new feature, package, or parallel token registry merely to hold constants.

Do not independently maintain equivalent values in JSON, CSS, and TypeScript. The [published Design Tokens Community Group format](https://www.designtokens.org/TR/2025.10/format/) provides a useful model for typed values and references if design-tool interchange becomes necessary. It is a Community Group specification, not a W3C Recommendation. A generator, token service, Storybook installation, or new build pipeline is not a prerequisite for this foundation.

Use the existing runtime font families and brand distinctions. A type recipe includes font size, line height, weight, and tracking together; names communicate roles rather than a size alone. This also follows [Geist's typography recipes](https://vercel.com/geist/typography).

Use relative text units and coherent line-height recipes where appropriate; do not change the document root font size to compensate for canvas scale. Keep explicit canvas geometry units separate from screen layout and text preferences.

Define density by role and input needs: existing standard controls for screen interfaces, compact controls for precise-pointer canvas chrome, and touch-safe targets when coarse input is available. Viewport width chooses layout, not whether someone can use touch. Start with automatic existing adaptations; this plan does not require a new user-facing density setting.

### 4. Baseline values to retain and decisions to calibrate

These values come from the current project contract. They are not a newly proposed redesign:

| Role | Retained baseline | Important qualification |
| --- | --- | --- |
| Spacing | 4, 8, 12, 16, 24, 32, 40, 64, 96 | Retain explicit 2px shell insets, 10px header padding, and other existing optical exceptions; do not round everything to a grid. |
| Particle footprint | 192×192 / 400×192 / 400×400 / 816×400 | Span arithmetic uses the existing 192 cell + 16 gutter. Image widths remain 192/280/400/816 with natural aspect ratio. |
| Preview density | 0 / 2 / 6 / 12 detail rows by supported size | A preview limit does not delete data or hide the only way to read content. Preserve Open/Show more. |
| Shell | 28px outer / 25px inset radius, current 2px horizontal/bottom inset | Preserve the optical pairing; do not substitute a generic radius formula. No resting shadow under Appendix A7. |
| Header/body | Header 32 desktop, at least 44 touch; header inset 10 and gap 8; body inset 12, or 8 at narrow widths; section gaps 16 | These are local layout dimensions. Rendered target size is checked separately after transforms. |
| Type | Title semibold 14/20; body 14/20; metadata 12/16; editor/public input 16 | These are current authored metrics, not proof of legibility at every canvas zoom. Preserve font preference, enlarged text, and wrapping. |
| Actions | Compact desktop visual 28; touch target at least 44; menu rows at least 36 desktop/44 touch | Distinguish visible glyph, visual control, and actual hit rectangle. |
| Icons | 16px glyph in 20px header container | An icon's optical size does not define the interaction target. |
| Footer | 12px horizontal / 8px vertical padding, gap 8 | No-footer nodes retain balanced bottom space. |
| Layout gaps | Existing particle placement 80; dependency column separation 144; legacy dashboard gaps 32 | These have different purposes from internal component spacing. Preserve behavior until a measured placement change is approved. |

**Chat calibration proposal:** derive a chat footprint from the same canvas grid, while keeping a separate conversation recipe. A five-cell width is `5 × 192 + 4 × 16 = 1024` canvas units, close to the current maximum painted width of 1050 before viewport zoom. Four cells give 816. Compare these two candidates with the current chat and representative particles before selecting the default and responsive treatment. These are candidates, not approved new particle presets.

Do not simply rename `1.5` as a token and consider the system finished. Resolve chat's typography, action size, transcript limits, and footprint as one recipe. A conversation may legitimately be wider than a task card. Keep its transcript scrolling exception explicit; ordinary board previews retain their no-internal-vertical-scroll rule, and substantial editing retains the existing focused editor with one main scroll owner.

### 5. Coordinate spaces, zoom, and readable interaction

At browser zoom 100%, an authored canvas length is approximately:

```text
rendered CSS length = canvas length × component base scale × canvas zoom
screen position = canvas-frame origin + viewport translation + canvas position × canvas zoom
```

Browser page zoom and device-pixel ratio are separate inputs. Measure transformed rectangles in CSS pixels; do not multiply hit-target requirements by device-pixel ratio. Browser zoom can also change the available CSS viewport and trigger responsive layout.

For a component with base scale 1:

| Authored length | Canvas zoom 0.2 | Canvas zoom 0.5 | Canvas zoom 1 |
| --- | --- | --- | --- |
| 14-unit body text | 2.8px | 7px | 14px |
| 28-unit compact control | 5.6px | 14px | 28px |
| 44-unit target | 8.8px | 22px | 44px |

This is why a CSS `min-height: 44px` inside a transformed node is insufficient evidence of a 44px on-screen target. It also shows why globally scaling every node up is not a complete accessibility policy.

Separate three presentation contexts:

- **Canvas scene:** particles, chat, and semantic connectors scale and pan together. Chat remains world-anchored and non-draggable. Prefer the native viewport transform where it fits the existing composition; [React Flow's ViewportPortal](https://reactflow.dev/api-reference/components/viewport-portal) can render anchored content in the same coordinate system without making it a persisted particle.
- **Screen interface:** sidebar, viewport controls, Return control, menus, and existing editor windows use normal screen-space sizing and browser text/zoom behavior. A popup anchored to a node still needs viewport-safe placement.
- **Readable editing:** preserve access to full content and usable controls when a scene is zoomed out. Use existing explicit Open/Enter/inspect paths and evaluate an explicit readable-chat action if needed. Do not silently turn the canvas chat into a fixed screen bar, automatically change zoom on input focus, disable editing at an arbitrary threshold, or reset the user's saved camera.

Phase 2 must decide the readable-chat path with a working comparison: explicit zoom-to-chat versus an existing focused editing surface that shares the same conversation/draft state. The recommendation is explicit user control and reuse of existing editing patterns. No additional modal or duplicate composer is assumed. Return-to-chat continues preserving zoom unless the user separately approves a change.

The final threshold is based on measured text, target sizes, and content fit, not only a global zoom number. Overview mode can show a compact preview, but it must not make essential functionality or full content unreachable. The 0.05 guide-stack view is an overview boundary to audit, not a proposed authoring mode.

Container queries are useful for actual component layout width. They do not by themselves implement semantic zoom: transforms happen after layout sizing. Use explicit rendered-size/zoom information for that policy, and avoid adding one viewport subscription to every card. The [CSS transform model](https://www.w3.org/TR/css-transforms-1/#transform-rendering) also explains why transformed client rectangles differ from untransformed layout measurements.

### 6. Usability and accessibility acceptance rules

Apply these to measured, rendered behavior; token names and source CSS are not sufficient proof:

- **Pointer targets:** meet the repository's at least 24×24 CSS-pixel desktop target and at least 44×44 touch target. WCAG 2.5.8 defines the 24px minimum with specific exceptions; do not treat an entire canvas as exempt. If a tiny in-scene action cannot meet the target without collision, provide the same action through a discoverable compliant control. See [Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
- **No overlapping invisible hit regions:** enlarging targets must not intercept another node's controls, block canvas panning unexpectedly, or cover text selection. Distinguish hit bounds from painted bounds. Test hybrid/coarse-pointer devices rather than inferring touch from viewport width alone.
- **Text enlargement:** retain 200% text resizing without losing content or functionality. This is separate from canvas zoom. [Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) sets the requirement; native Apple point sizes are not a conversion table for web text.
- **Reflow:** navigation, menus, forms, and readable editors work at 320 CSS-pixel width, including the 1280-wide/400%-browser-zoom scenario. The spatial canvas can require two-dimensional navigation; that exception does not automatically cover its surrounding interface or all content in cards. See [Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html).
- **Text-spacing overrides:** preserve content/function when line height is 1.5×, paragraph spacing 2×, tracking 0.12em, and word spacing 0.16em. These are override tests, not required default styling. See [Text Spacing](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html).
- **Contrast:** normal text at least 4.5:1; qualifying large text at least 3:1; essential control/graphic cues at least 3:1 against adjacent colors. Check actual light/dark rendering, translucent surfaces, focus states, and image backgrounds. See [text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) and [non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).
- **Focus and keyboard:** keep focused controls visible, preserve meaningful focus order and restoration, and provide keyboard operation. Use the stronger product goal of fully visible active fields/actions where practical, while distinguishing it from WCAG's minimum partially visible focus requirement. See [Focus Not Obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) and [Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html).
- **Dragging alternatives:** retain keyboard alternatives and a non-dragging single-pointer route where required. Keyboard support alone does not establish the pointer alternative. Chat remains non-draggable. See [Dragging Movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html).
- **Motion and content:** respect reduced motion; preserve text selection, IME, Enter/Shift+Enter behavior, scroll ownership, live saved/failed state, and draft recovery. No animation may gate the ability to act.

Meeting this proposed checklist in fixtures is not a blanket WCAG conformance claim for the application.

### 7. Custom engineering that the foundation needs

**A. One geometry vocabulary.** Give measurements an explicit space and purpose: canvas footprint, transformed painted rectangle, screen overlay obstacle, or interaction target. Prefer typed helpers/adapters at the existing geometry owners over component-local conversion formulas.

**B. Different obstacle rules for placement and camera focus.** New-content placement avoids the chat and other nodes in canvas coordinates. Camera focus avoids fixed screen chrome in screen coordinates. A world-anchored chat moves with the camera; treating its old screen rectangle as a permanently fixed obstacle can produce incorrect focus decisions. Reconcile [focus-viewport.ts](../../src/lib/workspace-canvas/focus-viewport.ts), [use-research-placement.ts](../../src/features/workspace-particles/hooks/use-research-placement.ts), and [research-visible-placement.ts](../../src/features/workspace-particles/lib/research-visible-placement.ts) at their actual owners. Do not introduce automatic repulsion or move existing manually placed nodes to resolve an overlap.

**C. Consistent measurement.** Use real painted bounds for visibility; layout dimensions for content fit; full connector/assignment bounds where layout requires them. Coalesce ResizeObserver/MutationObserver work, invalidate on relevant content or surface changes, and avoid measure → setState → measure loops. Preserve React Flow handle updates and the existing camera-intent cancellation fence.

**D. Stable motion and anchoring.** Position the Return control using deliberate docking rules and hysteresis, not repeated hover-driven destination changes. Separate camera-following placement from hover/focus label animation. Audit stale obstacle snapshots, inline/perimeter switching, animation interruption, and fixed-size assumptions before attributing the reported jitter to one cause.

**E. Performance boundaries.** Let the scene transform handle panning/zooming where possible. Keep node types/callbacks stable and avoid subscriptions to whole node/edge collections for presentation-only decisions. Use [React Flow's performance guidance](https://reactflow.dev/learn/advanced-use/performance). Compare against an existing representative large-board fixture before setting or changing any performance budget; the small three-node browser case is not performance qualification.

### 8. First interaction pilot: Return control

The user's latest report is retained as a concrete follow-up while this planning work finishes:

- Compact arrow at rest; on hover, morph to visible lowercase `return`. Provide an equivalent label treatment on keyboard focus and preserve the accessible name `Return to chat`.
- Use the existing compact desktop visual role as the starting candidate, instead of an always-large circular desktop control. Preserve a usable touch target without depending on hover.
- Keep its anchor stable while the label changes. Expand toward available interior space, account for the maximum expanded footprint in docking checks, and avoid invisible pointer-blocking regions over nearby nodes.
- Use one restrained width/label transition; exact duration is calibrated against the existing motion system. Reduced motion uses an immediate state change. Avoid blanket `transition-all`, continuous spring chasing, or competing hover and viewport position animations.
- Return keeps the current canvas zoom, focuses the same input, and preserves the draft. User pan/wheel input can interrupt a camera transition without snapping back later.

Acceptance: stable at edges/corners and around open panels; no oscillation while hovering, focusing, or continuously panning; visible `return` label without clipping; no accidental node movement; no lost focus/draft. Capture a short interaction trace only to resolve the reported motion question. This proposal records the desired behavior; it does not claim that the jitter is diagnosed or fixed.

With a stationary viewport and unchanged obstacles, the docking anchor must stay stationary after settling. Hover/focus may change the label's presentation, but must not initiate a new camera movement or cause repeated inline/perimeter switching. These are behavioral assertions for the pilot, not screenshot-only checks.

### 9. Build order and review gates

These are proposed implementation stages, not an autonomous assignment queue. P10 allocates additional whole files before code work. The existing UI owner can prepare reviewable changes within its actual reservations; source owners retain their feature/state contracts.

| Stage | Observable deliverable | Likely existing owners/files | Exit evidence |
| --- | --- | --- | --- |
| 0. Establish the comparison baseline | One compact inventory of six representative surfaces: chat, a native note/objective, form/collection, legacy organization card, focused editor, and screen controls. Record authored size, rendered size, typography, target bounds, content growth, and coordinate space. | This contract; current fixtures and affected source owners. | Named source-to-PRD discrepancies; screenshots/measurements only for unresolved visual questions. No full app audit or new documentation hierarchy. |
| 1. Consolidate semantic roles | Existing values gain one authoritative mapping and scoped CSS/typed geometry access. Legacy recipes retain their current dimensions. | `particle-size.ts`, current `.particle-ui` adapter/foundation, existing theme and frame owners; exact files allocated first. | No unexplained visual drift; aliases agree with typed geometry; no board revision/state write on render, pan, resize, or theme change. |
| 2. Prove a real interaction | Stabilize and size the Return control using those roles, with its requested hover/focus morph. Use the same comparison to decide readable-chat behavior and a chat footprint candidate. | Allocated `workspace-canvas-chat.tsx`, existing chat geometry helper and focused browser spec; additional files require allocation. | User review of motion/proportions; target/focus/reduced-motion/pan interruption evidence. An urgent bounded Return fix may precede token extraction using the retained A7 roles; it does not need to wait for a global migration. |
| 3. Integrate the chat recipe | Chat uses the shared footprint/type/control/bounds rules; remove the independent multiplier only when the recipe reproduces the intended prominence and behavior. | Chat/composer presentation owners and placement/focus owners. | Existing pan/zoom/non-drag/Return/draft/placement cases pass; measured readable editing path; no screen-fixed regression or state duplication. |
| 4. Prove cross-family reuse | One native particle and one legacy organization card share shell/type/spacing roles through compatibility adapters. | Node-frame, native Particle, and organization card owners. | Existing saved dimensions/positions and preview/editor behavior preserved; one bounded visual comparison per family. |
| 5. Migrate remaining families | Adopt the proven recipes in content-aware order: forms/collections/calendar/images, then remaining legacy cards. | Each current family owner. | Per-family content/resize/handle/scroll checks; no blanket conversion of saved size enums or historical widths. |
| 6. Make the foundation durable | Document which roles each consumer uses, retire superseded aliases after final consumer migration, and extend existing guards only for demonstrated recurring drift. | Existing UI contracts and existing quality-check owners. | New components can follow one contract; final combined checks and affected visual references; canonical checkpoint linked by P10. No new scheduler, token service, or parallel gate. |

Do not promise a broad migration schedule from this document. Use elapsed work and concrete dependency findings from stages 0–2 to estimate the remaining families. A different commit hash alone does not require repeating unchanged evidence.

### 10. Decisions before behavior changes

| Decision | Recommendation | What must be demonstrated |
| --- | --- | --- |
| Which source defines the visual language? | Current PRD Appendix A7, existing theme and scoped adapters. | Explicit mapping of alpha reference/runtime differences; no global font/theme replacement. |
| What is chat's normal footprint? | Compare the current larger chat against 1024- and 816-unit grid-derived widths; select by task and screen fit. | Input, transcript, controls, and neighboring particles reviewed together, not width alone. |
| How is tiny canvas content edited? | Existing explicit readable editor/inspection behavior; prototype the chat equivalent before deciding. | Keyboard/touch access, one draft/conversation state owner, camera preserved, no surprise zoom or new compulsory modal. |
| What does Return look and feel like? | Compact desktop arrow, hover/focus `return`, touch-safe interaction, stable docking. | The specific jitter/oversize report is reproduced or bounded; transition and hit regions remain stable. |
| How do legacy boards adopt the system? | Compatibility recipes first; explicit per-family visual changes later. | Stored size names, widths, locked/manual coordinates, source IDs, and edges are not silently rewritten. |

### 11. Validation strategy

Use the existing fixture/test infrastructure. Define the affected interaction before running checks; do not add a Cartesian browser matrix or tests that merely mirror token literals.

| Dimension | Representative evidence |
| --- | --- |
| Screen/layout | 320px narrow, 390px touch, 1440px desktop, and one 2560px wide comparison. Choose only relevant combinations for each changed surface. |
| Canvas zoom | Normal lower boundary 0.2, working fixture 0.5, reference 1, upper boundary 1.25; guide-stack 0.05 is a separate overview smoke if affected. Include continuous trackpad/wheel movement, not only final screenshots. |
| Browser/text zoom | 200% text resize; 400% browser zoom/320 CSS-pixel reflow for non-spatial UI; user text-spacing overrides. Device emulation does not substitute for browser zoom or native touch/keyboard acceptance. |
| Content | Empty, short, long/wrapped text, unbroken IDs/URLs, long translated labels, mixed-direction content where supported, populated transcript, form/table, and natural-ratio image. Test relevant content, not every preset in every mode. |
| Interaction | Keyboard and pointer, coarse/hybrid input, hover/focus/touch, IME, reduced motion, input scrolling, node drag versus text selection, offscreen Return, and interrupted camera movement. |
| Geometry | Actual transformed chat/particle/overlay bounds, clear new-content placement, visible focused fields/actions, safe menus/handles, nonoverlapping interaction regions. |
| Persistence/collaboration | Presentation-only changes leave canonical state unchanged; explicit resize/save follows the existing writer; reload retains positions, sizes, drafts, and history. If provider/context parenting changes, rerun the affected workspace/account switch and late-response isolation cases. |
| Appearance | Light/dark, effective contrast over images/translucency, one small and one larger density, no clipped focus rings or enlarged text. |
| Performance | Compare the same representative large-board scene before/after; no new pan-driven persistence, whole-tree subscriptions, or measurement feedback loops. Record any new regression before changing a budget. |

Reuse these actual checks where affected: `tests/acceptance/workspace-node-frame-contract.test.ts`, `workspace-particle-creation-placement.test.ts`, relevant resize/geometry cases, and `tests/browser/workspace-ai/new-objective.spec.ts`. The latest chat sizing slice passed two focused browser cases in 36.7s, plus scoped lint; that narrow proof does not establish the full matrix or accessibility compliance.

Finish each cohesive edit before its final relevant regression group. Run live browser checks before heavy maintenance; use affected lint/behavior checks during development. P10 batches final combined TypeScript, relevant guards, and the canonical graph update after integration. Update only affected intentional visual baselines after review; preserve thresholds and existing required hosted CI/review/release gates. Documentation-only planning needs diff/link review, not application suites or provider calls.

### 12. Preservation, adoption, and completion

No new database schema, geometry migration, user preference, paid call, or AI activation is needed to establish the foundation. No token changes may reinterpret existing size enums, round user coordinates to the new grid, repack a board, reseed a workspace, or change source authority. DOM measurement updates React Flow's view internals; canonical persistence remains behind the existing explicit authorized mutation paths.

Use small local commits per usable interaction or migrated family. Keep visual-policy changes separable from source/persistence changes. A rollback restores the previous presentation recipe without deleting sources, losing drafts, or rewriting a saved layout.

The foundation is ready for broader adoption when:

- The shared roles, units, coordinate spaces, and content-growth rules are documented and consumed by the chat plus representative native and legacy nodes.
- Typography, proportions, target sizes, focus, and zoom behavior are demonstrated together, including an explicit readable-editing path.
- The Return pilot satisfies the user's motion/size/hover request without introducing camera or interaction regressions.
- Existing boards and draft/history/access boundaries remain intact; affected checks and user visual review pass.
- Remaining legacy exceptions have named owners and reasons; new consumers do not create another private sizing scheme.

**Next proposed usable slice:** baseline the Return control in the existing fixture, confirm compact/expanded target bounds and docking behavior, and prepare that one interaction for review. The remainder of this foundation stays staged behind its dependencies and ownership decisions. P10 records this plan and later implementation evidence in the existing canonical checkpoint.

## Unified Particle sizing and reordering plan

**November 30, 2026 · In implementation in the unified-delivery worktree serving localhost:3190.** This is the implementation plan for the canvas Particle system. The November 17 foundation above remains the reference for shared spacing, readability, and coordinate systems. Current preview behavior supplies the baseline where the older proposal describes a different UI.

### Product contract

Every product item on the canvas uses one Particle shell, one capability model, and one dimension resolver. A photo, Person, Files, Resources, and an objective can have different content and useful actions. The canvas, sidebar, library, keyboard, and touch controls use the same declared capabilities for each placement. React Flow projects the placements and relationships. Each feature continues to own its source data, access checks, and content editing.

| Approach | Trade-off |
| --- | --- |
| **Recommended: converge behind one Particle shell and placement contract, one family at a time** | Makes each cutover testable and reversible. Existing placements can keep their IDs, source owners, and save paths through adapters. |
| Add shared styling to the existing renderers | Improves visual consistency quickly. The separate sizing, menu, and drag behaviors would still drift. |
| Replace every canvas record and writer together | Gives uniform storage earlier. It would combine migrations for shared boards, personal viewers, and source-backed content in one risky cutover. |

Use the existing Particle registry and graph runtime as the starting point. A Particle definition declares a canonical content kind, body, size policy, and supported actions. A placement carries a stable ID and source reference, size choice, position or group membership, and revision where the existing owner supplies one. Content identity and placement identity stay independent so one file can be viewed personally, pinned on a shared board, or deliberately duplicated without copying the original. Route source mutations through their existing authorized writers. Resolve the same placement actions from both its canvas and navigation row, even while its card is offscreen. Retain feature-specific menus through shared action definitions, and make permissions and pending state explicit.

### Widget sizes

Reuse the existing 192-unit cell and 16-unit gutter. Calculate a span as `cells × 192 + (cells − 1) × 16` in each axis. Keep the current serialized keys and use their spans for the new shared geometry.

| Size | Span | Footprint | Content |
| --- | --- | --- | --- |
| Small | 1 × 1 | 192 × 192 | Essential information and a primary action where it fits. |
| Medium | 2 × 1 | 400 × 192 | A summary with room for a useful preview. |
| Large | 2 × 2 | 400 × 400 | Details, with the existing open or edit path available. |
| Extra large | 4 × 2 | 816 × 400 | A wider overview for tables, calendars, or collections that benefit from it. |

Every Particle declares a default and the sizes its content can use. Show the same choices in the Size menu and drag-resize preview. Measure the card, caption, and hit targets consistently across placement, selection, and focus. Size determines content density. Zoom changes the camera while screen-space menus and coarse-pointer targets remain usable. Preserve existing content scrolling, keyboard focus, and readable expand/edit surfaces. [Apple widget families](https://developer.apple.com/design/human-interface-guidelines/widgets)

Use explicit sizing policies for content that needs them. Photos keep their width presets and natural ratio. Reserve a stable footprint while dimensions load and use the same photo body for Files, dropped photos, and documents that resolve to images. Inside groups, reserve whole cells around measured photo bounds while preserving the visible ratio. Files keeps its current grid choices, item-count limits, and paging through the same dimension interface. Current legacy sizes and custom widths render as saved until an explicitly approved resize or conversion. [Native sizing](../../src/features/workspace-particles/lib/particle-size.ts) · [Files sizing](../../src/features/workspace-particles/dashboard-widgets.ts)

### How particle sizes and group behavior fit together

The current group frame already uses the Particle grid. Each extra row or column adds 208 canvas units, with a 10-unit frame inset on each side. Group resizing uses the member bounds as its minimum and preserves each member's size and position. Native Particle resizing saves the selected size through a separate path. Normal group interactions should use these paths together when a resize can displace peers in one safe save. [Group frame geometry](../../src/lib/workspace-canvas/group-frame.ts) · [Particle resize](../../src/features/workspace-particles/hooks/use-particle-resize.ts)

| Operation | Existing behavior to preserve | Unified behavior in the normal workspace |
| --- | --- | --- |
| Resize a Particle | Preserve today's size choices and placement behavior. The group outline encloses the resulting member bounds. | Preview the proposed span and shift only affected, movable members. Within the saved frame, displace only members that can save together. Where an existing resize can expand the frame or a drop uses another writer, retain that valid path. |
| Resize a group | Retain the existing frame grip, keyboard controls, saved bounds, and minimum member extents. | Work in whole rows and columns. Changing the frame changes capacity. Keep member sizes and positions, and show the smallest frame that encloses them. |
| Move a group | The frame and its members translate together, preserving their offsets. | Use the same translation and magnetic alignment. Reorder only on an explicit member operation. |
| Enter, leave, or ungroup | Retain hover-to-enter, library placement, keyboard insertion, and existing ungroup behavior. | Show the full proposed footprint and resulting peer positions before saving. Validate permissions, membership, and space at release. Preserve existing valid drops while approval for changed rules is pending. |

Example: a three-column, two-row frame is 628 × 420 canvas units. Using nominal footprints, a Large Particle occupies 2 × 2 cells and leaves one column for Small Particles. If a member grows, the preview must account for its new span, caption, and adjacent members before release. Photos with natural aspect ratios reserve enough cells for their measured footprint. Measure once per relevant size change and use those bounds for the frame, drop preview, magnetic alignment, and focus.

The group pilot checks Home and a user-created group, mixed and natural-ratio sizes, group and member resize, frame translation, full and locked groups, and commit, cancel, undo, and reload. Obtain approval for any proposed change to existing valid drops or automatic frame expansion before implementing it.

### Apple-style movement inside a group

Keep the current free canvas, magnetic alignment, multi-selection translation, and existing group entry and exit behavior. Use live displacement in existing groups through the normal controls. Prefer the unified operation when it can be saved atomically. Keep the existing valid outcome when an operation needs a different writer or the proposed arrangement cannot fit. Use the same destination resolver for pointer, touch, keyboard, menu moves, and library placement. Start from the current group insertion and magnetic geometry code. [Group insertion](../../src/lib/workspace-canvas/group-insertion.ts) · [Magnetic placement](../../src/lib/workspace-canvas/magnetic-placement.ts)

| Gesture phase | Behavior |
| --- | --- |
| Lift | Capture stable item IDs, current positions and sizes, allowed destinations, lock state, and revisions. Show a lifted preview with the selected footprint. |
| Move or resize | Snap to a candidate footprint and show the destination outline. Reflow only affected peers, using stable row order and a stable ID tie-break. Treat locked items as obstacles. Update immediately after entering a distinct slot. Apply a small boundary tolerance to suppress oscillation. Keep the existing hover-to-enter behavior for nearby groups. |
| Release | Revalidate the displayed destination and commit size, position, membership, any approved frame change, and displaced peers as one undoable layout operation where they share an authorized writer. Save only the accepted change. |
| Cancel or conflict | Escape, pointer cancellation, invalid drop, or a failed save clear the preview. Restore the last confirmed layout. Rebase once against fresh state only when the same destination intent is still valid and saved edits remain intact. Otherwise show the conflict and leave the authoritative state in place. |

Offer a non-drag Move or Size action, screen-reader destination announcements when the slot changes, and reduced-motion feedback. Keep keyboard focus on the moved Particle after commit or cancellation. For a displacement spanning independent stores, prove the existing writer can commit the whole operation consistently before enabling it. Carry forward every existing valid drop and its personal or shared placement scope. Coach House owns the slot rules, hover timing, and motion constants. [SwiftUI reorder containers](https://developer.apple.com/documentation/swiftui/reordering-items-in-lists-stacks-grids-and-custom-layouts) · [UIKit cadence](https://developer.apple.com/documentation/uikit/uicollectionview/reorderingcadence-swift.property) · [Apple drag-and-drop guidance](https://developer.apple.com/design/human-interface-guidelines/drag-and-drop)

### Performance budget

Capture the same signed-in Board scene and dense fixture before and after. Measure the initial Board and chat requests, first usable canvas, drag/resize frame time, rendered bodies per slot change, and writes per operation. Use a 100-placement fixture with mixed sizes and a representative group, plus desktop Chromium and touch WebKit. Compare at two working zoom levels with fixed viewport, throttle, and data, reporting the median of five runs. Proposed pilot targets are p95 frame intervals at or below 20 ms on the desktop reference and 33 ms on the touch reference, zero writes during drag or cancellation, one authorized layout operation per successful release, and no added Board startup requests. Record baseline and reference hardware before treating timing targets as gates.

- Index measured bounds by group and cache them until the relevant layout, membership, or permissions change. Resolve destinations at most once per animation frame and recalculate peer offsets only when the slot or size changes.
- Render movement with transforms and preserve the identity of unaffected nodes and edges. Update edge endpoints only for moved or resized particles. Avoid layout reads inside pointer processing and full-board routing during a gesture.
- Cull offscreen bodies while keeping their geometry and actions available. Keep active editors and drafts mounted where current behavior requires it. Reuse scoped source reads and keep image and document loading tied to visibility and access changes.

### Delivery order and evidence

| Slice | Reviewable outcome | Evidence required |
| --- | --- | --- |
| 1. Photo | A single photo body, preview/fullscreen path, size resolver, and capability definition cover uploads, Files, and library placement with or without known dimensions. | Portrait and landscape, late dimensions, private access and source removal, keyboard open/close, no lost note drafts or chat input, saved photo layout and personal viewer reload. |
| 2. Group movement | A mixed group can reorder and resize with live displacement, then save and undo one operation. Existing free placement continues to work. | Preview equals saved result, stable nearby groups and locked items, multi-select, touch and keyboard, Escape and invalid drop, stale concurrent revision, reload, and benchmark against baseline. |
| 3. Remaining Particle families | Native bodies, Files/Team/Objectives/Activity, Person, and the four retained tools use the same shell, sizing, actions, and placement mechanics. Contextual lessons, onboarding, and objective steps use the same projection where their current actions allow. | Per family, verify existing create/open/edit/placement and permissions. Retain grouping, links and handles, Files paging and reordering, publication and revocation, chat attachments, and the same native saved source from AI output through canvas reload. |
| 4. Remove duplicate paths | One product-level React Flow node registration projects Particles. Retire duplicate bodies, menus, and converters once their consumers pass parity. Relationship semantics and source-owned records remain intact. | Saved legacy boards reopen with the same IDs, positions, sizes, visibility, links, and source access. Roll back each local cutover independently. Run affected browser, lint, type, graph, and applicable release checks. |

### Approval before behavior changes

If an edit could break, remove, or materially change existing functionality, stop before that edit and ask Caleb. Show the specific current behavior, the proposed behavior with an example, the risk, and a preservation option. This applies especially to changing saved dimensions, repacking existing groups, altering resize or drop rules, merging viewer records, changing personal/shared scope, removing a live entry point, and changing content, link, or access semantics. Retain the existing behavior while approval is pending. Caleb directed that arrangement be part of the normal workspace with no preview or per-group switch. Converting saved dimensions or changing a previously valid drop still requires review.

Use the existing Particle, Board, and browser suites. The preceding read-only scan passed 132 targeted tests. The signed-in Board and new behavior need their own acceptance evidence. Where a family has a different writer, verify through its normal save and reload path. Record results here after each usable slice and keep the monthly log to a pointer. Continue from the execution checkpoint below.

### Execution checkpoint

#### Canvas Particle registry

Editable Board tools and the Team, Objectives and Activity dashboard Particles expose the existing bottom-right resize grip on hover, focus and selection. Drag release and keyboard arrows select from their supported presets through the existing size writers. Organization supports Medium and Large. Files retains its tile-grid control.

The [kind registry](../../src/features/workspace-particles/lib/canvas-particle-kinds.ts) maps a placement's content to a stable kind. Its source selects the existing editor and storage owner. The [catalog](../../src/features/workspace-particles/lib/canvas-particle-catalog.ts) describes each valid kind/source pair, including sizing, operations and current library presets. Relationships connect placements. Groups contain them.

Chat plan previews and new plan placements translate saved plan item kinds through the [Particle plan mapping](../../src/features/workspace-particles/lib/plan-particle.ts). Notes, draft forms, and authored budget tables use their registered public kind and default width. Source-linked tables retain a summary until the authorized viewer opens them. A standalone structured email draft keeps its subject and body in the chat Email Particle. Saving it creates a private native document with an email content marker. Add to canvas saves any reviewed edits and places a reference to the same document in the shared board graph. Chat, the shared placement and the personal Files viewer use the same email body component. Opening a shared placement loads the current authorized subject and body. Previously saved unmarked documents retain their original kind. Each frame reports the public kind in `data-particle-kind`. Graph-backed frames also expose the underlying record type in `data-particle-storage-type`.

| Source | Active canvas kinds |
| --- | --- |
| Content and people | Table, Form, Image, Notes, Document, Email draft, Person |
| Board tools | Organization, Resources, Tasks, Fiscal Sponsorship |
| Dashboard | Team, Objectives, Activity, Files |

The active catalog contains 15 kinds. Groups and connections are separate canvas objects. Tools offers Table, Form, Image and Notes as creation presets. Objective and opportunity records still support the Work list and plans. The setup guide opens Accelerator lessons through the Accelerator window.

Native presets, image widths, Board presets, the Files tile grid and content-sized viewers declare the dimensions their existing controls can produce. Group arrangement consumes the full scene, including viewer obstacles. Signed-in interactive review remains with Caleb on localhost:3190. Full TypeScript passed with the 8 GB Node heap. The canvas registration and catalog suites passed 11 checks, the active preset suite passed 67, and the capability, sizing, group geometry and Accelerator layout suites passed. The legacy Board layout suite reproduced the same 24 failures with the prior sizing module.

- The workspace registers one canvas item type, `particle`. The source adapters supply its content kind and existing feature body. Uploads, Files images, and saved image documents resolve to the same `image` kind. Edges continue to represent relationships. Canvas menus and sidebar menus share one subscription per mounted placement. Existing content components and size recipes retain their feature capabilities.
- Native widget sizes and group frame extents share the grid arithmetic. Normal native group drag, Alt+Arrow, the Size menu, and the Particle resize grip use the same arrangement resolver. It previews displaced peers and writes one exact-revision graph batch when the whole result fits within the same frame and writer. Source-specific placement writers continue to handle their existing interactions.
- Uploaded, Files, and retained document photos share the same media renderer and fullscreen primitive. Existing access, retry, fixed document preview dimensions, and original links were checked. Group actions remain reachable above selected cards.
- Verification includes 89 combined acceptance tests, 67 photo/file acceptance tests, three photo/note Chromium cases, six existing group Chromium/WebKit checks, and native group drag, Escape, keyboard, reload, resize batch and undo in both browser engines. WebKit used keyboard activation for the Size menu in the fixture. A synthetic pure resolver benchmark hit 0.77 ms p95 across 4,950 calls with 100 mixed-size members. It excluded browser rendering and network.
- Full TypeScript passed before the final frame-preservation safeguard. The final safeguard passed all four focused Chromium and WebKit cases. The existing canvas view lint findings were reproduced against the pre-change source.
- Remaining acceptance includes signed-in Board behavior, native touch and resize grip in-browser, and the full browser and startup performance comparison. Caleb owns interactive drag and resize acceptance on localhost:3190. Independent note and form placement, personal viewers, and automatically positioned tools continue through their respective existing writers. Replacing compatibility identities or changing existing access or layout behavior still needs explicit review.

- Mixed groups containing native Particles, dashboard widgets, and manually positioned Board tools now use the same arrangement path. The existing Board compare-and-swap writes affected Board offsets and the graph together. A confirmed receipt updates the current Board and its saved baseline together, and undo and redo retain the exact Board position preconditions. Legacy automatic placement and source-specific saves retain their existing behavior. The mixed compare-and-swap regression, 41 existing persistence cases, and 44 focused history and action cases passed. Interactive testing is with Caleb.
- Team, Objectives, and Activity use the native Particle Size menu and grid dimensions. Original size restores the prior footprint. Their saved size choices merge independently from position and membership updates. Larger sizes use available space in the group. Files still uses its content-aware tile dimensions. Scoped ESLint and the size-reset persistence regression passed. The test spent 134 of 136 seconds importing the suite. Caleb owns interactive review. The graph refresh for this slice is queued behind the existing update in session 78048.
- Team, Objectives, and Activity now use the existing group resolver from the Size menu. When the requested footprint fits the current frame, the Board atomically commits the widget size and displaced peers and returns a combined undo receipt. Independent viewers count as obstacles. The existing clear-space resize path covers choices outside a group or beyond its current frame. Interactive review is with Caleb. Graph refresh session 79694 is queued after the previous refresh.
