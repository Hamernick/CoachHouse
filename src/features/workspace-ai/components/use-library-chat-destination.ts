"use client"

import { useContext, useEffect, useImperativeHandle, useRef } from "react"
import { WorkspaceChatPanels, type ChatFileDestination, type ComposerFileLibraryScope } from "@/components/workspace/work-composer-context"
import type { ComposerContextItem } from "@/lib/workspace/composer-context"
import type { LibraryItem } from "@/components/organization/org-profile-card/tabs/documents-tab/components/documents-library-items"
import type { NewObjectiveTarget } from "../research-types"
import { restoreWorkspaceComposerSources } from "../context-actions"
import { composerFileReference } from "./composer-file-library"

type Options = {
  target: NewObjectiveTarget
  scope?: ComposerFileLibraryScope
  mode: "all" | "native" | "none"
  locked: boolean
  canUpload: boolean
  attachReference: (item: ComposerContextItem) => string | null
  attachFile: (file: File) => Promise<boolean>
  focus: () => void
}

function permittedReference(item: LibraryItem, mode: Options["mode"]) {
  const ref = composerFileReference(item)
  return mode === "all" || (mode === "native" && ref?.id.startsWith("document:")) ? ref : undefined
}

function textAttachment(item: LibraryItem) {
  const name = item.uploadedFile?.name ?? item.driveDocument?.name ??
    (item.row?.source === "upload" ? item.row.document?.name : item.row?.source === "policy" ? item.row.policy.document?.name : undefined)
  return Boolean(item.note || (name && /\.(txt|md|csv)$/i.test(name)))
}

export function useLibraryChatDestination(options: Options) {
  const navigation = useContext(WorkspaceChatPanels)
  const latest = useRef(options)
  latest.current = options
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [options.scope?.userId, options.target.organizationId, options.target.canvasId])
  useImperativeHandle(navigation?.chatDestination, (): ChatFileDestination => {
    function accepts(item: LibraryItem) {
      const o = latest.current
      return Boolean(o.scope && !o.locked && !item.deleted && !pending.current &&
        (permittedReference(item, o.mode) || (o.canUpload && textAttachment(item))))
    }
    return { accepts, async add(item) {
      const o = latest.current
      if (!o.scope || !accepts(item)) throw new Error("This file is unavailable for this chat.")
      const request = new AbortController()
      pending.current = request
      const assertCurrent = () => {
        request.signal.throwIfAborted()
        if (latest.current.locked || latest.current.mode !== o.mode || latest.current.target.revision !== o.target.revision)
          throw new Error("Chat changed. Select the file again.")
      }
      try {
        const ref = permittedReference(item, o.mode)
        if (ref) {
          const [source] = await restoreWorkspaceComposerSources(o.target, [ref])
          assertCurrent()
          if (!source || source.id !== ref.id || source.revision !== ref.revision) throw new Error("This file changed or is no longer available.")
          const error = latest.current.attachReference({ ...source, available: true, group: "Documents" })
          if (error) throw new Error(error)
        } else {
          const { readChatAttachment } = await import("@/components/organization/org-profile-card/tabs/documents-tab/components/document-library-download")
          const file = await readChatAttachment(item, o.scope, request.signal)
          assertCurrent()
          if (!latest.current.canUpload) throw new Error("Remove the current attachment before adding a file.")
          if (!await latest.current.attachFile(file)) return
        }
        if (!request.signal.aborted) latest.current.focus()
      } finally {
        if (pending.current === request) pending.current = null
      }
    } }
  }, [])
}
