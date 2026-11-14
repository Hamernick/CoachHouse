import { describe, expect, it, vi } from "vitest"
import { nsfSolicitationUrl, parseNsfApplicationInstructions } from "@/features/workspace-finance/lib/application-instructions"
import { fetchApplicationInstructions } from "@/features/workspace-finance/server/application-instructions"
import { opportunityApplicationSeed } from "@/features/workspace-finance/lib/opportunity-application"
import { normalizeGrantsGovDetail } from "@/features/workspace-finance/lib/grants-gov-detail"
import { notice, now } from "./fixtures/opportunity-match-fixtures"

const legacy = "http://www.nsf.gov/publications/pub_summ.jsp?ods_key=nsf23589"
const canonical = "https://www.nsf.gov/funding/opportunities/circ-community/nsf23-589/solicitation"
const html = (text = "Describe your project. Limit: 15 pages.") => `<h1>NSF 23-589: Test solicitation</h1><h3>Summary</h3><h4>Proposal Preparation</h4><p>Summary only</p><h3>V. Proposal Preparation And Submission Instructions</h3><h4>A. Proposal Preparation Instructions</h4><p>${text}</p><h4>B. Budgetary Information</h4><p>Cost sharing is prohibited.</p><h3>VI. Review Procedures</h3><p>Not preparation instructions</p>`
const response = (body = html()) => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } })

