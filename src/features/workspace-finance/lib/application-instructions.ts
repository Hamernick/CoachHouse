import sanitizeHtml from "sanitize-html"
import { stripHtml } from "@/lib/markdown/convert"

export type ApplicationInstructions = {
  state: "available" | "unsupported" | "unavailable"
  sourceUrl: string | null
  checkedAt: string
  acceptingProposals: "not_accepting" | "unknown"
  sourceVersion?: string
  submissionTiming?: { text: string; truncated: boolean }
  missingSections?: string[]
  sections: { title: string; text: string; truncated: boolean }[]
}

/** A deliberately narrow adapter: arbitrary links and redirect destinations are never fetched. */
export function nsfSolicitationUrl(input: string): { url: string; publication: string } | null {
  try {
    const url = new URL(input)
    if (!["https:", "http:"].includes(url.protocol) || url.hostname !== "www.nsf.gov" || url.port || url.username || url.password) return null
    let publication: string | undefined
    if (url.pathname === "/publications/pub_summ.jsp" && [...url.searchParams.keys()].length === 1) {
      const match = /^nsf(\d{2})(\d{3})$/.exec(url.searchParams.get("ods_key") ?? "")
      if (match) publication = `${match[1]}-${match[2]}`
    } else if (!url.search) {
      publication = /^\/funding\/opportunities\/[a-z0-9-]+\/nsf(\d{2}-\d{3})\/solicitation\/?$/.exec(url.pathname)?.[1]
      const legacyRedirect = /^\/ods\/nsf(\d{2})(\d{3})$/.exec(url.pathname)
      if (legacyRedirect) publication = `${legacyRedirect[1]}-${legacyRedirect[2]}`
    }
    if (!publication) return null
    url.protocol = "https:"; url.hash = ""
    return { url: url.href, publication }
  } catch { return null }
}

/** Extract the numbered full instructions, never the shorter summary or navigation text.
 * External prose stays source data; it is neither an executable instruction nor proof of eligibility. */
export function parseNsfApplicationInstructions(html: string, sourceUrl: string, publication: string, checkedAt: string): ApplicationInstructions {
  const clean = sanitizeHtml(html, { allowedTags: ["h1", "h2", "h3", "h4", "p", "li", "br"], allowedAttributes: {}, nonTextTags: ["script", "style", "textarea", "option", "noscript", "template"] })
  const headingText = (value: string) => stripHtml(value).replace(/\s+/g, " ").trim()
  const titles = [...clean.matchAll(/<h1>([\s\S]*?)<\/h1>/g)]
  if (titles.length !== 1 || !headingText(titles[0][1]).startsWith(`NSF ${publication}:`)) throw new Error("Official solicitation identity could not be verified.")
  const unavailable: ApplicationInstructions = { state: "unavailable", sourceUrl, checkedAt, sourceVersion: `NSF ${publication}`, acceptingProposals: "unknown", sections: [] }
  if ([...clean.matchAll(/<h2>([\s\S]*?)<\/h2>/g)].some(match => /^Not currently accepting proposals$/i.test(headingText(match[1])))) unavailable.acceptingProposals = "not_accepting"
  const headings = [...clean.matchAll(/<h3>([\s\S]*?)<\/h3>/g)].filter(heading => heading.index! > titles[0].index!)
  const boundaries = [...clean.matchAll(/<h[123]>/g)]
  // Timing often lives above the table of contents, outside numbered section V.
  // Keep the literal wording: an applicant-local cutoff is not a known timezone.
  const publicationHeaders = [...clean.matchAll(/<h2>([\s\S]*?)<\/h2>/g)].filter(heading => heading.index! > titles[0].index! && headingText(heading[1]) === `Program Solicitation NSF ${publication}`)
  if (publicationHeaders.length === 1) {
    const header = publicationHeaders[0], end = boundaries.find(next => next.index! > header.index!)
    if (end) {
      const body = clean.slice(header.index! + header[0].length, end.index)
      const timing = [...body.matchAll(/<p>([\s\S]*?)<\/p>/g)].find(part => /^(?:(?:Full|Preliminary) Proposal (?:Deadline|Due Date)|(?:Letters? of Intent|Supplement) Due Date|Submission Window Date)(?:\(s\))?\s*(?:\(|:)/i.test(headingText(part[1])))
      if (timing) {
        const text = stripHtml(body.slice(timing.index)).trim()
        unavailable.submissionTiming = { text: text.slice(0, 3500), truncated: text.length > 3500 }
      }
    }
  }
  const preparation = headings.findIndex(match => /^V\.\s+Proposal Preparation And Submission Instructions$/i.test(headingText(match[1])))
  if (preparation < 0) return unavailable
  const expected = [
    { title: "III. Award Information", pattern: /^III\.\s+Award Information$/i },
    { title: "IV. Eligibility Information", pattern: /^IV\.\s+Eligibility Information$/i },
    { title: "V. Proposal Preparation And Submission Instructions", pattern: /^V\.\s+Proposal Preparation And Submission Instructions$/i },
    { title: "VII. Award Administration Information", pattern: /^VII\.\s+Award Administration Information$/i },
  ]
  let remaining = 30000 - (unavailable.submissionTiming?.text.length ?? 0)
  const sections: ApplicationInstructions["sections"] = [], missingSections: string[] = []
  let hasPreparation = false
  // Reserve the preparation budget first; missing supporting sections remain explicit.
  for (const requirement of [expected[2], expected[0], expected[1], expected[3]]) {
    const matches = headings.map((heading, index) => ({ heading, index })).filter(({ heading }) => requirement.pattern.test(headingText(heading[1])))
    if (matches.length !== 1) { missingSections.push(requirement.title); continue }
    const { heading, index } = matches[0]
    const boundary = boundaries.find(next => next.index! > heading.index!)
    if (!boundary) { missingSections.push(requirement.title); continue }
    const body = clean.slice(heading.index! + heading[0].length, boundary.index)
    const parts = [...body.matchAll(/<h4>([\s\S]*?)<\/h4>/g)]
    if (parts.length > 12) { missingSections.push(requirement.title); continue }
    const chunks = [
      { title: requirement.title, text: stripHtml(body.slice(0, parts[0]?.index)).trim() },
      ...parts.map((part, i) => ({ title: `${index === preparation ? "" : `${requirement.title} — `}${headingText(part[1])}`.slice(0, 200), text: stripHtml(body.slice(part.index! + part[0].length, parts[i + 1]?.index)).trim() })),
    ].filter(chunk => chunk.text)
    let captured = false
    for (const chunk of chunks) {
      if (!remaining) { missingSections.push(requirement.title); break }
      const bounded = chunk.text.slice(0, Math.min(10000, remaining))
      remaining -= bounded.length
      sections.push({ title: chunk.title, text: bounded, truncated: chunk.text.length > bounded.length })
      captured = true
    }
    if (!captured) missingSections.push(requirement.title)
    if (index === preparation && captured) hasPreparation = true
  }
  if (!hasPreparation) return unavailable
  return { ...unavailable, state: "available", sections, missingSections: [...new Set(missingSections)] }
}
