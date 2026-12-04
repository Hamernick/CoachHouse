"use client"

import { useContext, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { MessageFooter } from "@/components/ui/message"
import type { EmailRecipients } from "@/lib/roadmap/email-recipients"
import { WorkComposerContext } from "@/components/workspace/work-composer-context"
import { createLibraryDocumentParticle, particleLibraryEntryId, ParticleBody, ParticleEmailDraft, SavedParticleEmailDraft, type ParticleEmailDraftValue, ParticleFrame, ParticleLibraryDragContext, savedEmailReference } from "@/features/workspace-particles/client"
import { getWorkspaceRoadmapDrawerPath } from "@/lib/workspace/routes"
import { readManagedDocument, saveManagedDocument } from "../managed-document-actions"
import { managedEmailDraftSchema } from "../lib/managed-communication-draft"
import { AddToCanvasReplyAction } from "./reply-actions"

type Scope = { runId: string; organizationId: string; canvasId: string | null }
type Props = Scope & { title: string; body: string; starter?: boolean; disabled: boolean; hasSources: boolean }

export function ManagedEmailDraft({ title, body, starter, runId, organizationId, canvasId, disabled, hasSources }: Props) {
  const canvas = useContext(ParticleLibraryDragContext)
  const work = useContext(WorkComposerContext)
  const placing = useRef(false)
  const [draft, setDraft] = useState<ParticleEmailDraftValue>({ subject: title, body, from: "", to: "", cc: "", bcc: "" })
  const [saved, setSaved] = useState<{ id: string; title: string; emailHtml?: string; emailRecipients?: EmailRecipients } | null>(null)
  const [operation, setOperation] = useState<"loading" | "placing" | null>("loading")
  const pending = operation !== null
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    void readManagedDocument({ runId, organizationId, canvasId }).then(result => {
      if (!active) return
      if ("document" in result) setSaved(result.document)
      else setError(result.error)
    }).catch(() => { if (active) setError("Couldn’t check the saved draft.") })
      .finally(() => { if (active) setOperation(null) })
    return () => { active = false }
  }, [organizationId, canvasId, runId])
  const { subject, body: message, from, to, cc, bcc } = draft
  const addressed = Boolean(from || to || cc || bcc)
  const edited = subject !== title || message !== body || addressed
  const valid = managedEmailDraftSchema.safeParse({ kind: "email_draft", subject, body: message }).success
  const sourceId = saved?.id ?? "chat-document-" + runId
  const matches = work?.particles?.filter(p => particleLibraryEntryId(p) === "roadmap:" + sourceId &&
    p.type === "activity" && p.data.widget?.kind === "document" && p.data.widget.particleKind === "email")
  const placement = matches?.find(p => !p.canvasHidden) ?? matches?.[0]
  const onCanvas = Boolean(placement && !placement.canvasHidden)
  const canPlace = canvas?.enabled && canvas.workspaceId === organizationId && canvas.place && work?.particles
  async function persist() {
    if (saved) return saved
    const result = await saveManagedDocument({ runId, organizationId, canvasId }, edited ? { subject, body: message, ...(addressed && { recipients: { from, to, cc, bcc } }) } : undefined)
    if ("error" in result) throw new Error(result.error)
    setSaved(result.document)
    return result.document
  }
  async function addToCanvas() {
    if (placing.current || !canPlace || !canvas?.place || onCanvas) return
    placing.current = true
    setOperation("placing")
    setError("")
    try {
      const document = await persist()
      const request = placement
        ? { kind: "existing" as const, drag: { kind: "particle" as const, workspaceId: organizationId, id: placement.id } }
        : { kind: "preset" as const, particle: createLibraryDocumentParticle(organizationId,
          savedEmailReference(document.id, document.title), runId, new Date().toISOString()) }
      const confirmed = await canvas.place(request).catch(() => false)
      if (!confirmed) throw new Error("Draft saved. Couldn’t confirm canvas placement. Try Add to canvas again.")
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Couldn’t confirm the save. Try again.") }
    finally { placing.current = false; setOperation(null) }
  }
  const editable = !saved && !hasSources && !disabled
  return <>
    {starter && <p className="text-sm text-muted-foreground">Coach House starter template</p>}
    <ParticleFrame kind="email" selected={false} flush><ParticleBody>
      {saved?.emailHtml !== undefined
        ? <SavedParticleEmailDraft title={saved.title} html={saved.emailHtml} recipients={saved.emailRecipients} />
        : <ParticleEmailDraft title={saved?.title ?? title} value={saved ? { ...draft, ...saved.emailRecipients, subject: saved.title } : draft}
          onChange={editable ? setDraft : undefined} disabled={pending} />}
    </ParticleBody></ParticleFrame>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <MessageFooter role="group" aria-label="Response actions" className="flex-wrap gap-1 px-0">
      {(canPlace || onCanvas) && <AddToCanvasReplyAction placed={onCanvas} pending={operation === "placing"}
        disabled={!canPlace || pending || disabled || (!saved && !valid)} onClick={() => void addToCanvas()} />}
      {saved && <Button asChild size="sm" variant="outline"><a href={getWorkspaceRoadmapDrawerPath(saved.id)}>Open draft</a></Button>}
    </MessageFooter>
  </>
}
