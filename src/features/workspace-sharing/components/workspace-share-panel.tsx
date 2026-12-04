"use client"

import { OrganizationFormResponseBrowser } from "@/features/organization-forms/client"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { motion, useReducedMotion } from "motion/react"
import LoaderIcon from "lucide-react/dist/esm/icons/loader-circle"
import MoreIcon from "lucide-react/dist/esm/icons/ellipsis"
import CopyIcon from "lucide-react/dist/esm/icons/copy"
import LockIcon from "lucide-react/dist/esm/icons/lock"
import { ParticleButton as Button } from "@/components/ui/particle-ui"
import { Skeleton } from "@/components/ui/skeleton"
import { ParticleAlert as Alert } from "@/components/ui/particle-ui"
import { cn } from "@/lib/utils"
import CheckIcon from "lucide-react/dist/esm/icons/check"
import ClockIcon from "lucide-react/dist/esm/icons/clock"
import LayersIcon from "lucide-react/dist/esm/icons/layers"
import { ShareFormCardFaces } from "./share-form-card-faces"
import { ShareLinkExpirationDialog } from "./share-link-expiration-dialog"
import { ParticleMenu as Menu } from "@/components/ui/particle-ui"
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter } from "@/components/ui/alert-dialog"
import { ParticleAlertDialogCancel as AlertDialogCancel, ParticleAlertDialogAction as AlertDialogAction } from "@/components/ui/particle-ui"
import { useWorkspaceEditorStatus } from "@/components/workspace/workspace-editor-status"

import { loadWorkspacePageEditorAction } from "../actions"
import { SharePageParticleCard } from "./share-page-particle-card"
import { useShareCardContent } from "../hooks/use-share-card-content"
import { usePageEditor } from "../hooks/use-page-editor"
import { usePublicLinkDeadline } from "../hooks/use-public-link-deadline"
import type { PageEditorData } from "../lib/page-editor"
import type { WorkspacePage } from "../types"
import { SharePageHeader, SHARE_HEADER_BUTTON } from "./share-page-header"
import { PageAccessManager } from "./page-access-manager"
import { SharePageMembers } from "./share-page-members"
import { SHARE_PAGE_COLUMN, SharePageOrganizationCard } from "./share-page-organization-card"

const Preview = dynamic(() => import("./public-workspace-page").then((module) => module.PublicWorkspacePage), {
  ssr: false, loading: () => <Skeleton className="m-3 h-64 rounded-3xl motion-reduce:animate-none" />,
})
const MENU_ITEM = "min-h-9 [@media(pointer:coarse)]:min-h-11"

export function WorkspaceSharePanel({ workspaceId, canvasId = null, particleId, initialParticleIds, onBack, onDirtyChange }: {
  workspaceId: string; particleId: string; onBack: () => void; onDirtyChange: (dirty: boolean) => void
  initialParticleIds?: string[]; canvasId?: string | null
}) {
  const [data, setData] = useState<PageEditorData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [request, setRequest] = useState<{ pageId?: string; key: number }>({ key: 0 })
  const recordSaved = useCallback((page: WorkspacePage) => setData((current) => current ? {
    ...current, pages: [{ id: page.id, title: page.draft.title, visibility: page.visibility, particleIds: page.draft.particleIds },
      ...current.pages.filter((item) => item.id !== page.id)].slice(0, 50),
  } : current), [])
  useEffect(() => {
    let active = true
    setError(null)
    setData(null)
    void loadWorkspacePageEditorAction({ workspaceId, canvasId, particleId, ...(initialParticleIds?.length ? { initialParticleIds } : {}), ...(request.pageId ? { pageId: request.pageId } : {}) })
      .then((result) => { if (active) { if (result.ok) setData(result.value); else setError(result.error) } })
      .catch(() => { if (active) setError("Unable to load Share. Try again.") })
    return () => { active = false }
  }, [workspaceId, canvasId, particleId, initialParticleIds, request])
  const back = () => { onDirtyChange(false); onBack() }
  if (data) return <SharePageEditor key={`${data.workspaceId}:${data.canvasId ?? "default"}:${data.page?.id ?? data.suggestedPageId}:${data.page?.revision ?? 0}`}
    data={data} particleId={particleId} onDirtyChange={onDirtyChange} onBack={back} onSaved={recordSaved}
    onChoose={(id) => {
      onDirtyChange(false)
      if (id === "new") setData({ ...data, page: null, suggestedPageId: crypto.randomUUID() })
      else setRequest((value) => ({ pageId: id, key: value.key + 1 }))
    }} />
  return <div className="flex flex-col gap-3 p-3">
    <SharePageHeader onBack={back} />
    {error ? <Alert color="danger" description={error} actions={<Button color="primary" type="button" variant="outline" size="md" className="mt-2 w-fit rounded-full" onClick={() => setRequest((value) => ({ ...value, key: value.key + 1 }))}>Retry</Button>} />
      : <div role="status" aria-label="Loading Share" className="flex flex-col gap-3"><Skeleton className="h-9 rounded-xl motion-reduce:animate-none" /><Skeleton className="h-28 rounded-xl motion-reduce:animate-none" /><Skeleton className="h-44 rounded-3xl motion-reduce:animate-none" /></div>}
  </div>
}

