import type { Json } from "../json"

/** Existing form identity/authority store; source content is added by its forward migration. */
export type OrganizationFormsTable = {
  Row: {
    org_id: string; id: string; intake_manager: string; creator_id: string | null;
    manager_revision: number; access_revision: number; primary_grant_id: string;
    primary_granted_at: string; primary_revoked_at: string | null; created_at: string;
  }
  Insert: {
    org_id: string; id: string; intake_manager: string; creator_id?: string | null;
    manager_revision?: number; access_revision?: number; primary_grant_id?: string;
    primary_granted_at?: string; primary_revoked_at?: string | null; created_at?: string;
  }
  Update: Partial<OrganizationFormsTable["Insert"]>
  Relationships: [
    { foreignKeyName: "organization_forms_org_id_fkey"; columns: ["org_id"]; referencedRelation: "organizations"; referencedColumns: ["user_id"] },
  ]
}

/** Immutable published version identity. Responses bind to id, never a placement. */
export type OrganizationFormVersionsTable = {
  Row: { id: string; org_id: string; form_id: string; page_id: string; version: Json; created_at: string }
  Insert: { id: string; org_id: string; form_id: string; page_id: string; version: Json; created_at?: string }
  Update: Partial<OrganizationFormVersionsTable["Insert"]>
  Relationships: [
    { foreignKeyName: "organization_form_versions_org_id_form_id_fkey"; columns: ["org_id", "form_id"]; referencedRelation: "organization_forms"; referencedColumns: ["org_id", "id"] },
    { foreignKeyName: "organization_form_versions_page_id_fkey"; columns: ["page_id"]; referencedRelation: "organization_workspace_pages"; referencedColumns: ["id"] },
  ]
}
