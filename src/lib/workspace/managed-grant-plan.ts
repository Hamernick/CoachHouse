import { z } from "zod"
import {
  officialGrantUrl,
  publicGrantDeadline,
  type PublicGrantsEvidence,
} from "./managed-public-grants"

export const grantPlanPlaceholder = "Grant planning draft prepared."
export const grantPlanBindingSchema = z.strictObject({
  sourceRunId: z.uuid(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
})
export type GrantPlanBinding = z.infer<typeof grantPlanBindingSchema>

export const grantCanvasPlanPlaceholder = "Grant canvas proposal prepared."
export const grantWidgetPlaceholder = "Grant notice comparison prepared."
export const grantEmailPlaceholder = "Fundraising email draft prepared."
const emailRequest =
  /^(?:please )?(?:draft|write|create|prepare) (?:a )?fundraising email (?:using|from|based on) (?:those|these|the (?:previous|saved)) grants\.gov notices[.!?]?$/i
export function requestsGrantEmail(prompt: string) {
  return emailRequest.test(prompt.trim().replace(/\s+/g, " "))
}
const widgetRequest =
  /^(?:please )?(?:show|display|compare) (?:those|these|the (?:previous|saved)) grants\.gov notices (?:as|in) (?:a |an )?(?:comparison |summary )?(?:card|widget)[.!?]?$/i
export function requestsGrantWidget(prompt: string) {
  return widgetRequest.test(prompt.trim().replace(/\s+/g, " "))
}

const canvasRequest =
  /^(?:please )?(?:draft|write|create|prepare) (?:a |an )?(?:grant )?canvas plan (?:using|from|based on) (?:those|these|the (?:previous|saved)) grants\.gov notices[.!?]?$/i
export function requestsGrantCanvasPlan(prompt: string) {
  return canvasRequest.test(prompt.trim().replace(/\s+/g, " "))
}

const request =
  /^(?:please )?(?:draft|write|create|prepare) (?:a |an )?(?:grant (?:application |pursuit )?plan|fundraising plan)(?: draft)? (?:using|from|based on) (?:those|these|the (?:previous|saved)) grants\.gov notices[.!?]?$/i
export function grantReplyPlaceholder(prompt: string) {
  if (requestsGrantEmail(prompt)) return grantEmailPlaceholder
  if (requestsGrantWidget(prompt)) return grantWidgetPlaceholder
  if (requestsGrantCanvasPlan(prompt)) return grantCanvasPlanPlaceholder
  return grantPlanPlaceholder
}

export function requestsSavedGrantPlan(prompt: string) {
  return (
    requestsGrantEmail(prompt) ||
    requestsGrantWidget(prompt) ||
    requestsGrantCanvasPlan(prompt) ||
    request.test(prompt.trim().replace(/\s+/g, " "))
  )
}

/** Fixed application output. Source text is data and remains in the member's
 * draft. Only the original notice links are added. */
export function grantPlanningDocument(evidence: PublicGrantsEvidence) {
  const sections = evidence.notices.map((notice, index) => {
    const title = notice.title
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 100)
    const review =
      notice.deadlineDate && !notice.deadlineDescription && notice.status === "posted"
        ? new Date(
            Date.parse(notice.deadlineDate + "T00:00:00Z") - 7 * 86400000
          )
            .toISOString()
            .slice(0, 10)
        : null
    const timing = notice.deadlineDescription ? publicGrantDeadline(notice) : notice.deadlineDate
      ? `Published deadline ${notice.deadlineDate}.${review ? ` Proposed internal review by ${review}.` : ""}`
      : "The checked notice lists no fixed deadline date."
    const action =
      notice.status === "posted"
        ? "Check applicant eligibility and required attachments in the notice before deciding whether to apply."
        : "Track this forecast for its posted application instructions before committing to a submission."
    return [
      `${index + 1}. ${title}`,
      `Grants.gov lists this notice as ${notice.status}. ${timing}`,
      action,
      officialGrantUrl(notice.externalId),
    ].join("\n")
  })
  return {
    kind: "document_draft" as const,
    title: "Grant pursuit plan",
    body: [
      `Official Grants.gov notices checked ${evidence.observedAt.slice(0, 10)}.`,
      ...sections,
      "Next steps\nAssign a lead to each notice. For each eligible opportunity, list required documents, assign the budget and narrative, then confirm the submission deadline and responsible submitter.",
    ].join("\n\n"),
  }
}
