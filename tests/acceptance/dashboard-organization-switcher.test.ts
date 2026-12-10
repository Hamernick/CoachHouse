import { describe, expect, it, vi } from "vitest"
import { resolveDashboardLayoutState } from "@/components/app-shell/dashboard-layout-state"

const { accessibleOrganizations, organizationQuery } = vi.hoisted(() => ({
  accessibleOrganizations: vi.fn(),
  organizationQuery: {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: async () => ({ data: { profile: { name: "Personal" }, public_slug: "personal" } }),
  },
}))

vi.mock("@/features/member-workspace/server", () => ({ loadAccessibleOrganizations: accessibleOrganizations }))
vi.mock("@/lib/auth/request-context", () => ({
  resolveOptionalAuthenticatedAppContext: async () => ({
    user: { id: "personal", user_metadata: { onboarding_completed: true, onboarding_intent_focus: "build" } },
    profileAudience: { isAdmin: false, isPlatformStaff: false },
    activeOrg: { orgId: "personal", role: "owner" },
    supabase: { from: () => organizationQuery },
  }),
}))
vi.mock("@/lib/accelerator/entitlements", () => ({
  fetchLearningEntitlements: async () => ({
    hasActiveSubscription: false, hasAcceleratorAccess: false, hasElectiveAccess: false, ownedElectiveModuleSlugs: [],
  }),
}))
vi.mock("@/lib/academy", () => ({ fetchSidebarTree: vi.fn() }))
vi.mock("@/features/app-pricing-feedback", () => ({ loadAppPricingFeedbackPrompt: async () => null }))
vi.mock("@/lib/billing/subscription-access", () => ({ resolveAccountBillingCancellationRisk: async () => ({ hasBillingCancellationRisk: false }) }))
vi.mock("@/lib/onboarding/saved-defaults", () => ({ buildSavedOnboardingFlowDefaults: async () => ({}) }))
vi.mock("@/lib/organization/support-access", () => ({ hasWorkspaceSupportAccess: async () => false }))

const personal = { orgId: "personal", name: "Personal", role: "owner" }
const team = { orgId: "team", name: "Joined team", role: "staff" }

describe("dashboard on an unpaid personal workspace", () => {
  it("offers the joined staff organization without granting paid navigation or admin access", async () => {
    accessibleOrganizations.mockResolvedValue([personal, team])
    const state = await resolveDashboardLayoutState()

    expect(state.memberWorkspaceHeader).toMatchObject({
      activeOrganization: personal,
      accessibleOrganizations: [personal, team],
      canSearchSupport: false,
    })
    expect(state.showMemberWorkspace).toBe(false)
    expect(state.canAccessOrgAdmin).toBe(false)
  })

  it("hides the switcher when there is only the personal workspace", async () => {
    accessibleOrganizations.mockResolvedValue([personal])
    expect((await resolveDashboardLayoutState()).memberWorkspaceHeader).toBeNull()
  })
})
