"use client"

import { OrganizationNarrativeContent } from "@/components/organization/org-profile-card/organization-narrative-content"
import { stripHtml } from "@/lib/markdown/convert"
import type { EmailRecipients } from "@/lib/roadmap/email-recipients"
import { ParticleEmailDraft } from "./particle-email-draft"

export function SavedParticleEmailDraft({ title, html, recipients }: {
  title: string; html: string; recipients?: EmailRecipients
}) {
  return <ParticleEmailDraft title={title} value={{
    from: "", to: "", cc: "", bcc: "", ...recipients, subject: title, body: stripHtml(html),
  }}>
    <OrganizationNarrativeContent value={html} />
  </ParticleEmailDraft>
}
