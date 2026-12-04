"use client"

import type { ReactNode } from "react"

import { Tabs } from "@/components/ui/tabs"
import type {
  WorkspaceAcceleratorCardInput,
  WorkspaceAcceleratorCardRuntimeActions,
  WorkspaceAcceleratorCardRuntimeSnapshot,
  WorkspaceAcceleratorCardStep,
} from "@/features/workspace-accelerator-card"

import { WorkspaceBoardCanvasHeader } from "./workspace-board-canvas-header"
import { WorkspaceBoardCardFrame } from "./workspace-board-card-frame"
import { WorkspaceBoardFiscalSponsorshipCard } from "./workspace-board-node-static-cards"
import { WORKSPACE_CARD_META } from "./workspace-board-copy"
import type { WorkspaceBoardNodeData } from "./workspace-board-node-types"
import { WorkspaceBoardProgramsNodeCard } from "./workspace-board-node-card-programs-renderer"
import {
  WorkspaceBoardExecutionCard,
} from "./workspace-board-node-tool-cards"
import type { WorkspaceBoardExecutionTab } from "./workspace-board-node-tool-card-execution"
import type {
  WorkspaceCardOverflowAction,
  WorkspaceCardSize,
} from "./workspace-board-types"
import {
  renderAcceleratorTitleIcon,
  resolveAcceleratorHeaderDetails,
  resolveAcceleratorHeaderMeta,
} from "./workspace-board-node-card-accelerator-support"

