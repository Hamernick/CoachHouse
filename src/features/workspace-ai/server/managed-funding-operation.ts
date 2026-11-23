import "server-only"

import {
  decideChatFundingMatch,
  loadChatFundingComparison,
  opportunityValueLabel,
  refreshSavedChatFundingComparison,
  type ResourceOpportunityMatch,
} from "@/features/workspace-finance/server"
import { projectParticleGraphAudience } from "@/features/workspace-particles/server"
import { createManagedFundingReply, parseManagedFundingReply, type ManagedFundingReply } from "../lib/managed-funding-reply"
import type { ManagedFundingToolArguments } from "../managed-types"
import type { ResearchContext } from "./research-context"
import { ResearchRecoveryError } from "./research-recovery"

type MatchScope = {
  target: { organizationId: string; resourceId: string; resourceRevision: number }
  canvasId: string | null
}
type WorkInput = MatchScope & { id: string; updatedAt: string }
export type AddChatFundingToWork = (input: WorkInput) => Promise<{ state: "added" | "existing" }>

const normal = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim()
const noPrivateReply = (text: string) => createManagedFundingReply({ resourceId: null, references: [], text })
const clipped = (value: string, max: number) => value.length > max ? value.slice(0, max - 1) + "…" : value
const markdown = (text: string) => text.replace(/\s+/g, " ").replace(/[\\\[\]()*_#`<>]/g, "\\$&")
const explicitRefresh = /\b(?:refresh|recheck|verify|latest|fresh|current|up.to.date|check)\b/i

/** The model proposes a route. Only the actor's direct request can authorize a write. */
function fundingWriteSubject(prompt: string, operation: "pursue" | "pass" | "add") {
  if (/[\r\n]/.test(prompt)) return undefined
  const text = normal(prompt).replace(/^(?:(?:please|can you|could you|would you|let['’]s|i want to|i['’]d like to)\s+)+/, "")
    .replace(/[.!?]+$/, "").replace(/,? please$/, "")
  if (operation === "add")
    return /^add (.+?) to (?:(?:my|our|the) )?work(?: (?:list|sidebar))?(?: as an opportunity)?$/.exec(text)?.[1]
  const direct = operation === "pursue" ? /^pursue (.+)$/ : /^pass on (.+)$/
  const record = /^(?:mark|record|save) (.+) as (pursue|pass)$/.exec(text)
  return direct.exec(text)?.[1] ?? (record?.[2] === operation ? record[1] : undefined)
}

function identifiesNotice(subject: string, row: ResourceOpportunityMatch) {
  const title = normal(row.notice.title)
  const name = subject.replace(/^the /, "").replace(/^["“]|["”]$/g, "")
  const id = name.replace(/^(?:grants\.gov )?(?:id |notice |opportunity )?#?/, "")
  return subject === title || name === title || id === row.notice.externalId
}

function reference(row: ResourceOpportunityMatch) {
  return { id: row.id, externalId: row.notice.externalId, updatedAt: row.updatedAt }
}

function statement(row: ResourceOpportunityMatch) {
  const { notice, assessment } = row
  const source = new URL(notice.originalUrl)
  if (source.protocol !== "https:" || source.host !== "www.grants.gov" || source.pathname !== "/search-results-detail/" + notice.externalId)
    throw new Error("The official notice link could not be verified.")
  const hasEvidence = (field: string) => notice.evidence.some(fact =>
    fact.field === field && fact.url === notice.originalUrl && fact.verifiedAt === notice.verifiedAt)
  const requirements = hasEvidence("eligibilityText") ? notice.eligibilityText.trim() : ""
  const publishedEligibility = requirements ? clipped(requirements, 92)
    : hasEvidence("applicantTypes") ? clipped(notice.applicantTypes.map(type => type.description).filter(Boolean).join(", "), 92) : ""
  const fit = row.stale ? "review required" : assessment.fit === "potential" ? "potential fit"
    : assessment.fit === "not_eligible" ? "eligibility criteria unmet" : "eligibility unresolved"
  const fresh = assessment.criteria.some(criterion => criterion.id === "freshness" && criterion.outcome === "pass")
  const share = notice.costSharing === null || !hasEvidence("costSharing") ? "unknown"
    : !notice.costSharing ? "listed as optional"
      : notice.costShareRateBps !== null && notice.costShareBasis && hasEvidence("costShareRateBps") && hasEvidence("costShareBasis")
        ? `${notice.costShareRateBps / 100}% of ${notice.costShareBasis === "award" ? "award" : "project cost"}` : "required"
  const hours = row.need.preparationEstimate?.staffHoursHundredths
  const decision = row.need.decision ? " · " + (row.need.decision.choice === "pursue" ? "Pursue" : "Pass")
    + (row.decisionNeedsReview ? " needs review" : " recorded") : ""
  return `[${markdown(clipped(notice.title, 83))}](${source.href}) (#${notice.externalId})\n`
    + `${markdown(clipped(opportunityValueLabel(notice), 62))} · Deadline ${notice.deadlineDate ?? "unknown"}`
    + (notice.deadlineDate ? ` (${markdown(clipped(notice.deadlineTimezone ?? "cutoff unconfirmed", 34))})` : "")
    + ` · ${notice.status}\nEligibility: ${fit}`
    + (publishedEligibility ? ` (${markdown(publishedEligibility)})` : "")
    + `. Cost share: ${share}. Effort: ${hours == null ? "unknown" : `${hours / 100} staff hours estimated`}.\n`
    + `Source checked ${notice.verifiedAt.slice(0, 16).replace("T", " ")} UTC${fresh ? "" : " · Refresh needed"}${decision}.`
}

function comparisonReply(resourceId: string, rows: ResourceOpportunityMatch[], introduction?: string) {
  return createManagedFundingReply({ resourceId, references: rows.map(reference),
    text: [introduction, ...rows.map(statement)].filter(Boolean).join("\n\n") })
}

export async function assertManagedFundingReplyAccess(context: ResearchContext, summary: string) {
  const funding = parseManagedFundingReply(summary)
  if (!funding?.resourceId) return
  const resource = context.graph.particles.find(item => item.id === funding.resourceId && item.type === "activity" && !item.canvasHidden)
  if (!resource) throw new ResearchRecoveryError("sources_changed")
  try {
    // Recheck the saved match's retained private inputs through its own
    // authority path. Current canvas visibility alone cannot authorize them.
    const { matches } = await loadChatFundingComparison({ canvasId: context.canvasId,
      target: { organizationId: context.target.organizationId, resourceId: resource.id, resourceRevision: resource.revision } })
    if (!funding.references.every(reference => matches.some(match => match.id === reference.id
      && match.notice.externalId === reference.externalId))) throw new Error("Saved funding reference unavailable.")
  } catch { throw new ResearchRecoveryError("sources_changed") }
}

export async function runManagedFundingOperation({ context, prompt, args, previous, addToWork, signal }: {
  context: ResearchContext
  prompt: string
  args: ManagedFundingToolArguments
  previous?: ManagedFundingReply | null
  addToWork: AddChatFundingToWork
  signal: AbortSignal
}) {
  if (prompt.trimStart().startsWith("{")) return noPrivateReply("Send the funding request in chat without an attachment.")
  const subject = args.operation === "compare" ? undefined : fundingWriteSubject(prompt, args.operation)
  if (args.operation !== "compare" && !subject)
    return noPrivateReply("Tell me directly which notice to pursue, pass on, or add to Work.")
  if (args.operation === "compare" && !previous && !/\b(?:grant\w*|fund\w*|eligib\w*|opportunit\w*|notice\w*)\b/i.test(prompt))
    return noPrivateReply("Tell me which funding opportunities you want to compare.")
  signal.throwIfAborted()

  const { particles } = await projectParticleGraphAudience(context.graph, context.user.id)
  const activities = particles.filter(item => item.type === "activity" && !item.canvasHidden
    && !(item.data.widget?.kind === "opportunity" && item.data.widget.work))
  const namedActivity = args.activity ? normal(args.activity) : null
  const chosen = namedActivity ? activities.filter(item => normal(item.title) === namedActivity)
    : previous?.resourceId ? activities.filter(item => item.id === previous.resourceId)
      : activities
  if (chosen.length !== 1)
    return noPrivateReply(chosen.length === 0 ? "I couldn’t find that activity in this workspace. Tell me its name."
      : "Which workspace activity should I use for the funding comparison?")
  const activity = chosen[0]
  const scope = { target: { organizationId: context.target.organizationId, resourceId: activity.id, resourceRevision: activity.revision }, canvasId: context.canvasId }

  try {
    const { matches } = await loadChatFundingComparison(scope)
    if (!matches.length) return noPrivateReply("There are no saved funding notices for that activity yet.")
    if (args.operation === "compare") {
      const queries = [...new Set(args.notices.map(normal))]
      let selected = queries.length ? matches.filter(row => queries.includes(normal(row.notice.title)) || queries.includes(row.notice.externalId))
        : matches.length <= 2 ? matches : []
      if (!selected.length || (queries.length > 0 && queries.length !== selected.length))
        return noPrivateReply("Tell me the title or Grants.gov ID of up to two saved notices to compare.")
      if (args.refresh && explicitRefresh.test(prompt) && !/\b(?:do not|don[’']t|never) (?:refresh|recheck|verify|check)\b/i.test(prompt)) {
        signal.throwIfAborted()
        const current = await refreshSavedChatFundingComparison({ ...scope, matchIds: selected.map(row => row.id) })
        selected = selected.map(row => current.matches.find(match => match.id === row.id) ?? row)
      }
      return comparisonReply(activity.id, selected)
    }

    // Resolve writes from the actor's text or a single immediately preceding
    // receipt. A tool argument alone cannot select a write target.
    if (!subject) return noPrivateReply("Tell me which notice you want to act on.")
    let matching = matches.filter(row => identifiesNotice(subject, row))
    if (!matching.length && /^(?:it|that|this)(?: (?:funding )?(?:notice|grant|opportunity))?$/.test(subject)
      && previous?.resourceId === activity.id && previous.references.length === 1) {
      matching = matches.filter(row => row.id === previous.references[0].id)
    }
    if (matching.length !== 1) return noPrivateReply("Tell me the exact title or Grants.gov ID of the notice you want to act on.")
    const selected = matching[0]
    const prior = previous?.resourceId === activity.id && previous.references.find(row => row.id === selected.id)
    if (!prior || prior.updatedAt !== selected.updatedAt || selected.stale) {
      return comparisonReply(activity.id, [selected], "Review the current notice, then repeat your choice.")
    }
    signal.throwIfAborted()
    if (args.operation === "add") {
      const receipt = await addToWork({ ...scope, id: selected.id, updatedAt: prior.updatedAt })
      return createManagedFundingReply({ resourceId: activity.id, references: [reference(selected)], workAdded: true,
        text: `**${markdown(clipped(selected.notice.title, 130))}** ${receipt.state === "added" ? "was added" : "is already"} in Work as an opportunity.` })
    }
    const result = await decideChatFundingMatch({ ...scope, id: selected.id, updatedAt: prior.updatedAt, choice: args.operation })
    const confirmed = result.matches.find(row => row.id === selected.id)
    if (!confirmed) throw new Error("Decision receipt missing.")
    return comparisonReply(activity.id, [confirmed], `Recorded **${args.operation === "pursue" ? "Pursue" : "Pass"}**.`)
  } catch {
    return noPrivateReply("I couldn’t verify that funding request. Check Finance access and confirm the saved notice is current.")
  }
}