describe("bounded official application instructions", () => {
  it("carries listing deadline qualifications into a cited preparation draft even when full instructions are unsupported", () => {
    const raw = { errorcode: 0, data: { id: 359966, opportunityTitle: "Translation to Practice", docType: "synopsis", synopsis: { opportunityId: 359966, responseDateStr: "2026-11-17-00-00-00", responseDateDesc: "NSF TTP-T and TTP-P Tracks" } } }
    const normalized = normalizeGrantsGovDetail(raw, "359966", now)
    const seed = opportunityApplicationSeed(normalized)
    expect(seed.content).toContain("Deadline: 2026-11-17")
    expect(seed.content).toContain("Published deadline details: NSF TTP-T and TTP-P Tracks")
    expect(seed.content).toContain(`href="${normalized.originalUrl}">Source for deadline details`)
    expect(seed.content).toContain("a listing date does not establish that every track is accepting applications")
    expect(seed.content).toContain("official questions and attachments have not been retrieved")
  })
  it("preserves literal deadline qualifications and line breaks without executing source markup or inventing a missing date", () => {
    const seed = opportunityApplicationSeed({ ...notice(), deadlineDate: null, deadlineDescription: 'Invited proposals only.\n<script>alert("source")</script>' })
    expect(seed.content).toContain("Deadline: [needs information]")
    expect(seed.content).toContain("Invited proposals only.<br />&lt;script&gt;alert(&quot;source&quot;)&lt;/script&gt;")
    expect(seed.content).not.toContain("<script>")
    expect(opportunityApplicationSeed({ ...notice(), deadlineDescription: null }).content).not.toContain("Published deadline details:")
  })
  it("follows only same-publication NSF redirects and sends no private context", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: "/ods/nsf23589" } })).mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: canonical } })).mockResolvedValueOnce(response())
    const result = await fetchApplicationInstructions(legacy, fetchImpl, now)
    expect(result).toMatchObject({ state: "available", sourceUrl: canonical, checkedAt: now, acceptingProposals: "unknown" })
    expect(result.sections).toEqual([{ title: "A. Proposal Preparation Instructions", text: "Describe your project. Limit: 15 pages.", truncated: false }, { title: "B. Budgetary Information", text: "Cost sharing is prohibited.", truncated: false }])
    expect(fetchImpl.mock.calls[0][0]).toBe(legacy.replace("http:", "https:"))
    for (const [, options] of fetchImpl.mock.calls) expect(options).toMatchObject({ method: "GET", redirect: "manual", credentials: "omit", headers: { Accept: "text/html" } })
    expect(JSON.stringify(fetchImpl.mock.calls)).not.toContain("Authorization")
    const seed = opportunityApplicationSeed(notice(), result)
    expect(seed.content).toContain("Official preparation instructions")
    expect(seed.content).toContain("15 pages.")
    expect(seed.content).not.toContain("Summary only")
    expect(seed.content).not.toContain("Not preparation instructions")
  })
  it.each(["https://127.0.0.1/", "https://www.nsf.gov.evil.test/publications/pub_summ.jsp?ods_key=nsf23589", "https://user:pass@www.nsf.gov/publications/pub_summ.jsp?ods_key=nsf23589", "https://www.nsf.gov:8443/publications/pub_summ.jsp?ods_key=nsf23589", "file:///tmp/a", "https://www.nsf.gov/publications/pub_summ.jsp?ods_key=nsf23589&url=http://127.0.0.1/"])("does not fetch unsupported URL %s", async source => {
    const fetchImpl = vi.fn<typeof fetch>()
    expect(nsfSolicitationUrl(source)).toBeNull()
    expect((await fetchApplicationInstructions(source, fetchImpl, now)).state).toBe("unsupported")
    expect(fetchImpl).not.toHaveBeenCalled()
  })
  it.each(["https://127.0.0.1/private", "https://other.nsf.gov/private", "https://www.nsf.gov/funding/opportunities/other/nsf24-123/solicitation"])("rejects redirect outside exact adapter identity: %s", async location => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 302, headers: { location } }))
    expect((await fetchApplicationInstructions(legacy, fetchImpl, now)).state).toBe("unavailable")
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
  it("caps redirect chains and rejects wrong identity, missing full sections, MIME and oversized streamed bodies", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => new Response(null, { status: 302, headers: { location: canonical } }))
    expect((await fetchApplicationInstructions(legacy, fetchImpl, now)).state).toBe("unavailable")
    expect(fetchImpl).toHaveBeenCalledTimes(4)
    for (const item of [response(html().replace("NSF 23-589:", "NSF 24-123:")), response("<h1>NSF 23-589: Missing</h1>"), new Response("PDF", { headers: { "content-type": "application/pdf" } }), response("x".repeat(1024 * 1024 + 1))]) {
      expect((await fetchApplicationInstructions(legacy, async () => item, now)).state).toBe("unavailable")
    }
    expect((await fetchApplicationInstructions(legacy, async () => { throw new Error("timeout") }, now)).state).toBe("unavailable")
  })
  it("detects the official not-accepting alert without claiming an absent alert proves availability", () => {
    const parsed = parseNsfApplicationInstructions(`<h2>Not currently accepting proposals</h2>${html()}`, canonical, "23-589", now)
    expect(parsed.acceptingProposals).toBe("not_accepting")
    expect(parseNsfApplicationInstructions(html(), canonical, "23-589", now).acceptingProposals).toBe("unknown")
  })
  const withTiming = (timing: string, publication = "23-589") => html().replace("<h3>Summary", `<h2>Program Solicitation NSF ${publication}</h2><p>Public agency information.</p>${timing}<h3>Summary`)
  it("preserves a future submission window and applicant-local cutoff with its source, without claiming open status or eligibility", () => {
    const timing = "<p>Submission Window Date(s) (due by 5 p.m. submitting organization's local time):</p><p>January 04, 2027 - January 29, 2027</p><p>October 18, 2027 - November 19, 2027</p>"
    const parsed = parseNsfApplicationInstructions(withTiming(timing), canonical, "23-589", now)
    expect(parsed.submissionTiming).toEqual({ text: expect.stringContaining("January 04, 2027 - January 29, 2027"), truncated: false })
    expect(parsed.submissionTiming?.text).toContain("5 p.m. submitting organization's local time")
    expect(parsed.submissionTiming?.text).toContain("October 18, 2027 - November 19, 2027")
    expect(parsed.submissionTiming?.text).not.toContain("Public agency information")
    expect(parsed.submissionTiming?.text).not.toContain("Summary only")
    expect(parsed.acceptingProposals).toBe("unknown")
    const seed = opportunityApplicationSeed(notice(), parsed)
    expect(seed.content).toContain("Published submission timing")
    expect(seed.content).toContain("January 04, 2027 - January 29, 2027")
    expect(seed.content).toContain("5 p.m. submitting organization&#39;s local time")
    expect(seed.content).toContain(`href="${canonical}">Source for submission timing`)
    expect(seed.content).toContain("does not establish that submissions are accepted today")
    expect(seed.content).not.toContain("America/New_York")
  })
  it("keeps preliminary, full and supplement deadlines and their scope together instead of picking a single date", () => {
    const timing = "<p>Preliminary Proposal Due Date(s) (due by 5 p.m. local time):</p><p>December 02, 2026</p><p>Full Proposal Deadline(s) (due by 5 p.m. local time):</p><p>July 27, 2027 - Invited proposals only</p><p>Supplement Due Date(s):</p><p>Proposals Accepted Anytime - Supplement track only</p>"
    const parsed = parseNsfApplicationInstructions(withTiming(timing), canonical, "23-589", now)
    for (const text of ["Preliminary Proposal", "December 02, 2026", "July 27, 2027", "Invited proposals only", "Supplement track only"]) expect(parsed.submissionTiming?.text).toContain(text)
    expect(parsed.acceptingProposals).toBe("unknown")
  })
  it.each(["wrong-publication", "duplicate-header", "unbounded-header", "summary-only"])("does not promote unverified %s timing to the application", kind => {
    const timing = "<p>Submission Window Date(s):</p><p>Unverified deadline</p>"
    const source = kind === "wrong-publication" ? withTiming(timing, "24-123") : kind === "duplicate-header" ? withTiming(timing) + `<h2>Program Solicitation NSF 23-589</h2>${timing}<h3>Footer</h3>` : kind === "unbounded-header" ? html() + `<h2>Program Solicitation NSF 23-589</h2>${timing}` : html().replace("<p>Summary only</p>", timing)
    const parsed = parseNsfApplicationInstructions(source, canonical, "23-589", now)
    expect(parsed.submissionTiming).toBeUndefined()
    const seed = opportunityApplicationSeed(notice(), parsed)
    expect(seed.content).toContain("Submission windows and cutoff details were not retrieved")
    expect(seed.content).not.toContain("Unverified deadline")
  })
  it("bounds timing within the existing total source budget and marks excerpts without executing source markup", () => {
    const timing = `<p>Submission Window Date(s):</p><p>&lt;em&gt;literal&lt;/em&gt;${"x".repeat(4000)}</p><script>hidden instruction</script>`
    const parsed = parseNsfApplicationInstructions(withTiming(timing).replace("Describe your project. Limit: 15 pages.", "y".repeat(31000)), canonical, "23-589", now)
    expect(parsed.submissionTiming?.text).toHaveLength(3500)
    expect(parsed.submissionTiming?.truncated).toBe(true)
    expect(parsed.sections.reduce((size, section) => size + section.text.length, parsed.submissionTiming!.text.length)).toBeLessThanOrEqual(30000)
    const seed = opportunityApplicationSeed(notice(), parsed)
    expect(seed.content).toContain("&lt;em&gt;literal&lt;/em&gt;")
    expect(seed.content).toContain("[Excerpt: read the complete official timing instructions.]")
    expect(seed.content).not.toContain("hidden instruction")
  })
  it("retains award, eligibility, deadline, cost and reporting requirements with source version and linked editable responses", () => {
    const full = html().replace("<h3>V.", "<h3>III. Award Information</h3><p>Awards last two years.</p><h3>IV. Eligibility Information</h3><p>Applicant must meet the published conditions.</p><h3>V.")
      .replace("<h3>VI.", "<h4>C. Due Dates</h4><p>Submit by 5 p.m. local time on December 1.</p><h3>VI.")
      + "<h3>VII. Award Administration Information</h3><h4>C. Reporting Requirements</h4><p>Annual project reports are required.</p><h3>VIII. Agency Contacts</h3><p>Contact details</p>"
    const parsed = parseNsfApplicationInstructions(full, canonical, "23-589", now)
    expect(parsed).toMatchObject({ state: "available", sourceVersion: "NSF 23-589", missingSections: [] })
    expect(parsed.sections.map(section => section.text)).toEqual([
      "Describe your project. Limit: 15 pages.", "Cost sharing is prohibited.",
      "Submit by 5 p.m. local time on December 1.", "Awards last two years.",
      "Applicant must meet the published conditions.", "Annual project reports are required.",
    ])
    const seed = opportunityApplicationSeed(notice(), parsed)
    expect(seed.content).toContain("Version NSF 23-589")
    expect(seed.content).toContain("Listing revision 1")
    expect(seed.content).toContain(`href="${canonical}">Source for R1:`)
    expect(seed.content).toContain("[needs information for R6:")
    expect(seed.content).toContain("Annual project reports are required.")
    for (const heading of ["1. Eligibility and go/no-go decision", "2. Evidence and questions", "3. Draft the application", "4. Effort and cost decision", "5. Review before submitting", "6. User-owned submission"]) expect(seed.content).toContain(heading)
    expect(seed.content).toContain("estimated staff hours, hourly cost and currency, required cash match with source")
    expect(seed.content).toContain("User estimates and assumptions, not published facts")
    expect(seed.content).not.toContain("Contact details")
  })
  it("discloses missing supporting sections and preserves preparation preambles instead of inferring requirements", () => {
    const parsed = parseNsfApplicationInstructions(html().replace("<h4>A.", "<p>All proposals must include the required cover sheet.</p><h4>A."), canonical, "23-589", now)
    expect(parsed.sections[0].text).toBe("All proposals must include the required cover sheet.")
    expect(parsed.missingSections).toEqual(["III. Award Information", "IV. Eligibility Information", "VII. Award Administration Information"])
    const seed = opportunityApplicationSeed(notice(), parsed)
    expect(seed.content).toContain("Not retrieved: III. Award Information; IV. Eligibility Information; VII. Award Administration Information")
    expect(seed.content).toContain("Missing sections are unknown")
    expect(opportunityApplicationSeed(notice()).content).toContain("official questions and attachments have not been retrieved")
  })
  it("rejects ambiguous repeated preparation sections and marks bounded supporting coverage without losing known requirements", () => {
    expect(parseNsfApplicationInstructions(html() + html().replace(/<h1>[\s\S]*?<\/h1>/, ""), canonical, "23-589", now).state).toBe("unavailable")
    const large = html("x".repeat(11000)).replace("<h3>VI.", `<h4>C. Due Dates</h4><p>${"y".repeat(11000)}</p><h4>D. Submission</h4><p>${"z".repeat(11000)}</p><h3>VI.`)
      + "<h3>VII. Award Administration Information</h3><p>Annual reports required.</p>"
    const parsed = parseNsfApplicationInstructions(large, canonical, "23-589", now)
    expect(parsed.state).toBe("available")
    expect(parsed.sections.reduce((length, section) => length + section.text.length, 0)).toBe(30000)
    expect(parsed.sections.at(-1)?.truncated).toBe(true)
    expect(parsed.missingSections).toContain("VII. Award Administration Information")
    expect(opportunityApplicationSeed(notice(), parsed).content).toContain("[Excerpt: read the complete official section.]")
  })
  it.each(["23-589", "24-123"])("rejects a second solicitation h1 for %s instead of attributing its requirements to the first", async publication => {
    const combined = `<h1>NSF 23-589: First solicitation</h1>${html().replace("NSF 23-589:", `NSF ${publication}:`)}`
    expect(() => parseNsfApplicationInstructions(combined, canonical, "23-589", now)).toThrow(/identity/)
    expect((await fetchApplicationInstructions(canonical, async () => response(combined), now)).state).toBe("unavailable")
  })
  it("ends source sections at higher-level footer headings and refuses an unbounded final section", () => {
    const reporting = "<h3>VII. Award Administration Information</h3><h4>C. Reporting Requirements</h4><p>Annual reports required.</p>"
    const parsed = parseNsfApplicationInstructions(html() + reporting + "<h2>Related opportunities</h2><p>Unrelated award terms</p><h3>Other content</h3>", canonical, "23-589", now)
    expect(parsed.sections.at(-1)?.text).toBe("Annual reports required.")
    expect(parsed.sections.some(section => /Related opportunities|Unrelated award terms/.test(section.text))).toBe(false)
    const unbounded = parseNsfApplicationInstructions(html() + reporting, canonical, "23-589", now)
    expect(unbounded.missingSections).toContain("VII. Award Administration Information")
    expect(unbounded.sections.some(section => section.text.includes("Annual reports required."))).toBe(false)
  })
  it("removes executable/hidden content, escapes output and explicitly marks bounded excerpts", () => {
    const parsed = parseNsfApplicationInstructions(html('<script>secret instruction</script><style>hidden css</style><template>hidden template</template>Include &lt;em&gt;literal&lt;/em&gt; text. ' + "x".repeat(11000)), canonical, "23-589", now)
    expect(parsed.sections[0].text).not.toMatch(/secret instruction|hidden css|hidden template/)
    expect(parsed.sections[0].text).toHaveLength(10000)
    expect(parsed.sections[0].truncated).toBe(true)
    const seed = opportunityApplicationSeed(notice(), parsed)
    expect(seed.content).toContain("&lt;em&gt;literal&lt;/em&gt;")
    expect(seed.content).toContain("[Excerpt: read the complete official section.]")
  })
  it("records the original funder link from the official detail with field evidence, ignoring unsafe schemes", () => {
    const raw = { errorcode: 0, data: { id: 123, opportunityTitle: "Test", docType: "synopsis", synopsis: { opportunityId: 123, fundingDescLinkUrl: legacy } } }
    const value = normalizeGrantsGovDetail(raw, "123", now)
    expect(value.applicationSourceUrl).toBe(legacy)
    expect(value.evidence).toContainEqual(expect.objectContaining({ field: "applicationSourceUrl", path: "data.synopsis.fundingDescLinkUrl" }))
    raw.data.synopsis.fundingDescLinkUrl = "javascript:alert(1)"
    expect(normalizeGrantsGovDetail(raw, "123", now).applicationSourceUrl).toBeNull()
  })
})
