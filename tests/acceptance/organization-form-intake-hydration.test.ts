import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { OrganizationFormIntake } from "@/features/organization-forms/components/organization-form-intake"

describe("public intake before JavaScript is ready", () => {
  it("disables answers and submission in SSR so visible input cannot diverge from controlled answers", () => {
    const html = renderToStaticMarkup(createElement(OrganizationFormIntake, {
      formId: "10000000-0000-4000-8000-000000000001",
      versionId: "10000000-0000-4000-8000-000000000002", organization: "Synthetic organization",
      definition: { questions: [{ id: "10000000-0000-4000-8000-000000000003", type: "text", label: "Name", required: false }] },
    }))
    expect(html).toMatch(/<fieldset(?=[^>]*\bdisabled="")[^>]*>/)
    expect(html).toMatch(/<button(?=[^>]*\btype="submit")(?=[^>]*\bdisabled="")[^>]*>/)
    expect(html).toContain("Your answers")
    expect(html).not.toContain("Response received")
  })
})