export function renderWorkspaceBoardResolvedCard({
  cardId,
  cardMeta,
  comingSoonTitleBadge,
  acceleratorCardHref,
  acceleratorCardInput,
  canEdit,
  contentClassName,
  data,
  effectiveCardSize,
  executionActiveTab,
  executionHeaderMeta,
  frameFullscreenToggle,
  hideHeaderSubtitle,
  isCanvasFullscreen,
  onAcceleratorRuntimeActionsChange,
  onAcceleratorRuntimeChange,
  onExecutionTabChange,
  onProgramsCreateOpenChange,
  onRequestOpenAcceleratorStep,
  onSizeChange,
  presentationMode,
  programsCreateOpen,
  seed,
  shouldTrackEmbeddedAcceleratorRuntime,
}: {
  cardId: WorkspaceBoardNodeData["cardId"]
  cardMeta: (typeof WORKSPACE_CARD_META)[WorkspaceBoardNodeData["cardId"]]
  comingSoonTitleBadge?: ReactNode
  acceleratorCardHref: string
  acceleratorCardInput: WorkspaceAcceleratorCardInput
  acceleratorHeaderDetails: ReturnType<typeof resolveAcceleratorHeaderDetails>
  acceleratorHeaderMeta: ReturnType<typeof resolveAcceleratorHeaderMeta>
  acceleratorRuntimeActions: WorkspaceAcceleratorCardRuntimeActions | null
  acceleratorRuntimeSnapshot: WorkspaceAcceleratorCardRuntimeSnapshot | null
  acceleratorTutorialCallout: WorkspaceBoardNodeData["acceleratorTutorialCallout"]
  acceleratorTutorialInteractionPolicy: WorkspaceBoardNodeData["acceleratorTutorialInteractionPolicy"]
  canEdit: boolean
  communications: WorkspaceBoardNodeData["communications"]
  communicationsMenuActions: WorkspaceCardOverflowAction[]
  contentClassName: string | undefined
  data: WorkspaceBoardNodeData
  effectiveCardSize: WorkspaceCardSize
  executionActiveTab: WorkspaceBoardExecutionTab
  executionHeaderMeta?: ReactNode
  frameFullscreenToggle?: () => void
  hideHeaderSubtitle: boolean
  isCanvasFullscreen: boolean
  onAcceleratorRuntimeActionsChange?: (
    actions: WorkspaceAcceleratorCardRuntimeActions
  ) => void
  onAcceleratorRuntimeChange?: (
    snapshot: WorkspaceAcceleratorCardRuntimeSnapshot
  ) => void
  onAcceleratorTutorialActionComplete?: (
    mode?: "complete" | "complete-and-advance"
  ) => void
  onCommunicationsMenuActionsChange: (
    actions: WorkspaceCardOverflowAction[]
  ) => void
  onExecutionTabChange: (nextValue: string) => void
  onProgramsCreateOpenChange: (open: boolean) => void
  onRequestOpenAcceleratorStep: ({
    step,
    selectedLessonGroupKey,
  }: {
    step: WorkspaceAcceleratorCardStep
    selectedLessonGroupKey: string | null
  }) => boolean
  onRoadmapNavigatorCollapsedChange: (next: boolean) => void
  onSizeChange: WorkspaceBoardNodeData["onSizeChange"]
  presentationMode: boolean
  programsCreateOpen: boolean
  roadmapNavigatorCollapsed: boolean
  seed: WorkspaceBoardNodeData["seed"]
  shouldTrackEmbeddedAcceleratorRuntime: boolean
}) {
  if (cardId === "deck") {
    return (
      <Tabs
        value={executionActiveTab}
        onValueChange={onExecutionTabChange}
        className="flex min-h-0 flex-1 flex-col gap-0"
      >
        <WorkspaceBoardCardFrame
          cardId={cardId}
          title={cardMeta.title}
          subtitle={cardMeta.subtitle}
          titleBadge={comingSoonTitleBadge}
          tone="accelerator"
          titleIcon={renderAcceleratorTitleIcon()}
          hideTitle={false}
          hideSubtitle={hideHeaderSubtitle}
          headerMeta={executionHeaderMeta}
          size={effectiveCardSize}
          presentationMode={presentationMode}
          onSizeChange={(nextSize) => onSizeChange(cardId, nextSize)}
          fullHref={acceleratorCardHref}
          canEdit={canEdit}
          contentClassName={contentClassName}
          menuActions={undefined}
          editorHref={null}
          isCanvasFullscreen={isCanvasFullscreen}
          onToggleCanvasFullscreen={frameFullscreenToggle}
          fullscreenControlMode="overflow"
        >
          <WorkspaceBoardExecutionCard
            roadmapSections={
              data.organizationEditorData?.roadmapSections ??
              seed.roadmapSections
            }
            acceleratorInput={acceleratorCardInput}
            onRuntimeChange={
              shouldTrackEmbeddedAcceleratorRuntime
                ? onAcceleratorRuntimeChange
                : undefined
            }
            onRuntimeActionsChange={
              shouldTrackEmbeddedAcceleratorRuntime
                ? onAcceleratorRuntimeActionsChange
                : undefined
            }
            tutorialCallout={null}
            tutorialInteractionPolicy={null}
            onTutorialActionComplete={undefined}
            onRequestOpenStep={onRequestOpenAcceleratorStep}
          />
        </WorkspaceBoardCardFrame>
      </Tabs>
    )
  }

  if (cardId === "fiscal-sponsorship") {
    const fiscalActionRequest =
      data.ontologyActionRequest?.rootId === "fiscal-sponsorship" &&
      data.ontologyActionRequest.target.kind === "fiscal-phase"
        ? {
            id: data.ontologyActionRequest.id,
            phaseId: data.ontologyActionRequest.target.phaseId,
          }
        : null
    return (
      <>
        <WorkspaceBoardCanvasHeader
          canEdit={canEdit}
          onToggleCanvasFullscreen={frameFullscreenToggle}
          menuActions={[]}
        />
        <WorkspaceBoardFiscalSponsorshipCard
          organizationId={seed.orgId}
          actionRequest={fiscalActionRequest}
          applicationPrefill={
            data.organizationEditorData?.fiscalSponsorshipApplicationPrefill ??
            null
          }
          fiscalSponsorshipProjectId={
            data.organizationEditorData?.fiscalSponsorshipProjectId ?? null
          }
          fiscalSponsorshipWorkflowSummary={
            data.organizationEditorData?.fiscalSponsorshipWorkflowSummary ?? null
          }
          organizationName={
            data.organizationEditorData?.initialProfile.name ??
            seed.organizationTitle
          }
          programs={data.organizationEditorData?.programs}
        />
      </>
    )
  }

  if (cardId === "programs") {
    return (
      <WorkspaceBoardProgramsNodeCard
        canEdit={canEdit}
        cardMeta={cardMeta}
        contentClassName={contentClassName}
        data={data}
        effectiveCardSize={effectiveCardSize}
        frameFullscreenToggle={frameFullscreenToggle}
        hideHeaderSubtitle={hideHeaderSubtitle}
        isCanvasFullscreen={isCanvasFullscreen}
        onProgramsCreateOpenChange={onProgramsCreateOpenChange}
        presentationMode={presentationMode}
        programsCreateOpen={programsCreateOpen}
      />
    )
  }

  return null
}
