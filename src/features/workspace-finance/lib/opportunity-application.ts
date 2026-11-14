import { z } from "zod"
import { officialOpportunityNoticeSchema, type OfficialOpportunityNotice } from "../matching-types"
import { opportunityValueLabel } from "./opportunity-matching"
import type { ApplicationInstructions } from "./application-instructions"

export const applicationSectionId = (matchId: string) => `application-${z.uuid().parse(matchId)}`
const escape = (text: string) => text.replace(/[&<>"']/g, value => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[value]!)
const excerpt = (text: string, limit: number) => escape(text.length > limit ? `${text.slice(0, limit)}\n[Excerpt: read the complete official notice.]` : text)

/** A preparation worksheet, not an extracted official application form or AI output.
 * Accepts public notice facts only: private funding reviews never enter shared documents. */
export function opportunityApplicationSeed(input: OfficialOpportunityNotice, instructions?: ApplicationInstructions) {
  const notice = officialOpportunityNoticeSchema.parse(input)
  const title = `Application — ${notice.title}`.slice(0, 200)
  const content = [
    `<h1>${escape(title)}</h1>`,
    "<p>Preparation draft. Nothing has been submitted. These are planning prompts, not the funder's application questions. Verify the official forms, attachments and limits before use.</p>",
    `<h2>Official source</h2><p><a href="${escape(notice.originalUrl)}">${escape(notice.title)}</a></p>`,
    `<p>${escape(notice.agency)} · Checked ${escape(notice.verifiedAt)}${notice.updatedDate ? ` · Updated ${escape(notice.updatedDate)}` : ""}${notice.sourceRevision ? ` · Listing revision ${escape(notice.sourceRevision)}` : ""}</p>`,
    `<p>${escape(opportunityValueLabel(notice))}. This is a published award range, not a requested amount or secured funding.</p>`,
    `<p>Deadline: ${escape(notice.deadlineDate ?? "[needs information]")}. Confirm the exact cutoff and time zone in the official notice.</p>`,
    ...(notice.deadlineDescription ? [`<p>Published deadline details: ${escape(notice.deadlineDescription).replace(/\n/g, "<br />")}</p><p><a href="${escape(notice.originalUrl)}">Source for deadline details</a>. Confirm which track and submission window apply; a listing date does not establish that every track is accepting applications.</p>`] : []),
    `<h2>Published program summary</h2><p>${excerpt(notice.summary || "[needs information]", 4000)}</p>`,
    `<h2>Published eligibility</h2><p>${excerpt(notice.eligibilityText || "[needs information: read the official notice and attachments]", 4000)}</p>`,
    "<h2>1. Eligibility and go/no-go decision</h2><p>Planning step, not a funder decision. Compare the published eligibility and official requirements below with evidence you are permitted to use.</p><p>[needs information: eligible applicant and project, evidence/source, unresolved or conflicting requirements, decision to proceed or pause, reviewer and date]</p>",
    ...(instructions?.state === "available" ? [
      `<h2>Official preparation instructions</h2><p>Source excerpts, not completed answers. References R1 onward identify source sections, not individual application questions. Check the full solicitation, referenced policies and attachments before submitting. <a href="${escape(instructions.sourceUrl!)}">Official solicitation</a> · Checked ${escape(instructions.checkedAt)}${instructions.sourceVersion ? ` · Version ${escape(instructions.sourceVersion)}` : ""}</p>`,
      ...(instructions.submissionTiming ? [
        `<h3>Published submission timing</h3><p>${escape(instructions.submissionTiming.text).replace(/\n/g, "<br />")}${instructions.submissionTiming.truncated ? "<br />[Excerpt: read the complete official timing instructions.]" : ""}</p><p><a href="${escape(instructions.sourceUrl!)}">Source for submission timing</a>. Published wording does not establish that submissions are accepted today. Confirm the applicable window and the submitting organization's time zone.</p>`,
      ] : ["<p>Submission windows and cutoff details were not retrieved from the solicitation header. Check the official source before relying on the listing deadline.</p>"]),
      ...(instructions.missingSections?.length ? [`<p>Not retrieved: ${instructions.missingSections.map(escape).join("; ")}. Missing sections are unknown, not evidence that no requirements apply.</p>`] : []),
      ...instructions.sections.map((section, index) => `<h3>R${index + 1}. ${escape(section.title)}</h3><p>${escape(section.text).replace(/\n/g, "<br />")}${section.truncated ? "<br />[Excerpt: read the complete official section.]" : ""}</p><p><a href="${escape(instructions.sourceUrl!)}">Source for R${index + 1}: ${escape(section.title)}</a></p><p>[needs information for R${index + 1}: which requirements apply, permitted supporting evidence, unanswered questions, response or attachment draft, owner and review status]</p>`),
    ] : ["<h2>Official application requirements</h2><p>[needs information: official questions and attachments have not been retrieved for this source.]</p>", ...(notice.applicationSourceUrl ? [`<p><a href="${escape(notice.applicationSourceUrl)}">Funder's published instructions</a></p>`] : [])]),
    "<h2>2. Evidence and questions</h2><p>Planning step. Reuse current organization documents you are permitted to use; cite the document and revision. Do not copy restricted facts into this shared organization document without permission.</p><p>[needs information: target resource, applicant, project, community served, existing evidence and the specific gaps for each requirement reference]</p>",
    "<h2>3. Draft the application</h2><p>Planning suggestions, not an official application outline. Work on independent narrative, budget and attachment drafts in parallel. Link each answer to its source requirement above; confirm the official questions before drafting where instructions are missing.</p>",
    "<h3>Narrative and outcomes</h3><p>[needs information: requirement references, permitted evidence, activities, responsible people, schedule, measurable outcomes and response draft within verified word/page limits]</p>",
    "<h3>Request and budget</h3><p>[needs information: requirement references, requested amount, currency, eligible costs, cost sharing and existing funding. Private funding reviews have not been copied into this organization document.]</p>",
    "<h3>Attachments and submission format</h3><p>[needs information: requirement references, required document/form, permitted source and revision, format/page limit, responsible person and ready/missing status]</p>",
    "<h2>4. Effort and cost decision</h2><p>User estimates and assumptions, not published facts. Leave unknown inputs blank. No win probability or expected return is implied.</p><p>[needs information: estimated staff hours, hourly cost and currency, required cash match with source, available match, ongoing reporting/other obligations and their estimated effort/cost, verified deadline/time zone, priority reason and decision]</p>",
    "<h2>5. Review before submitting</h2><ul><li>Check the official application questions, forms, attachments, word limits and submission method against each requirement reference.</li><li>Confirm eligibility, registrations, budget, approvals, deadline and supporting documents; resolve missing, stale or conflicting criteria.</li><li>Review every factual claim and citation. Preparation and saving do not submit an application.</li></ul><p>[needs information: reviewer, review date, unresolved issues and approval to proceed]</p>",
    "<h2>6. User-owned submission</h2><p>Only an authorized person can submit through the funder's official process or make certifications. This document does neither.</p><p>[needs information: verified submission steps, authorized submitter, submission status and receipt after the user submits]</p>",
  ].join("")
  return { title, content }
}
