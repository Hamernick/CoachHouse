"use client"

import { ParticleButton as Button, ParticleTextarea as Textarea } from "@/components/ui/particle-ui"

import { Button as NoteButton } from "@/components/ui/button"
import { WorkspaceNoteExcerpt } from "@/components/workspace/workspace-note-excerpt"
import { WorkspaceDataViewsPanel } from "@/features/workspace-data-views"
import { ParticleFormPreview } from "./particle-form-preview"

import type { ParticlePreviewProps } from "./particle-preview"
import { ParticleModuleNotesEditor } from "./particle-module-notes-editor"
import { ParticleTablePreview } from "./particle-table-preview"

export function ParticleWidgetPreview({
  particle,
  editable,
  onEdit,
  onOpen,
  onNotesDraftChange,
  expanded,
}: ParticlePreviewProps) {
  if (particle.type !== "activity" || !particle.data.widget) return null
  const widget = particle.data.widget
  if (widget.kind === "data_view") {
    const target = { organizationId: particle.workspaceId, viewId: widget.viewId }
    return expanded
      ? <WorkspaceDataViewsPanel {...target} editable={editable} showTitle={false} />
      : <ParticleTablePreview key={`${target.organizationId}:${target.viewId}`} {...target} editable={editable} />
  }
  if (widget.kind === "form")
    return <ParticleFormPreview definition={widget.definition} description={particle.description} onBuild={editable ? () => onOpen() : undefined} />
  if (widget.kind === "notes") {
    if (widget.source.kind === "organization_note") return <Button color="secondary" size="lg" variant="ghost"
      onClick={() => onOpen()} aria-label="Open note" className="nodrag nopan nowheel h-auto min-h-32 w-full justify-start rounded-xl px-1 text-left">Open note</Button>
    if (widget.source.kind === "module")
      return (
        <ParticleModuleNotesEditor
          key={widget.source.moduleId}
          moduleId={widget.source.moduleId}
          readOnly={!editable}
        />
      )
    if (onNotesDraftChange)
      return (
        <Textarea size="2xl"
          aria-label="Draft notes"
          placeholder="Write a note…"
          value={widget.source.content}
          maxLength={20_000}
          disabled={!editable}
          onChange={(event) => onNotesDraftChange(event.currentTarget.value)}
          className="nodrag nopan nowheel max-h-64 min-h-32 resize-none overflow-y-auto rounded-xl border-0 bg-transparent px-1 pt-3 pb-2 shadow-none dark:bg-transparent"
        />
      )
    return (
      <NoteButton
        type="button"
        variant="ghost"
        onClick={() => onOpen()}
        aria-label={`Open ${particle.title}`}
        data-workspace-note-opener
        className="nodrag nopan flex h-auto min-h-0 w-full items-start justify-start rounded-lg p-0 text-left whitespace-normal hover:bg-transparent focus-visible:ring-inset"
      >
        <WorkspaceNoteExcerpt content={widget.source.content} />
      </NoteButton>
    )
  }
  return null
}
