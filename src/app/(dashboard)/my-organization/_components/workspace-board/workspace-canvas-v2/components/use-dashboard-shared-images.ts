"use client"

import { useCallback, useEffect, useRef } from "react"
import type { Particle } from "@/features/workspace-particles/types"
import type { XYPosition } from "@xyflow/react"
import type { LibraryItem } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import { documentParticleReference } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-particle-reference"
import type { useParticleFlow } from "@/features/workspace-particles/client"
import { createLibraryDocumentParticle, resolveLibraryImageParticle } from "@/features/workspace-particles/lib/particle-library-document"
import { filesImageKey, filesImagePlacementId, findFilesImage } from "@/features/workspace-particles/lib/files-image-placement"
import { toast } from "@/lib/toast"

export type ImageCanvas = Pick<ReturnType<typeof useParticleFlow>, "getCurrentGraph" | "editable" | "create" | "setPlacement" | "edit" | "graph">

export function useDashboardSharedImages(scope: { organizationId: string; workspaceCanvasId?: string | null; userId: string }, canvas?: ImageCanvas) {
  const pending = useRef(new Set<string>())
  const scopeKey = JSON.stringify([scope.userId, scope.organizationId, scope.workspaceCanvasId])
  const live = useRef({ scopeKey, canvas })
  live.current = { scopeKey, canvas }
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  return useCallback(async function open(item: LibraryItem, positionFor: (particle: Particle) => XYPosition, thumb?: HTMLImageElement | null) {
    const reference = documentParticleReference(item)
    const current = () => mounted.current && live.current.scopeKey === scopeKey ? live.current.canvas : undefined
    const canvas = current()
    const graph = canvas?.getCurrentGraph()
    if (!canvas || !graph || graph.workspaceId !== scope.organizationId || !reference) {
      toast.error("This image is unavailable.")
      return
    }
    const source = filesImageKey(reference)
    const key = JSON.stringify([scopeKey, source])
    if (pending.current.has(key)) return
    pending.current.add(key)
    try {
      const existing = findFilesImage(graph.particles, reference)
      if (existing && !existing.canvasHidden) return existing
      if (!canvas.editable) throw new Error("Editing access is required to place this image on the shared canvas.")
      if (existing) {
        if (!await canvas.setPlacement(existing.id, true, positionFor(existing))) throw new Error("Could not restore the image to this canvas.")
        return current()?.getCurrentGraph()?.particles.find(p => p.id === existing.id)
      }
      const id = await filesImagePlacementId(scope.organizationId, scope.workspaceCanvasId, source)
      if (!current()?.editable) return
      const dimensions = thumb?.naturalWidth && thumb.naturalHeight ? { width: thumb.naturalWidth, height: thumb.naturalHeight } : undefined
      const draft = createLibraryDocumentParticle(scope.organizationId, reference, id, new Date().toISOString(), dimensions)
      if (draft.type !== "activity") throw new Error("This file is unavailable as an image.")
      const widget = draft.data.widget
      const image = await resolveLibraryImageParticle({
        ...draft, data: { ...draft.data, filesImageLinked: true,
          widget: widget?.kind === "document" ? { ...widget, format: "image" } : widget },
      })
      const writer = current()
      if (!writer?.editable) return
      const latest = writer.getCurrentGraph()
      if (latest?.workspaceId !== scope.organizationId) return
      const placed = findFilesImage(latest.particles, reference)
      if (placed && !placed.canvasHidden) return placed
      if (!await writer.create(image.type, image.title, image, { position: positionFor(image), inspect: false }))
        throw new Error("Could not add the image to the shared canvas. Click it again to retry.")
      return current()?.getCurrentGraph()?.particles.find(p => p.id === id)
    } catch (error) {
      if (current()) toast.error(error instanceof Error ? error.message : "Could not open this image.")
    } finally { pending.current.delete(key) }
  }, [scopeKey, scope.organizationId, scope.workspaceCanvasId])
}
