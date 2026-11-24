const checkedAt = "2026-11-23T15:30:00.000Z"

const sourcePages = [
  {
    id: "web:1",
    title: "Example Harbor Library room policy",
    href: "/__fixture/work-item-demo/research/room-policy",
    excerpt: "The workshop room seats up to 28 people. Free, public educational programs may request a booking.",
  },
  {
    id: "web:2",
    title: "Example Harbor Library reservation guide",
    href: "/__fixture/work-item-demo/research/reservation-guide",
    excerpt: "Submit room requests at least 14 days in advance. A booking is confirmed when library staff send a written approval.",
  },
] as const

const caveat = "Fictional demo sources. Room availability has not been checked."
const summary = "The library room fits a free workshop for up to 28 people. Apply at least 14 days ahead and wait for written confirmation."
const nextAction = "Request a date for the 24-person workshop."

export const researchDemo = {
  key: "research",
  title: "Workshop room research",
  particleType: "note",
  particleTitle: "Library room research brief",
  prompt: "Use the demo sources to check whether Example Harbor Library can host a free workshop for 24 people. Show the booking steps and cite the sources.",
  publicQuery: "Example Harbor Library community workshop room capacity and reservation policy",
  chatReply: [
    "Using the fictional demo sources, the room fits your 24-person workshop.",
    `- Capacity and eligibility: The room seats up to 28 and accepts free public education programs. [Room policy](${sourcePages[0].href})`,
    `- Booking: Apply at least 14 days ahead. Written confirmation from library staff is required. [Reservation guide](${sourcePages[1].href})`,
    "Availability was not checked. The next step is to request a date.",
  ].join("\n\n"),
  particleText: [
    caveat,
    summary,
    nextAction,
    ...sourcePages.map(source => `${source.title}: ${source.excerpt}`),
  ].join("\n\n"),
  particleHtml: [
    `<p>${caveat}</p>`,
    `<p>${summary}</p>`,
    `<p>${nextAction}</p>`,
    "<ul>",
    ...sourcePages.map(source => `<li><a href="${source.href}">${source.title}</a>. ${source.excerpt}</li>`),
    "</ul>",
  ].join(""),
  sources: sourcePages.map(({ id, title, href }) => ({ id, title, href, checkedAt, revision: null, kind: "web" as const })),
  sourcePages,
} as const
