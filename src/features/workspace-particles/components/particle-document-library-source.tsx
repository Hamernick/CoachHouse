"use client"

import { ParticleButton as Button } from "@/components/ui/particle-ui"

import { useContext, useEffect, useRef, useState, type ReactNode } from "react"
import PlusIcon from "lucide-react/dist/esm/icons/plus"

import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"
import { ParticleLibraryDragContext } from "./particle-library-drag-context"
import { ParticleLibraryDragSource } from "./particle-library-drag-source"
import {
  createLibraryDocumentParticle,
  type ParticleLibraryDocument,
} from "../lib/particle-library-document"
import { NOTE_PLACEMENT_REMOVED_EVENT } from "../lib/particle-notes"
import { readNote } from "../lib/note-editor-client"
import type { ParticleLibraryDragRequest, ParticleLibraryDragController } from "./particle-library-drag-context"
import { particleSchema } from "../lib/particle-schema"

export function ParticleDocumentLibrarySource({
  children,
  document,
  disabled,
  layout = "grid",
}: {
  children: ReactNode
  document: ParticleLibraryDocument | null
  disabled: boolean
  layout?: "grid" | "list"
}) {
  const controller = useContext(ParticleLibraryDragContext)
  const root = useRef<HTMLDivElement>(null)
  const inFlight = useRef(false)
  const [adding, setAdding] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const nativeNote = document?.source?.kind === "organization_note"
  const retained = useRef<{ scope: NonNullable<ParticleLibraryDragController["scope"]>; request: ParticleLibraryDragRequest } | null>(null)
  const mounted = useRef(false), latestController = useRef(controller)
  latestController.current = controller
  useEffect(() => {
    mounted.current = true
    const removed = (event: Event) => {
      const request = retained.current?.request
      if (event instanceof CustomEvent && request?.kind === "preset" && event.detail?.placementId === request.particle.id && event.detail?.organizationId === request.particle.workspaceId) {
        retained.current = null; setConfirmed(false)
      }
    }
    window.addEventListener(NOTE_PLACEMENT_REMOVED_EVENT, removed)
    return () => { mounted.current = false; window.removeEventListener(NOTE_PLACEMENT_REMOVED_EVENT, removed) }
  }, [])
  useEffect(() => {
    if (!nativeNote) return
    retained.current = null; inFlight.current = false
    setConfirmed(false); setAdding(false)
  }, [nativeNote, controller?.scope])
  const available = Boolean(
    controller?.workspaceId && controller.place && document && controller.enabled !== false && (!nativeNote || controller.scope)
  )
  const getItem = () => {
    if (!document || !controller?.workspaceId)
      throw new Error("Document placement unavailable.")
    if (document.source?.kind === "organization_note") throw new Error("Use Add to place this saved note.")
    if (document.source?.kind === "workspace_note")
      return {
        request: {
          kind: "existing" as const,
          drag: {
            kind: "particle" as const,
            workspaceId: controller.workspaceId,
            id: document.source.id,
          },
        },
        title: document.title ?? document.name,
        preview: children,
      }
    const image = root.current?.querySelector("img")
    const dimensions =
      image?.naturalWidth && image.naturalHeight
        ? { width: image.naturalWidth, height: image.naturalHeight }
        : undefined
    const particle = particleSchema.parse(
      createLibraryDocumentParticle(
        controller.workspaceId,
        document,
        crypto.randomUUID(),
        new Date().toISOString(),
        dimensions
      )
    )
    return {
      request: { kind: "preset" as const, particle },
      title: particle.title,
      preview: children,
    }
  }
  const addNote = async () => {
    if (!document || document.source?.kind !== "organization_note" || !controller?.workspaceId || !controller.place || !controller.scope) return false
    const scope = controller.scope
    const active = () => mounted.current && latestController.current?.scope === scope
    if (retained.current?.scope !== scope) retained.current = null
    if (!retained.current) {
      const source = document.source
      const detail = await readNote({ id: `organization-note:${source.noteId}`, title: "Note", summary: "", updatedAt: "",
        source: { kind: "organization_note", organizationId: source.organizationId, noteId: source.noteId } }, controller.workspaceId)
      if (!active()) return false
      if (!detail.organizationSource?.canEdit) throw new Error("This note is read-only.")
      retained.current = { scope, request: { kind: "preset", particle: createLibraryDocumentParticle(controller.workspaceId,
        { ...document, sourceRevision: detail.organizationSource.revision }, crypto.randomUUID(), new Date().toISOString()) } }
    }
    if (!active()) return false
    const applied = await controller.place(retained.current.request)
    if (applied && active()) setConfirmed(true)
    return applied
  }
  return (
    <ParticleLibraryDragSource
      ref={root}
      data-can-add-to-canvas={available || undefined}
      disabled={disabled || adding || !available || nativeNote}
      getItem={getItem}
      className="group/document-source relative min-w-0 data-[draggable=true]:cursor-grab"
    >
      {children}
      {available && (
        <Button color="secondary" uniform
          variant="ghost"
          size="lg"
          className={cn(
            "nodrag nopan bg-card text-card-foreground border-border/60 pointer-events-none absolute top-2 left-2 z-30 size-8 rounded-full border opacity-0 transition-opacity duration-100 group-hover/document-source:pointer-events-auto group-hover/document-source:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 motion-reduce:transition-none [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100 [@media(pointer:coarse)]:size-11",
            layout === "list" && "top-1/2 right-24 left-auto -translate-y-1/2"
          )}
          title={confirmed ? "Added to canvas" : "Add to canvas"}
          aria-label={`${confirmed ? "Added" : retained.current ? "Retry adding" : "Add"} ${document?.title ?? document?.name} to canvas`}
          disabled={disabled || adding || confirmed}
          onClick={async () => {
            if (inFlight.current || !controller?.place) return
            const scope = controller.scope
            const active = () => mounted.current && (!nativeNote || latestController.current?.scope === scope)
            inFlight.current = true
            setAdding(true)
            try {
              if (!(await (nativeNote ? addNote() : controller.place(getItem().request))) && active())
                toast.error(
                  "Document could not be added. Check the workspace message and retry."
                )
            } catch {
              if (!active()) return
              toast.error(
                "Document could not be added. Reload its library and try again."
              )
            } finally {
              if (active()) { inFlight.current = false; setAdding(false) }
            }
          }}
        >
          <PlusIcon aria-hidden className="size-4" />
        </Button>
      )}
    </ParticleLibraryDragSource>
  )
}
