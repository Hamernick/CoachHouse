"use client"

import { OrganizationFormResponseBrowser } from "@/features/organization-forms/client"
import { useState } from "react"
import Link from "next/link"
import { ParticleButtonLink as ButtonLink, ParticleButton as Button } from "@/components/ui/particle-ui"
import { AlertDialog, AlertDialogTrigger, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter } from "@/components/ui/alert-dialog"
import { ParticleAlertDialogCancel as AlertDialogCancel, ParticleAlertDialogAction as AlertDialogAction } from "@/components/ui/particle-ui"
import { usePublicLinkDeadline } from "../hooks/use-public-link-deadline"
import { usePageEditor } from "../hooks/use-page-editor"
import type { WorkspacePage } from "../types"
import { PageAccessManager } from "./page-access-manager"
import { ShareFormCardFaces } from "./share-form-card-faces"
import { PublicWorkspacePage } from "./public-workspace-page"

const ignoreDirty = () => {}
/** Recovery controls only: no source lookup, rebinding, new review or publication. */
export function WorkspacePageManagement({ page, onReload }: { page: WorkspacePage; onReload: () => void }) {
  const [responseLocked, setResponseLocked] = useState(false)
  const [openForm, setOpenForm] = useState<string | null>(null)
  const formFace = (id: string) => ({ open: openForm === id, onOpenChange: (open: boolean) => setOpenForm(open ? id : null) })
  const [accessLocked, setAccessLocked] = useState(false)
  const editor = usePageEditor({ particleId: page.draft.particleIds[0], onDirtyChange: ignoreDirty, data: {
    workspaceId: page.orgId, canvasId: page.canvasId, suggestedPageId: page.id, page,
    publishingEnabled: false, pages: [], choices: [], initialParticleIds: page.draft.particleIds,
  } })
  const current = editor.state.page ?? page
  const deadline = usePublicLinkDeadline(current.publicExpiresAt)
  const locked = editor.locked || accessLocked || responseLocked
  const published = current.visibility === "public" ? current.publishedSnapshot : null
  const visibleFormIds = new Set((published?.items ?? current.publishedSnapshot?.items ?? [])
    .filter(item => item.content.kind === "form" && (published || current.draft.particleIds.includes(item.id))).map(item => item.id))
  return <section aria-label="Manage shared page" className="flex min-w-0 flex-col gap-5">
    <div className="flex flex-wrap gap-2">
      {locked ? <Button size="lg" color="primary" className="min-h-11 rounded-xl" disabled variant="outline">All shared pages</Button> : <ButtonLink size="lg" color="primary" className="min-h-11 rounded-xl"  variant="outline" as={Link} href="/workspace/shared-pages">All shared pages</ButtonLink>}
      <Button size="lg" color="primary" className="min-h-11 rounded-xl" variant="outline" disabled={locked} onClick={onReload}>Reload</Button>
    </div>
    <h2 className="break-words text-xl font-semibold">{current.draft.title || "Untitled page"}</h2>
    <p className="text-muted-foreground text-sm">{current.visibility === "public" ? deadline.expired ? "Public link expired." : "Public link active." : "Private page."} Manage access here, even if the original workspace was deleted. Edit content from its original workspace.</p>
    {editor.state.error && <div role="alert" className="space-y-2 text-sm"><p>{editor.state.error}</p>
      <Button size="lg" color="primary" className="min-h-11 rounded-xl" variant="outline" disabled={editor.state.pending || accessLocked || responseLocked} onClick={() => editor.state.uncertain ? void editor.retry() : onReload()}>{editor.state.uncertain ? "Retry request" : "Reload"}</Button></div>}
    {editor.state.notice && <p role="status" className="text-sm">{editor.state.notice}</p>}
    {published && <div className="flex flex-wrap gap-2">
      {!deadline.expired && <ButtonLink size="lg" color="primary" className="min-h-11 rounded-xl"  variant="outline" href={`/${published.brand.organizationSlug}/${current.linkId}`} target="_blank" rel="noopener noreferrer">Open public page</ButtonLink>}
      {deadline.formatted && <span className="self-center text-xs text-muted-foreground">{deadline.expired ? "Expired" : "Expires"} <time dateTime={current.publicExpiresAt ?? undefined}>{deadline.formatted}</time></span>}
      <AlertDialog><AlertDialogTrigger asChild><Button size="lg" color="primary" className="min-h-11 rounded-xl" variant="outline" disabled={locked}>Make private</Button></AlertDialogTrigger>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Disable the public link?</AlertDialogTitle><AlertDialogDescription>Invited guests keep access. The saved page is preserved.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => void editor.write("make_private")}>Make private</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent></AlertDialog>
    </div>}
    {editor.state.pending && <p role="status" className="text-sm">Saving…</p>}
    {current.guestSharingReady && <PageAccessManager pageId={current.id} onLockChange={setAccessLocked} disabled={editor.locked || responseLocked} />}
    {published && <PublicWorkspacePage snapshot={published} imageAudience="editor" embedded renderEditorForm={(item, front) =>
      <ShareFormCardFaces formTitle={item.title} {...formFace(item.id)} disabled={locked} renderResponses={() =>
        <OrganizationFormResponseBrowser pageId={current.id} placementId={item.id} versionId={(item.content.kind === "form" ? item.content.intakeVersionId : undefined) ?? current.guestFormVersions?.[item.id]} onLockChange={setResponseLocked} />}>
        {front}
      </ShareFormCardFaces>} />}
    {!published && current.publishedSnapshot?.items.map(item => item.content.kind === "form" && current.draft.particleIds.includes(item.id) &&
      <ShareFormCardFaces key={item.id} formTitle={item.title} {...formFace(item.id)} disabled={locked} renderResponses={() =>
        <OrganizationFormResponseBrowser pageId={current.id} placementId={item.id} versionId={(item.content.kind === "form" ? item.content.intakeVersionId : undefined) ?? current.guestFormVersions?.[item.id]} onLockChange={setResponseLocked} />}>
        <h3 className="text-sm font-medium">{item.title}</h3>
      </ShareFormCardFaces>)}
    {Object.entries(current.guestFormVersions ?? {}).filter(([id]) => current.draft.particleIds.includes(id) && !visibleFormIds.has(id)).map(([id, version]) =>
      <ShareFormCardFaces key={id} formTitle="Invited form" {...formFace(id)} disabled={locked} renderResponses={() =>
        <OrganizationFormResponseBrowser pageId={current.id} placementId={id} versionId={version} onLockChange={setResponseLocked} />}>
        <h3 className="text-sm font-medium">Invited form</h3>
      </ShareFormCardFaces>)}
  </section>
}
