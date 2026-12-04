"use client"

import { useEffect, useState } from "react"
import { WORKSPACE_PAGE_PARTICLE_LIMIT } from "../lib/page-draft"
import type { PageChoice } from "../lib/page-editor"
import { reviewWorkspacePageAction } from "../server/actions"
import type { WorkspacePageSnapshot } from "../types"

type Item = WorkspacePageSnapshot["items"][number]
type Card = { item: Item; organization: string; assetUrl?: string }
type Input = {
  workspaceId: string; canvasId: string | null; pageId: string; revision: number
  choices: readonly PageChoice[]; selected: readonly string[]
}

/** One ordinary review for a valid selection. Isolate unsupported sources
 * only when necessary, within the same 50-item bound as Preview. */
export async function loadShareCardSelection(
  identity: Pick<Input, "workspaceId" | "canvasId" | "pageId" | "revision">,
  ids: string[], current: () => boolean,
) {
  const cards = new Map<string, Card>()
  const unavailable = new Set<string>()
  async function read(selected: string[]): Promise<boolean> {
    if (!current() || !selected.length) return true
    const result = await reviewWorkspacePageAction({
      cardWorkspaceId: identity.workspaceId, pageId: identity.pageId, canvasId: identity.canvasId,
      expectedRevision: identity.revision, draft: { title: "Selected content", description: "", particleIds: selected },
    })
    if (!current()) return true
    if (!result.ok) {
      if (result.code !== "unsupported") return false
      if (selected.length === 1) { unavailable.add(selected[0]); return true }
      const half = Math.ceil(selected.length / 2)
      return await read(selected.slice(0, half)) && await read(selected.slice(half))
    }
    const { snapshot, imagePreviews, documentPreviews } = result.value
    const items = new Map(snapshot.items.map(item => [item.id, item]))
    for (const id of selected) {
      const item = items.get(id)
      if (!item) { unavailable.add(id); continue }
      const content = item.content
      const assetUrl = content.kind === "image" ? imagePreviews?.[content.assetId]
        : content.kind === "document" ? documentPreviews?.[content.assetId] : undefined
      if ((content.kind === "image" || content.kind === "document") && !assetUrl) { unavailable.add(id); continue }
      cards.set(id, { item, organization: snapshot.brand.name, assetUrl })
    }
    return true
  }
  try {
    if (await read(ids)) return { cards, unavailable }
  } catch { /* Lost authorization or connection invalidates the whole result. */ }
  return { cards: new Map<string, Card>(), unavailable: new Set(ids) }
}

export function useShareCardContent({ workspaceId, canvasId, pageId, revision, choices, selected }: Input) {
  const eligible = new Set(choices.filter(choice => !choice.reason).map(choice => choice.id))
  const ids = [...new Set(selected)].filter(id => eligible.has(id)).sort()
  const withinLimit = selected.length <= WORKSPACE_PAGE_PARTICLE_LIMIT
  const selectionKey = JSON.stringify(withinLimit ? ids : [])
  const identity = JSON.stringify([workspaceId, canvasId, pageId, revision, selectionKey])
  const [loaded, setLoaded] = useState<{
    identity: string; cards: Map<string, Card>; unavailable: Set<string>
  } | null>(null)

  // Once the member leaves a selection, a later return must authorize it again.
  if (loaded && loaded.identity !== identity) setLoaded(null)

  useEffect(() => {
    const wanted: string[] = JSON.parse(selectionKey)
    if (!wanted.length) return
    let current = true
    queueMicrotask(() => {
      if (!current) return
      void loadShareCardSelection({ workspaceId, canvasId, pageId, revision }, wanted, () => current)
        .then(result => { if (current) setLoaded({ identity, ...result }) })
    })
    return () => { current = false }
  }, [identity, workspaceId, canvasId, pageId, revision, selectionKey])

  const items: Record<string, Item> = {}
  const imagePreviews: Record<string, string> = {}
  const documentPreviews: Record<string, string> = {}
  const unavailable = new Set(selected.filter(id => !withinLimit || !eligible.has(id)))
  let organization: string | undefined
  if (loaded?.identity === identity) {
    for (const id of loaded.unavailable) unavailable.add(id)
    for (const [id, { item, assetUrl, organization: name }] of loaded.cards) {
      items[id] = item
      organization = name
      if (assetUrl && item.content.kind === "image") imagePreviews[item.content.assetId] = assetUrl
      if (assetUrl && item.content.kind === "document") documentPreviews[item.content.assetId] = assetUrl
    }
  }
  return { items, imagePreviews, documentPreviews, organization, unavailable }
}
