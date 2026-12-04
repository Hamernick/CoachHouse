import { Fragment, type ReactNode } from "react"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import type { WorkspacePageSnapshot } from "../types"
import { SHARE_PAGE_COLUMN, SharePageOrganizationCard } from "./share-page-organization-card"
import { SharePageParticleCard, type AssetPresentation } from "./share-page-particle-card"

type PublicItem = WorkspacePageSnapshot["items"][number]

/** Server-rendered shared frame anatomy. No React Flow, editor, iframe or
 * provider SDK is needed to read a branded page. */
export function PublicWorkspacePage({ snapshot, locale, embedded = false, interactiveForms = !embedded, documentPreviews, imagePreviews, imageAudience, renderEditorForm }: { renderEditorForm?: (item: PublicItem, front: ReactNode) => ReactNode; snapshot: WorkspacePageSnapshot; locale?: string; embedded?: boolean } & AssetPresentation) {
  const Root = embedded ? "div" : "main"
  const logoId = snapshot.brand.logo?.assetId
  const logoSrc = logoId ? imagePreviews?.[logoId] ?? `/api/public/workspace-page-assets/${logoId}?audience=${imageAudience ?? "public"}` : undefined
  return <Root aria-label={embedded ? "Public page preview" : undefined} className={cn(SHARE_PAGE_COLUMN, embedded ? "py-4" : "min-h-svh pt-10 pb-[max(2rem,env(safe-area-inset-bottom))] sm:pt-16")}>
    <header><SharePageOrganizationCard name={snapshot.brand.name} primaryColor={snapshot.brand.primaryColor} logoSrc={logoSrc} heading={embedded ? "h2" : "h1"} /></header>
    <section aria-label="Shared Particles" className="flex min-w-0 flex-col gap-3">
      {snapshot.items.map((item) => {
        const front = <SharePageParticleCard item={item} organization={snapshot.brand.name} locale={locale} embedded={embedded}
          interactiveForms={interactiveForms} documentPreviews={documentPreviews} imagePreviews={imagePreviews} imageAudience={imageAudience} />
        return <Fragment key={item.id}>{embedded && renderEditorForm && item.content.kind === "form" ? renderEditorForm(item, front) : front}</Fragment>
      })}
    </section>
  </Root>
}

export function PublicWorkspacePageLoading() {
  return <main className="mx-auto flex min-h-svh w-full max-w-[46rem] flex-col gap-6 px-4 py-10 sm:px-6 sm:py-16" aria-busy="true" aria-label="Loading shared page">
    <span className="sr-only" role="status">Loading shared page…</span>
    <Skeleton className="h-11 w-56 max-w-full rounded-xl motion-reduce:animate-none" />
    {[0, 1, 2].map((index) => <Skeleton key={index} className="h-40 w-full rounded-[28px] motion-reduce:animate-none" />)}
  </main>
}