export function SharePageEditor({ data, particleId, onBack, onDirtyChange, onChoose, onSaved }: {
  data: PageEditorData; particleId: string; onBack: () => void; onDirtyChange: (dirty: boolean) => void; onChoose: (id: string) => void
  onSaved?: (page: WorkspacePage) => void
}) {
  const [pageDirty, setPageDirty] = useState(false)
  const [responseLocked, setResponseLocked] = useState(false)
  const [accessLocked, setAccessLocked] = useState(false)
  const editor = usePageEditor({ data, particleId, onDirtyChange: setPageDirty, onSaved })
  const { state, dirty } = editor
  const locked = editor.locked || accessLocked || responseLocked
  useEffect(() => { onDirtyChange(pageDirty || accessLocked || responseLocked) }, [pageDirty, accessLocked, responseLocked, onDirtyChange])
  useEffect(() => () => onDirtyChange(false), [onDirtyChange])
  const [switchTo, setSwitchTo] = useState<string | null>(null)
  const [expiryOpen, setExpiryOpen] = useState(false)
  const [previewForm, setPreviewForm] = useState<string | null>(null)
  const [peopleOpen, setPeopleOpen] = useState(false)
  const [copyNotice, setCopyNotice] = useState<string | null>(null)
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const errorRegion = useRef<HTMLDivElement>(null)
  const region = useRef<HTMLElement>(null)
  const id = useId()
  const reduce = useReducedMotion()
  useEffect(() => { region.current?.focus({ preventScroll: true }) }, [])
  useEffect(() => { if (state.notice) region.current?.focus({ preventScroll: true }) }, [state.notice])
  useWorkspaceEditorStatus({ label: "Shared page", dirty, pending: state.pending || state.uncertain || accessLocked || responseLocked, error: Boolean(state.error) })
  useEffect(() => {
    if (!state.error) return
    const field = state.field ? region.current?.querySelector<HTMLElement>('[aria-invalid="true"]') : null
    ;(field ?? errorRegion.current)?.focus({ preventScroll: true })
  }, [state.error, state.field])
  const choose = (value: string) => { if (locked) return; if (dirty) setSwitchTo(value); else onChoose(value) }
  const currentPage = state.page
  const cardContent = useShareCardContent({
    workspaceId: data.workspaceId, canvasId: data.canvasId ?? null, pageId: state.pageId,
    revision: currentPage?.revision ?? 0, choices: data.choices, selected: state.draft.particleIds,
  })
  function renderFront(id: string) {
    const item = cardContent.items[id]
    if (item) return <SharePageParticleCard item={item} organization={cardContent.organization ?? data.organization?.name ?? "Organization"} embedded
      imageAudience="editor" imagePreviews={cardContent.imagePreviews} documentPreviews={cardContent.documentPreviews} />
    const choice = data.choices.find(value => value.id === id)
    const unavailable = !choice || Boolean(choice.reason) || cardContent.unavailable.has(id)
    return <div aria-busy={!unavailable}>
      <SharePageParticleCard embedded organization="" item={{ id, title: choice?.title ?? "Unavailable Particle",
        description: choice?.reason ?? (unavailable ? "Preview unavailable. Review the page to check this Particle." : "Loading preview…"), content: { kind: "text" } }} />
    </div>
  }
  const organization = data.organization ?? currentPage?.publishedSnapshot?.brand
  const logoFileId = data.organization?.logoFileId
  const editLogo = logoFileId ? `/api/account/organization-document-files?${new URLSearchParams({ organizationId: data.workspaceId, expectedOrganizationId: data.workspaceId, id: logoFileId, content: "1" })}` : undefined
  function renderResponses(placementId: string) {
    const published = currentPage?.publishedSnapshot?.items.find(item => item.id === placementId)
    const versionId = (published?.content.kind === "form" ? published.content.intakeVersionId : undefined) ?? currentPage?.guestFormVersions?.[placementId]
    return <OrganizationFormResponseBrowser pageId={state.pageId} placementId={placementId} versionId={versionId} onLockChange={setResponseLocked} />
  }
  const recentPages = currentPage && !data.pages.some(page => page.id === currentPage.id)
    ? [{ id: currentPage.id, title: currentPage.draft.title, particleIds: currentPage.draft.particleIds }, ...data.pages] : data.pages
  const deadline = usePublicLinkDeadline(currentPage?.publicExpiresAt)
  const publicPath = currentPage?.visibility === "public" && !deadline.expired && currentPage.publishedSnapshot
    ? `/${currentPage.publishedSnapshot.brand.organizationSlug}/${currentPage.linkId}` : null
  async function copyLink() {
    if (!publicPath) return
    try { await navigator.clipboard.writeText(new URL(publicPath, window.location.origin).href); setCopyNotice("Link copied.") }
    catch { setCopyNotice("Copy failed. Open the public page to copy its URL.") }
  }
  return <section
    ref={region} tabIndex={-1} aria-label="Share page" className="nodrag nopan nowheel focus-ring flex min-h-0 min-w-0 flex-col" aria-busy={state.pending}>
    <SharePageHeader dirty={dirty} locked={locked} onBack={onBack} actions={<>
      {currentPage?.visibility === "public" && <span className="text-muted-foreground mr-1 text-xs">{deadline.expired ? "Expired" : "Published"}</span>}
      {state.preview ? <>
        <Button size="lg" color="primary" type="button" variant="ghost" className={SHARE_HEADER_BUTTON} disabled={locked} onClick={(event) => { event.preventDefault(); setPreviewForm(null); editor.edit() }}>Edit</Button>
        <Button size="lg" color="primary" type="button" variant="outline" className={SHARE_HEADER_BUTTON} disabled={locked} onClick={() => void editor.write("share_with_guests")}>Share privately</Button>
        <Button size="lg" color="primary" type="button" className={SHARE_HEADER_BUTTON} disabled={locked || !data.publishingEnabled} onClick={() => void editor.write("publish")}>{editor.activeAction === "publish" && <LoaderIcon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden />}{currentPage?.visibility === "public" ? "Update" : "Publish"}</Button>
      </> : <>
        <Button size="lg" color="primary" type="button" onClick={() => void editor.review()} variant="outline" className={SHARE_HEADER_BUTTON} disabled={locked}>{editor.activeAction === "review" && <LoaderIcon data-icon="inline-start" className="animate-spin motion-reduce:animate-none" aria-hidden />}Preview</Button>
      </>}
      <Menu key="page-actions" modal><Menu.Trigger disabled={locked}><Button ref={menuTrigger} color="primary" type="button" variant="ghost" size="lg" uniform aria-label="Page actions" className="size-7 rounded-full shadow-none [@media(pointer:coarse)]:size-11" disabled={locked}>{editor.activeAction === "save_draft" ? <LoaderIcon className="animate-spin motion-reduce:animate-none" aria-hidden /> : <MoreIcon aria-hidden />}</Button></Menu.Trigger><Menu.Content align="end" minWidth={180}><div className="particle-ui particle-ui-menu">
        <Menu.Item className={MENU_ITEM} disabled={Boolean(currentPage && !dirty)} onSelect={() => void editor.write("save_draft")}>Save draft</Menu.Item>
        <Menu.Sub><Menu.SubTrigger className={MENU_ITEM}><LayersIcon aria-hidden />Switch page</Menu.SubTrigger>
          <Menu.SubContent minWidth={192}><div className="particle-ui particle-ui-menu max-h-72 overflow-y-auto">
            <Menu.Item className={MENU_ITEM} onSelect={() => choose("new")}>{!currentPage && <CheckIcon aria-label="Current page" />}New page</Menu.Item>
            {recentPages.map(page => <Menu.Item key={page.id} className={MENU_ITEM} onSelect={() => { if (page.id !== currentPage?.id) choose(page.id) }}>
              {currentPage?.id === page.id && <CheckIcon aria-label="Current page" />}<span className="max-w-56 truncate">{page.title || data.choices.find(choice => choice.id === page.particleIds[0] && !choice.reason)?.title || "Untitled page"}</span>
            </Menu.Item>)}
          </div></Menu.SubContent>
        </Menu.Sub>
        {data.publishingEnabled && data.expirySupported && <Menu.Item className={MENU_ITEM} onSelect={() => setExpiryOpen(true)}><ClockIcon aria-hidden />Link expiration…</Menu.Item>}
        {publicPath && <Menu.Item className={MENU_ITEM} onSelect={() => void copyLink()}><CopyIcon aria-hidden />Copy link</Menu.Item>}
        {currentPage?.visibility === "public" && <Menu.Item className={MENU_ITEM} onSelect={() => { setCopyNotice(null); void editor.write("make_private") }}><LockIcon aria-hidden />Make Private</Menu.Item>}
      </div></Menu.Content></Menu>
    </>} />
    <motion.div key={state.preview ? "preview" : "edit"} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reduce ? 0 : 0.15 }} className="min-w-0">
      {state.preview ? <Preview snapshot={state.preview.snapshot} imagePreviews={state.preview.imagePreviews} documentPreviews={state.preview.documentPreviews} embedded renderEditorForm={(item, front) => <ShareFormCardFaces formTitle={item.title} disabled={locked} open={previewForm === item.id} onOpenChange={open => setPreviewForm(open ? item.id : null)} renderResponses={() => renderResponses(item.id)}>{front}</ShareFormCardFaces>} /> : <div className={cn(SHARE_PAGE_COLUMN, "py-4")} onKeyDown={event => {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !event.defaultPrevented && !locked && !(event.target instanceof Element && event.target.closest("form"))) {
          event.preventDefault()
          void editor.review()
        }
      }}>
        <SharePageOrganizationCard name={organization?.name ?? "Organization"} primaryColor={organization?.primaryColor} heading="h2" logoSrc={editLogo} />
        <SharePageMembers renderFront={renderFront} canShowFormResponses={key => data.choices.some(choice => choice.id === key && choice.isForm && !choice.reason)} renderFormResponses={renderResponses} choices={data.choices} selected={state.draft.particleIds} disabled={locked} invalid={state.field === "particleIds"} errorId={state.error ? `${id}-error` : undefined} onToggle={editor.toggle} onMove={editor.move} onReorder={editor.reorder} />
      </div>}
    </motion.div>
    <div className="mx-auto flex w-full max-w-[46rem] flex-col gap-3 px-4 pb-6 sm:px-6">
      {!data.publishingEnabled && <p className="text-muted-foreground text-xs">Public sharing is unavailable. You can save a private draft.</p>}
      {currentPage?.guestSharingReady && <><Button size="lg" color="primary" type="button" variant="outline" className="min-h-11 w-fit rounded-xl" disabled={locked || dirty} aria-expanded={peopleOpen} aria-controls={`${id}-people`} onClick={() => setPeopleOpen(!peopleOpen)}>People</Button>
        {peopleOpen && <div id={`${id}-people`}><PageAccessManager key={currentPage.id} pageId={currentPage.id} onLockChange={setAccessLocked} /></div>}</>}
      {currentPage?.visibility === "public" && <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
        {publicPath && <a href={publicPath} target="_blank" rel="noopener noreferrer" className="focus-ring inline-flex min-h-7 w-fit items-center rounded-md underline underline-offset-4 [@media(pointer:coarse)]:min-h-11">Open public page</a>}
      </div>}
      {copyNotice && <p className="text-muted-foreground text-xs" role="status">{copyNotice}</p>}
      {state.preview?.snapshot.items.some((item) => item.content.kind === "form") && <p className="text-muted-foreground text-xs">Sharing enables these forms to receive private responses in Coach House. Only the primary form manager can publish. Form collaborators can review responses according to their access. Page access does not grant response access.</p>}
      {state.error && <Alert ref={errorRegion} tabIndex={-1} color="danger" id={`${id}-error`} className="focus-ring rounded-2xl" description={state.error} actions={<Button color="primary" type="button" variant="outline" size="md" className="mt-2 w-fit rounded-full" disabled={state.pending} onClick={() => state.uncertain ? void editor.retry() : choose(currentPage?.id ?? "new")}>{state.uncertain ? "Retry save" : "Reload saved page"}</Button>} />}
      <p className="sr-only" role="status" aria-live="polite">{state.pending ? "Saving or preparing preview…" : state.notice ?? ""}</p>
    </div>
    {expiryOpen && <ShareLinkExpirationDialog initialValue={state.expiryInput} onApply={editor.setExpiry}
      onClose={() => setExpiryOpen(false)} onReturnFocus={() => menuTrigger.current?.focus()} />}
    <AlertDialog open={switchTo !== null} onOpenChange={(open) => { if (!open) setSwitchTo(null) }}><AlertDialogContent className="rounded-3xl shadow-none"><AlertDialogHeader><AlertDialogTitle>Discard page changes?</AlertDialogTitle><AlertDialogDescription>Your saved page and current publication will stay unchanged.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel className="rounded-full">Keep editing</AlertDialogCancel><AlertDialogAction className="rounded-full" onClick={() => { const target = switchTo; setSwitchTo(null); if (target) onChoose(target) }}>Discard changes</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </section>
}
