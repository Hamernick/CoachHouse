import { OrganizationFormIntake } from "@/features/organization-forms/client"
import ReactMarkdown, { defaultUrlTransform } from "react-markdown"
import remarkGfm from "remark-gfm"
import ExternalLinkIcon from "lucide-react/dist/esm/icons/external-link"
import CalendarIcon from "lucide-react/dist/esm/icons/calendar-days"
import MapPinIcon from "lucide-react/dist/esm/icons/map-pin"
import { ParticleButtonLink } from "@/components/ui/particle-ui"
import { WorkspaceNodeFrameRoot, WorkspaceNodeFrameHeader, WorkspaceNodeFrameBody } from "@/components/workspace/workspace-node-frame"
import type { WorkspacePageSnapshot } from "../types"
import { PublicEventTime } from "./public-event-time"
import { PublicPageDocument } from "./public-page-document"
import { PublicPageImage } from "./public-page-image"

export type AssetPresentation = { interactiveForms?: boolean; documentPreviews?: Record<string, string>; imagePreviews?: Record<string, string>; imageAudience?: "public" | "guest" | "editor" }
type PublicItem = WorkspacePageSnapshot["items"][number]
function PublicParticleContent({ content, locale, embedded, organization, interactiveForms, documentPreviews, imagePreviews, imageAudience = "public" }: { content: PublicItem["content"]; organization: string; locale?: string; embedded: boolean } & AssetPresentation) {
  const NoteHeading = embedded ? "h4" : "h3"
  switch (content.kind) {
    case "text": return null
    case "notes": return (
      <div className="prose prose-sm dark:prose-invert max-w-none break-words prose-headings:break-words prose-a:break-all">
        <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml
          urlTransform={(url) => {
            const safe = defaultUrlTransform(url)
            return /^(https?:|mailto:|#)/i.test(safe) ? safe : ""
          }}
          components={{
            h1: ({ children }) => <NoteHeading>{children}</NoteHeading>,
            h2: ({ children }) => <NoteHeading>{children}</NoteHeading>,
            img: ({ alt }) => <span>{alt}</span>,
            a: ({ href, children }) => href ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
            table: ({ children }) => <div className="focus-ring overflow-x-auto rounded-lg" tabIndex={0} role="region" aria-label="Notes table"><table>{children}</table></div>,
          }}
        >{content.markdown}</ReactMarkdown>
      </div>
    )
    case "drive_link": return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <ParticleButtonLink color="primary" variant="outline" size="lg" className="h-auto min-h-11 min-w-0 max-w-full whitespace-normal rounded-full gap-2 py-2 leading-normal shadow-none transition-colors motion-reduce:transition-none"
          href={content.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
          <span className="min-w-0 break-words">Open in Google Drive</span> <ExternalLinkIcon className="size-3.5" aria-hidden />
        </ParticleButtonLink>
        <span className="text-muted-foreground text-xs">Google sign-in may be required.</span>
      </div>
    )
    case "event": return (
      <dl className="flex flex-col gap-2 text-sm">
        {content.startsAt && <div className="flex items-center gap-2"><dt className="sr-only">When</dt><CalendarIcon className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <dd className="min-w-0 break-words"><PublicEventTime value={content.startsAt} locale={locale} /></dd>
        </div>}
        {content.location && <div className="flex items-start gap-2"><dt className="sr-only">Where</dt><MapPinIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden /><dd className="min-w-0 break-words">{content.location}</dd></div>}
      </dl>
    )
    case "color": return <div className="flex items-center gap-2"><span className="size-6 rounded-full border border-border/60" style={{ backgroundColor: content.hex }} aria-hidden /><span className="font-mono text-sm">{content.hex}</span></div>
    case "form": return interactiveForms && content.intakeVersionId ? <OrganizationFormIntake key={content.intakeVersionId} versionId={content.intakeVersionId} definition={content.definition} organization={organization} audience={imageAudience === "guest" ? "guest" : "public"} /> : <div><p className="text-muted-foreground mb-2 text-xs">Form preview</p><ol className="divide-border/60 divide-y divide-dashed">{content.definition.questions.map((question) => <li key={question.id} className="py-3 first:pt-0 last:pb-0"><p className="break-words text-sm">{question.label}{question.required && <span className="text-muted-foreground" aria-label="required"> *</span>}</p>{"options" in question && <ul className="text-muted-foreground mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">{question.options.map((option) => <li key={option}>{option}</li>)}</ul>}</li>)}</ol></div>
    case "image": {
      const src = imagePreviews?.[content.assetId] ?? `/api/public/workspace-page-assets/${content.assetId}?audience=${imageAudience}`
      return <PublicPageImage key={src} src={src} alt={content.alt} width={content.width} height={content.height} />
    }
    case "document": {
      const src = documentPreviews?.[content.assetId] ?? `/api/public/workspace-page-documents/${content.assetId}?audience=${imageAudience}`
      return <PublicPageDocument key={src} src={src} name={content.name} />
    }
  }
}

export function SharePageParticleCard({ item, organization, embedded = false, locale, interactiveForms = !embedded, imagePreviews, documentPreviews, imageAudience }: {
  item: PublicItem; organization: string; embedded?: boolean; locale?: string
} & AssetPresentation) {
  const ContentHeading = embedded ? "h3" : "h2"
  return <WorkspaceNodeFrameRoot aria-label={item.title} className="bg-muted flex min-w-0 flex-col gap-0 rounded-[28px] px-0.5 pt-0 pb-0.5 shadow-none">
    <WorkspaceNodeFrameHeader className="items-center px-4 py-3"><ContentHeading id={embedded ? undefined : `particle-${item.id}`} className="min-w-0 break-words text-sm font-medium">{item.title}</ContentHeading></WorkspaceNodeFrameHeader>
    {(item.description || item.content.kind !== "text") && <WorkspaceNodeFrameBody className="bg-card flex min-w-0 flex-col gap-3 rounded-[25px] p-4 sm:p-5">{item.description && <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{item.description}</p>}<PublicParticleContent content={item.content} organization={organization} interactiveForms={interactiveForms} locale={locale} embedded={embedded} documentPreviews={documentPreviews} imagePreviews={imagePreviews} imageAudience={imageAudience} /></WorkspaceNodeFrameBody>}
  </WorkspaceNodeFrameRoot>
}
