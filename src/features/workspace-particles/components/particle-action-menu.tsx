"use client"

import { useRef } from "react"
import PencilIcon from "lucide-react/dist/esm/icons/pencil"
import ExpandIcon from "lucide-react/dist/esm/icons/expand"
import CopyIcon from "lucide-react/dist/esm/icons/copy"
import LockIcon from "lucide-react/dist/esm/icons/lock"
import UnlockIcon from "lucide-react/dist/esm/icons/lock-open"
import MinusIcon from "lucide-react/dist/esm/icons/minus"
import ShareIcon from "lucide-react/dist/esm/icons/share-2"
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { supportedParticleSizes, resolvedParticleSize } from "../lib/particle-size"
import { ParticleSizeMenu } from "./particle-size-menu"
import type { ParticleNodeData } from "./particle-node"
import { ParticleMenuOverlay } from "./particle-menu-overlay"

const ITEM = "min-h-9 rounded-lg px-2.5 gap-2.5 [@media(hover:none)]:min-h-11"

export function ParticleActionMenu({
  data,
  selected,
  onPreview,
}: {
  data: ParticleNodeData
  selected: boolean
  onPreview?: () => void
}) {
  const { particle, onAction, editable } = data
  const openingInspector = useRef(false)
  const disabled = !editable || !onAction
  const independentNote = particle.type === "activity" && particle.data.widget?.kind === "notes" && particle.data.widget.source.kind === "organization_note"
  const hasDataView = particle.type === "activity" && particle.data.widget?.kind === "data_view"
  const Lock = particle.locked ? UnlockIcon : LockIcon
  const sizes = supportedParticleSizes(particle)
  const size = resolvedParticleSize(particle)
  if (!(data.menuCanEdit ?? editable))
    return (
      <ParticleMenuOverlay
        title={particle.title}
        selected={selected}
        onOpen={() => { openingInspector.current = false }}
        onCloseAutoFocus={(event) => {
          if (onPreview || openingInspector.current) event.preventDefault()
        }}
      >
        {onPreview && <DropdownMenuItem className={ITEM} onSelect={onPreview}>
          <ExpandIcon aria-hidden />
          Full screen
        </DropdownMenuItem>}
        {(hasDataView || !onPreview) && <DropdownMenuItem className={ITEM} onSelect={() => {
          openingInspector.current = true
          data.onOpen(particle.id)
        }}>
          <ExpandIcon aria-hidden />
          View details…
        </DropdownMenuItem>}
      </ParticleMenuOverlay>
    )
  return (
    <ParticleMenuOverlay
      title={particle.title}
      selected={selected}
      onEdit={() => data.onOpen(particle.id)}
      onOpen={() => {
        openingInspector.current = false
      }}
      onCloseAutoFocus={(event) => {
        if (openingInspector.current) event.preventDefault()
      }}
    >
      <DropdownMenuGroup>
        {onPreview && (
          <DropdownMenuItem
            className={ITEM}
            onSelect={() => {
              openingInspector.current = true
              onPreview()
            }}
          >
            <ExpandIcon aria-hidden />
            Full screen
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          className={ITEM}
          onSelect={() => {
            openingInspector.current = true
            data.onOpen(particle.id)
          }}
        >
          <PencilIcon aria-hidden />
          Edit details…
        </DropdownMenuItem>
        <DropdownMenuItem
          className={ITEM}
          disabled={disabled || independentNote}
          onSelect={() => void onAction?.(particle.id, "duplicate")}
        >
          <CopyIcon aria-hidden />
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem className={ITEM} disabled={independentNote} onSelect={() => {
          openingInspector.current = true
          data.onOpen(particle.id, { view: "share" })
        }}>
          <ShareIcon aria-hidden />Share…
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <ParticleSizeMenu sizes={sizes} value={size} disabled={disabled || particle.locked}
          onSelect={choice => { void onAction?.(particle.id, `family_${choice}`) }} />
        <DropdownMenuItem
          className={ITEM}
          disabled={disabled}
          onSelect={() =>
            void onAction?.(particle.id, particle.locked ? "unlock" : "lock")
          }
        >
          <Lock aria-hidden />
          {particle.locked ? "Unlock position" : "Lock position"}
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        className={ITEM}
        disabled={!(data.canRemove ?? editable) || !onAction}
        onSelect={() => void onAction?.(particle.id, "remove")}
      >
        <MinusIcon aria-hidden />
        Remove from canvas
      </DropdownMenuItem>
    </ParticleMenuOverlay>
  )
}
