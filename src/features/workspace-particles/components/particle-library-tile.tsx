"use client"

import { ParticleButton as Button } from "@/components/ui/particle-ui"

import { ParticleLibraryDragSource } from "./particle-library-drag-source"
import { InertPreview } from "@/components/shared/inert-preview"

import { ParticleAddControl } from "./particle-add-control"
import type { ReactNode } from "react"
import MinusIcon from "lucide-react/dist/esm/icons/minus"

import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { ParticleMenuOverlay } from "./particle-menu-overlay"

import { WORKSPACE_LIBRARY_ENTRY_TYPE } from "@/lib/workspace/library-entry-drag"
import { type ParticleDrag } from "../lib/particle-placement"

export type ParticleLibraryTool = {
  id: string
  title: string
  subtitle: string
  libraryEntryId?: string
  visible: boolean
  icon?: ReactNode
  preview: ReactNode
  drag: ParticleDrag
  onPlace: (visible: boolean) => void
}

export function ParticleLibraryTile({
  title,
  visible,
  preview,
  libraryEntryId,
  drag,
  onPlace,
  disabled,
}: ParticleLibraryTool & { disabled: boolean }) {
  return (
    <li
      className={
        visible
          ? "border-border flex items-center justify-between gap-3 rounded-2xl border border-dashed px-4 py-2"
          : "mb-3 break-inside-avoid"
      }

    >
      {!visible && (
        <ParticleLibraryDragSource
          disabled={disabled}
          getItem={() => ({
            request: { kind: "existing", drag },
            libraryFile: libraryEntryId ? { type: WORKSPACE_LIBRARY_ENTRY_TYPE, id: libraryEntryId } : undefined,
            title,
            preview,
          })}
          className="relative data-[draggable=true]:cursor-grab"
        >
          <InertPreview>{preview}</InertPreview>
          <ParticleAddControl
            title={title}
            disabled={disabled}
            onAdd={() => onPlace(true)}
          />
        </ParticleLibraryDragSource>
      )}
      {visible && (
        <div className="flex w-full items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="py-1 text-sm font-medium break-words">{title}</p>
            <p className="text-muted-foreground text-xs">On canvas</p>
          </div>
          <Button color="secondary" uniform
            size="lg"
            variant="ghost"
            className="size-11 shrink-0 rounded-full"
            disabled={disabled}
            aria-label={`Remove ${title} from canvas`}
            onClick={() => onPlace(false)}
          >
            <MinusIcon aria-hidden />
          </Button>
        </div>
      )}
    </li>
  )
}

export function ParticleRemoveControl({
  title,
  onRemove,
  disabled = false,
}: {
  title: string
  onRemove: () => void
  disabled?: boolean
}) {
  return (
    <ParticleMenuOverlay title={title}>
      <DropdownMenuItem
        disabled={disabled}
        onSelect={onRemove}
        className="min-h-9 gap-2.5 rounded-lg px-2.5 [@media(hover:none)]:min-h-11"
      >
        <MinusIcon aria-hidden />
        Remove from canvas
      </DropdownMenuItem>
    </ParticleMenuOverlay>
  )
}
