export const firstOrganization = "73000000-0000-4000-8000-000000000001"
export const secondOrganization = "73000000-0000-4000-8000-000000000002"
let organization = firstOrganization
export function selectFixtureOrganization(next: string) { organization = next }
async function call(action: string, input: unknown = {}) {
  const response = await fetch(`/fixture/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ organization, input }) })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}
export const loadCurrentAiUsage = () => call("usage")
export const listOrganizationAccessAction = () => call("members")
export const loadAiCreditLimits = (organizationId: string) => call("limits", { organizationId })
export const saveAiCreditLimit = (input: unknown) => call("save", input)
export const saveAiCreditMemberDefault = (input: unknown) => call("default", input)
export const loadCreditPurchases = (organizationId: string) => call("purchases", { organizationId })
export const loadCreditRefill = async () => null
export const loadAiAllowance = async () => null
export const loadAiUsageHistory = async () => ({ canFilterMembers: false, members: [], rows: [], hasMore: false })
const unavailable = async () => { throw new Error("Outside team budget fixture") }
export const startCreditPurchase = unavailable
export const checkCreditRefill = unavailable
export const continueCreditRefillSetup = unavailable
export const disableCreditRefill = unavailable
export const recoverCreditRefill = unavailable
export const startCreditRefill = unavailable
export const assignAiAllowance = unavailable
export const createOrganizationInviteAction = unavailable
export const removeOrganizationMemberAction = unavailable
export const revokeOrganizationAccessRequestAction = unavailable
export const revokeOrganizationInviteAction = unavailable
export const setOrganizationMemberTesterFlagAction = unavailable
export const setOrganizationAdminsCanInviteAction = unavailable
export const setOrganizationStaffCanManageCalendarAction = unavailable
export const updateOrganizationMemberRoleAction = unavailable
