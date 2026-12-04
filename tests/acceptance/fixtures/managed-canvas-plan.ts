export const financePlanPrompt = "Create a canvas plan for a volunteer orientation with 12 attendees and a $300 budget. Include a one-page event brief, a budget with three line items totaling $300, and a signup form asking for name and preferred shift. Keep them together as one plan for me to review and add to the canvas."
export const financePlanReply = {
  kind: "canvas_plan", title: "Volunteer orientation", summary: "Welcome 12 volunteers and prepare a $300 orientation.",
  items: [
    { kind: "note", title: "Event brief", body: "Welcome 12 volunteers. Review the organization’s mission, practice orientation tasks in pairs, and record each person’s preferred shift before closing." },
    { kind: "budget", title: "Orientation budget", rows: [{ category: "Materials", amount: "60.00" }, { category: "Refreshments", amount: "90.00" }, { category: "Venue", amount: "150.00" }] },
    { kind: "form", title: "Volunteer signup", questions: [{ type: "text", label: "Name", required: true }, { type: "single_choice", label: "Preferred shift", required: true, options: ["Morning", "Afternoon"] }] },
  ],
}
