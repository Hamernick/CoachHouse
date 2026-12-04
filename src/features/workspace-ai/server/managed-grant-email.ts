import "server-only"
import {
  officialGrantUrl,
  publicGrantDeadline,
  type PublicGrantsEvidence,
} from "@/lib/workspace/managed-public-grants"
import { managedCommunicationDraftSchema } from "../lib/managed-communication-draft"

/** Only verified notice facts are attributed. The ask does not claim an award,
 * a matching pledge, an applicant relationship or an enabled donation channel. */
export function fundraisingEmail(evidence: PublicGrantsEvidence) {
  const notices = evidence.notices.map((notice) => {
    const title =
      notice.title
        .replace(/[\u0000-\u001f\u007f]+/g, " ")
        .trim()
        .slice(0, 120) || `Notice ${notice.externalId}`
    const deadline = publicGrantDeadline(notice)
    return `${title} — ${notice.status}. ${deadline}\n${officialGrantUrl(notice.externalId)}`
  })
  const email = {
    kind: "email_draft" as const,
    subject: "Help us prepare for grant opportunities",
    body: [
      "Dear supporter,",
      `We are reviewing these funding opportunities. We checked these Grants.gov notices on ${evidence.observedAt.slice(0, 10)}.`,
      ...notices,
      "Would you consider a gift to support the staff time and materials needed to review eligibility and prepare applications? If you can help, please reply so we can discuss the next step.",
      "Thank you for considering this request.",
    ].join("\n\n"),
  }
  managedCommunicationDraftSchema.parse(email)
  return email
}
