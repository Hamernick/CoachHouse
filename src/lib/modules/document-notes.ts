import type { SupabaseClient } from "@supabase/supabase-js"
import type { Database } from "@/lib/supabase"
import { fetchLearningEntitlements } from "@/lib/accelerator/entitlements"
import { organizationLearningUserId } from "@/lib/accelerator/organization-context"
import type { ActiveOrganization } from "@/lib/organization/active-org"
import { listUserModuleNotesIndex } from "./notes-index"

export async function loadDocumentNotes(
  supabase: SupabaseClient<Database, "public">,
  userId: string,
  activeOrg: ActiveOrganization
) {
  const { data: profileRow } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle<{ role: string | null }>()
  const isAdmin = profileRow?.role === "admin"
  const entitlements = await fetchLearningEntitlements({
    supabase,
    userId,
    orgUserId: activeOrg.orgId,
    isAdmin,
  })
  const canAccessRoadmapDocuments = entitlements.hasAcceleratorAccess
  const moduleNotes = canAccessRoadmapDocuments
    ? await listUserModuleNotesIndex({
        supabase,
        userId: organizationLearningUserId(userId, activeOrg),
        limit: 200,
      })
    : []

  return { canAccessRoadmapDocuments, moduleNotes }
}
