"use client"

import { ParticleButton as Button } from "@/components/ui/particle-ui"

import { particleInspectionProps } from "./particle-surface"

import { InertPreview } from "@/components/shared/inert-preview"

import { ParticleLibraryDragSource } from "./particle-library-drag-source"
import { ParticleLibraryCardStack } from "./particle-library-card-stack"
import { ParticleAddControl } from "./particle-add-control"
import { useParticlePresetPlacement } from "../hooks/use-particle-preset-placement"
import type { Particle } from "../types"
import { useMemo, useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import {
  PARTICLE_LIBRARY_CARD_SHAPE,
  particleLibraryLayout,
} from "./particle-library-view"
import { ParticleCard } from "./particle-card"
import {
  buildParticlePreset,
  DEFAULT_PRESET_FIELDS,
  filterParticlePresets,
  type ParticlePreset,
} from "../lib/particle-presets"

export function ParticlePresetGallery({
  query,
  catalog,
  disabled,
  workspaceId,
  onSelect,
  onAdd,
  existingIds = [],
  children,
}: {
  children?: ReactNode
  catalog?: readonly ParticlePreset[]
  query: string
  disabled: boolean
  workspaceId: string
  onSelect: (preset: ParticlePreset, trigger: HTMLButtonElement) => void
  onAdd?: (particle: Particle) => Promise<boolean>
  existingIds?: readonly string[]
}) {
  const placement = useParticlePresetPlacement(workspaceId, onAdd, existingIds)
  const [notesDraft, setNotesDraft] = useState({ workspaceId, content: "" })
  const notesContent =
    notesDraft.workspaceId === workspaceId ? notesDraft.content : ""
  const presets = useMemo(
    () =>
      filterParticlePresets(query, catalog).map((preset) => ({
        preset,
        preview: buildParticlePreset(preset, {
          id: "00000000-0000-4000-8000-000000000001",
          workspaceId,
          now: "2026-10-12T00:00:00.000Z",
          title: preset.label,
          description: preset.hint,
          fields: {
            ...DEFAULT_PRESET_FIELDS,
            ...(preset.id === "notes" ? { body: notesContent } : {}),
          },
        }),
      })),
    [query, catalog, workspaceId, notesContent]
  )
  if (!presets.length && !children) return null
  return (
    <>
      <ul className={particleLibraryLayout()} aria-label="Available Particles">
        {presets.map(({ preset, preview }) => {
          const fields =
            preset.id === "notes" ? { body: notesContent } : undefined
          const title = preset.label
          const inlineNotes = preset.id === "notes"
          const card = (
            <ParticleCard
              controls={false}
              headerAction={
                onAdd ? <span className="size-8 shrink-0" aria-hidden /> : undefined
              }
              onNotesDraftChange={
                inlineNotes
                  ? content => setNotesDraft({ workspaceId, content })
                  : undefined
              }
              data={{
                particle: preview,
                editable: inlineNotes && !disabled && !placement.adding,
                onEdit: () => {},
                onOpen: () => {},
              }}
            />
          )
          return (
            <li
              {...particleInspectionProps(preview)}
              key={preset.id}
              className="mb-3 break-inside-avoid"
            >
              <ParticleLibraryCardStack
                enabled={Boolean(onAdd)}
              >
                {(getPlacement) => (
                  <ParticleLibraryDragSource
                    getPlacement={getPlacement}
                    disabled={disabled || placement.adding || !onAdd}
                    getItem={() => ({
                      request: {
                        kind: "preset",
                        particle: placement.prepare(preset, fields, title),
                      },
                      title: preset.label,
                      preview: (
                        <ParticleCard
                          controls={false}
                          onNotesDraftChange={inlineNotes ? () => {} : undefined}
                          headerAction={
                            <span className="size-8 shrink-0" aria-hidden />
                          }
                          data={{
                            particle: preview,
                            editable: inlineNotes,
                            onEdit: () => {},
                            onOpen: () => {},
                          }}
                        />
                      ),
                    })}
                    className={cn(
                      "relative h-full data-[draggable=true]:cursor-grab",
                      PARTICLE_LIBRARY_CARD_SHAPE
                    )}

                  >
                    {inlineNotes ? card : (
                      <InertPreview>{card}</InertPreview>
                    )}
                    {!inlineNotes && (
                      <Button color="secondary" size="lg"
                      data-particle-drag-surface="true"
                      type="button"
                      variant="ghost"
                      disabled={
                        disabled ||
                        placement.adding ||
                        (preset.id === "image" && !onAdd)
                      }
                      onClick={(event) =>
                        preset.id === "image"
                          ? void placement.add(preset)
                          : onSelect(preset, event.currentTarget)
                      }

                      className="hover:bg-accent/10 dark:hover:bg-accent/10 absolute inset-0 h-full w-full rounded-[inherit] bg-transparent"
                      aria-label={
                        preset.id === "image"
                          ? "Add image placeholder"
                          : `Configure ${preset.label}`
                      }
                    >
                      <span className="sr-only">
                        {preset.id === "image"
                          ? "Add image placeholder"
                          : `Configure ${preset.label}`}
                      </span>
                      </Button>
                    )}
                    {onAdd && (
                      <ParticleAddControl
                        title={preset.label}
                        disabled={disabled || placement.adding}
                        onAdd={() => {
                          void placement.add(preset, fields, title)
                        }}
                      />
                    )}
                  </ParticleLibraryDragSource>
                )}
              </ParticleLibraryCardStack>
            </li>
          )
        })}
        {children}
      </ul>
      <p
        role="status"
        className={
          placement.message ? "text-muted-foreground text-xs" : "sr-only"
        }
      >
        {placement.message}
      </p>
    </>
  )
}
