"use server"

import { publicSharingEnabled } from "@/lib/feature-flags"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { publicPageAddressSchema } from "./server/public-page"

export async function recordPublicPageView(input: unknown): Promise<void> {
  const parsed = publicPageAddressSchema.safeParse(input)
  if (!publicSharingEnabled || !parsed.success) return

  const { error } = await createSupabaseAdminClient({ requestTimeoutMs: 5000 }).rpc("record_workspace_page_view", {
    p_organization_slug: parsed.data.organizationSlug,
    p_link_id: parsed.data.linkId,
  })
  if (error) throw new Error("Page view could not be recorded.")
}
