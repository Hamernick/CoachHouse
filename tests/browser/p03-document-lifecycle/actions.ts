import { initialSection, scope } from "../workspace-ai/fixture-data"
import { applicationSectionId } from "../../../src/features/workspace-finance/lib/opportunity-application"
export { scope }
export const section = { ...initialSection,
  id: applicationSectionId("00000000-0000-4000-8000-000000000080"), slug: "garden-application", title: "Garden application",
  isPublic: false, status: "in_progress" as const,
  content: '<h2>Project narrative</h2><p>Improve this sentence.</p><h2>Manual commitments</h2><p><strong>Keep the volunteer schedule</strong> and <em>partner review</em>.</p><ul><li>Board approval required</li></ul>',
}
export const retained = '<h2>Manual commitments</h2><p><strong>Keep the volunteer schedule</strong> and <em>partner review</em>.</p><ul><li>Board approval required</li></ul>'
export async function readSection() {
  const response = await fetch("/__fixture/state")
  return (await response.json()).section as typeof section
}
