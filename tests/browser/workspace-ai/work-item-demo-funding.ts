import type { ManagedDocumentDraft } from "../../../src/features/workspace-ai/lib/managed-document-draft"

const opportunity = {
  title: "Tool Library Mini-Grant (demo)",
  funder: "Juniper Bridge Fund (fictional)",
  maximumAwardCents: 750_000,
  deadline: "2027-01-15",
}

const sources = [
  {
    title: "Fictional grant notice",
    url: "https://example.org/coach-house-demo/tool-library-grant",
    excerpt: "Awards up to $7,500 support nonprofit tool-lending and repair programs. The application closes January 15, 2027.",
  },
  {
    title: "Fictional application guide",
    url: "https://example.org/coach-house-demo/tool-library-application-guide",
    excerpt: "Include a project narrative, an itemized budget, a lending schedule, and a partner letter.",
  },
]

const draft = {
  kind: "document_draft",
  title: "Tool Library Mini-Grant application (demo)",
  body: [
    "Fictional application draft",
    "Harborview Tool Library requests $6,000 from the Juniper Bridge Fund to launch a free tool-lending program and six repair clinics. From April through September 2027, volunteers will orient borrowers, maintain the inventory, and lead repair sessions.",
    "Target outcomes: 45 participating households and 75 loans by September. We will track unique borrowers, checkout counts, and clinic attendance.",
    "Proposed budget: $3,000 for shared tools, $1,200 for repair supplies, $1,200 for clinic staffing, and $600 for access supports.",
    "Before submitting: confirm applicant eligibility and secure the partner letter and lending schedule.",
    ...sources.map(source => `${source.title}: ${source.url}`),
  ].join("\n\n"),
} satisfies ManagedDocumentDraft

export const fundingDemo = {
  key: "funding",
  prompt: `Draft the application for ${opportunity.title} in Work. Include a budget, outcomes, and source links.`,
  title: opportunity.title,
  chatReply: [
    "Fictional funding example. Here’s an editable application draft requesting $6,000 for a tool-lending program and six repair clinics.",
    "The draft includes an itemized budget, outcome targets, and a checklist for the partner letter and lending schedule.",
    ...sources.map(source => `[${source.title}](${source.url})`),
  ].join("\n\n"),
  particleType: "activity",
  particleText: "Funding draft for Harborview Tool Library. $6,000 proposed for tool lending and six repair clinics. Open the editable application for the budget and source links.",
  opportunity,
  sources,
  draft,
} as const
