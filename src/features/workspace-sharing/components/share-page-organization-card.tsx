import { WorkspaceNodeFrameRoot } from "@/components/workspace/workspace-node-frame"
import { GridPattern } from "@/components/ui/shadcn-io/grid-pattern"
import { ORG_BANNER_ASPECT_RATIO } from "@/lib/organization/banner-spec"
import { PublicPageLogo } from "./public-page-logo"

export const SHARE_PAGE_COLUMN = "mx-auto flex w-full max-w-[46rem] flex-col gap-4 px-4 sm:px-6"

export function SharePageOrganizationCard({ name, primaryColor, logoSrc, heading: Heading }: {
  name: string
  primaryColor?: string
  logoSrc?: string
  heading: "h1" | "h2"
}) {
  return <WorkspaceNodeFrameRoot aria-label={name} className="bg-card relative isolate min-w-0 overflow-hidden rounded-[28px] border border-border/60 shadow-sm">
    <div aria-hidden data-organization-banner className="bg-muted relative max-h-36 overflow-hidden border-b border-border/60"
      style={{ aspectRatio: ORG_BANNER_ASPECT_RATIO }}>
      {primaryColor && <div className="absolute inset-0 opacity-15" style={{ backgroundColor: primaryColor }} />}
      <GridPattern className="inset-y-[-30%] h-[200%] skew-y-12 opacity-60 [mask-image:radial-gradient(ellipse_at_center,black,transparent)]" />
    </div>
    <div data-organization-identity className="relative px-5 pb-5 pt-9 sm:px-6">
      <div className="bg-card absolute -top-7 rounded-2xl border border-border/60 p-1">
        <PublicPageLogo key={logoSrc ?? name} src={logoSrc} name={name} primaryColor={primaryColor} />
      </div>
      <Heading className="min-w-0 break-words text-balance text-lg font-semibold leading-snug sm:text-xl">{name}</Heading>
    </div>
  </WorkspaceNodeFrameRoot>
}
