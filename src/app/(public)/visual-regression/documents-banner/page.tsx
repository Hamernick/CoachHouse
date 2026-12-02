import { headers } from "next/headers"
import { notFound } from "next/navigation"

import { DocumentsTab } from "@/components/organization/org-profile-card/tabs/documents-tab"
import { DocumentsPreview } from "./documents-preview"
import { canAccessVisualRegressionRoute } from "@/lib/visual-regression-access"

export default async function DocumentsBannerVisualRegressionPage({ searchParams }: { searchParams: Promise<{ notes?: string }> }) {
  if (!canAccessVisualRegressionRoute(await headers())) {
    notFound()
  }

  return (
    <main className="bg-background text-foreground flex min-h-screen items-start p-3 sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-4xl">
        {(await searchParams).notes === "1" ? (
          <DocumentsTab
            userId="fixture-user" organizationId="fixture-org" editMode={false} canEdit={false}
            policyEntries={[]} policyProgramOptions={[]} policyPeopleOptions={[]} roadmapSections={[]}
            notes={[{
              moduleId: "vision", moduleIndex: 1, moduleTitle: "Vision", classTitle: "Planning",
              classSlug: "planning", content: "Review the annual survey.", updatedAt: "2026-11-01T12:00:00Z",
              href: "/accelerator/class/planning/module/1?from=documents",
            }]}
          />
        ) : <DocumentsPreview />}
      </div>
    </main>
  )
}
