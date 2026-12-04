"use client"

import { useEffect, useRef, useState } from "react"
import { privateAttachment, type ManagedChatDraft } from "../lib/managed-chat-draft"
import { privateFileByteLimit } from "../lib/private-chat-file"
import type { NewObjectiveTarget } from "../research-types"

type Options = {
  target: NewObjectiveTarget; root: string | null; draftId: string; disabled: boolean
  change: (update: Partial<ManagedChatDraft>) => void; error: (message: string) => void
}

export function usePrivateChatUpload(options: Options) {
  const { target, root, draftId, disabled, change, error } = options
  const [busy, setBusy] = useState(false)
  const uploading = useRef<AbortController | null>(null)
  const identity = JSON.stringify([target.organizationId, target.canvasId, draftId, root])
  const active = useRef({ identity, disabled })
  active.current = { identity, disabled }
  useEffect(() => {
    setBusy(false)
    return () => { uploading.current?.abort(); uploading.current = null }
  }, [identity])

  async function attachForQuestion(file: File) {
    if (disabled || uploading.current) return false
    if (!file.size || file.size > privateFileByteLimit(file.name)) {
      error("Choose a TXT, Markdown, CSV, JSON, PDF or Word file. The message and extracted text must fit in 2,000 characters.")
      return false
    }
    const controller = new AbortController()
    uploading.current = controller
    setBusy(true)
    error("")
    try {
      const body = new FormData()
      body.set("file", file)
      body.set("target", JSON.stringify(target))
      body.set("uploadScope", draftId)
      if (root) body.set("rootId", root)
      const response = await fetch("/api/workspace-ai/attachments", {
        method: "POST", headers: { "x-chat-scope": JSON.stringify(target) }, body, signal: controller.signal,
      })
      const result = await response.json()
      if (controller.signal.aborted || active.current.identity !== identity || active.current.disabled) return false
      if (!response.ok) throw new Error(result.error || "Upload failed.")
      if (result.name !== file.name) throw new Error("The returned attachment does not match this file.")
      change({ attachment: privateAttachment.parse(result.reference), fileName: file.name })
      return true
    } catch (cause) {
      if (!controller.signal.aborted && active.current.identity === identity) error(cause instanceof Error ? cause.message : "Upload failed.")
      return false
    } finally {
      if (uploading.current === controller) { uploading.current = null; setBusy(false) }
    }
  }
  return { busy, attachForQuestion }
}
