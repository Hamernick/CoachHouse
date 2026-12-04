"use client"

import type { LibraryItem } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import { useEffect, useRef, useState } from "react"
import { stripHtml } from "@/lib/markdown/convert"
import type { ComposerContextReference } from "@/lib/workspace/composer-context"
import type { NewObjectiveTarget } from "../research-types"
import { searchWorkspaceComposerFileContents } from "../context-actions"

export { useWorkspaceFileLibrary as useComposerFileLibrary } from "@/components/organization/org-profile-card/tabs/documents-tab/hooks/use-workspace-file-library"

export function composerFileReference(item: LibraryItem): ComposerContextReference | undefined {
  if (item.uploadedFile) return { id: `file:${item.uploadedFile.id}`, revision: item.updatedAt }
  if (item.row?.source === "roadmap") return { id: `document:${item.row.section.id}`, revision: item.updatedAt }
}

export function matchesComposerFile(item: LibraryItem, query: string, hits: ReadonlyMap<string, string | null>) {
  if (!query || item.name.toLocaleLowerCase().includes(query)) return true
  const reference = composerFileReference(item)
  if (reference && hits.get(reference.id) === reference.revision) return true
  const body = item.row?.source === "roadmap" && !item.coreDriveSource
    ? stripHtml(item.row.section.content ?? "") : item.note?.summary ?? item.row?.description ?? ""
  return body.replace(/\s+/g, " ").toLocaleLowerCase().includes(query)
}

export function useComposerFileContentMatches(target: NewObjectiveTarget, scope: string, query: string, enabled: boolean) {
  const targetRef = useRef(target)
  targetRef.current = target
  const [result, setResult] = useState<{ scope: string; query: string; matches: ComposerContextReference[] }>()
  useEffect(() => {
    if (!enabled) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const matches = await searchWorkspaceComposerFileContents(targetRef.current, query)
        if (active) setResult({ scope, query, matches })
      } catch {
        if (active) setResult({ scope, query, matches: [] })
      }
    }, 400)
    return () => { active = false; clearTimeout(timer) }
  }, [scope, query, enabled])
  const current = enabled && result?.scope === scope && result.query === query ? result : null
  return { hits: new Map(current?.matches.map(match => [match.id, match.revision])), searching: enabled && !current }
}
