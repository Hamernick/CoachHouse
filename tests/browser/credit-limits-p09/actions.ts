import type { AiCreditLimits } from "@/features/ai-credits/limit-types"
async function call(action: string, input: unknown): Promise<AiCreditLimits> {
  const response = await fetch(`/fixture/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}
export const loadAiCreditLimits = (organizationId: string) => call("read", { organizationId })
export const saveAiCreditLimit = (input: unknown) => call("save", input)
export const saveAiCreditMemberDefault = (input: unknown) => call("default", input)
