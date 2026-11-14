import type { Json } from "../json"

/** Form identity and canonical draft authority; direct table access remains closed. */
export type OrganizationFormsTable = {
  Row: {
    org_id: string; id: string; intake_manager: string; creator_id: string | null;
    manager_revision: number; access_revision: number; primary_grant_id: string;
    primary_granted_at: string; primary_revoked_at: string | null; created_at: string;
    draft_content: Json | null; draft_schema_version: number | null; draft_revision: number;
    draft_origin_canvas_id: string | null; draft_legacy: Json | null; draft_quarantine: Json | null;
    retired_placement_ids: string[];
  }
  Insert: {
    org_id: string; id: string; intake_manager: string; creator_id?: string | null;
    manager_revision?: number; access_revision?: number; primary_grant_id?: string;
    primary_granted_at?: string; primary_revoked_at?: string | null; created_at?: string;
    draft_content?: Json | null; draft_schema_version?: number | null; draft_revision?: number;
    draft_origin_canvas_id?: string | null; draft_legacy?: Json | null; draft_quarantine?: Json | null;
    retired_placement_ids?: string[];
  }
  Update: Partial<OrganizationFormsTable["Insert"]>
  Relationships: [
    { foreignKeyName: "organization_forms_org_id_fkey"; columns: ["org_id"]; referencedRelation: "organizations"; referencedColumns: ["user_id"] },
  ]
}

/** Immutable published version identity. Responses bind to id, never a placement. */
export type OrganizationFormVersionsTable = {
  Row: { id: string; org_id: string; form_id: string; page_id: string; version: Json; created_at: string; source_placement_id: string | null; source_revision: string | null }
  Insert: { id: string; org_id: string; form_id: string; page_id: string; version: Json; created_at?: string; source_placement_id?: string | null; source_revision?: string | null }
  Update: Partial<OrganizationFormVersionsTable["Insert"]>
  Relationships: [
    { foreignKeyName: "organization_form_versions_org_id_form_id_fkey"; columns: ["org_id", "form_id"]; referencedRelation: "organization_forms"; referencedColumns: ["org_id", "id"] },
    { foreignKeyName: "organization_form_versions_page_id_fkey"; columns: ["page_id"]; referencedRelation: "organization_workspace_pages"; referencedColumns: ["id"] },
  ]
}

export type OrganizationWorkspacePlacementsTable = {
  Row: {
    org_id: string; id: string; canvas_id: string; source_kind: "workspace_form"; form_id: string;
    schema_version: number; revision: number; layout: Json; legacy_particle: Json | null; created_at: string; updated_at: string;
  }
  Insert: {
    org_id: string; id: string; canvas_id: string; source_kind?: "workspace_form"; form_id: string;
    schema_version?: number; revision?: number; layout: Json; legacy_particle?: Json | null; created_at?: string; updated_at?: string;
  }
  Update: Partial<OrganizationWorkspacePlacementsTable["Insert"]>
  Relationships: [
    { foreignKeyName: "organization_workspace_placements_org_id_form_id_fkey"; columns: ["org_id", "form_id"]; referencedRelation: "organization_forms"; referencedColumns: ["org_id", "id"] },
  ]
}

export type OrganizationFormSourceOperationsTable = {
  Row: { org_id: string; form_id: string; operation_id: string; actor_id: string; operation_hash: string; revision: string; action: string; result: Json | null; created_at: string }
  Insert: { org_id: string; form_id: string; operation_id: string; actor_id: string; operation_hash: string; revision: string; action?: string; result?: Json | null; created_at?: string }
  Update: Partial<OrganizationFormSourceOperationsTable["Insert"]>
  Relationships: [
    { foreignKeyName: "organization_form_source_operations_org_id_form_id_fkey"; columns: ["org_id", "form_id"]; referencedRelation: "organization_forms"; referencedColumns: ["org_id", "id"] },
  ]
}

export type OrganizationFormSourceCutoversTable = {
  Row: { org_id: string; schema_version: number; state: "mixed" | "active"; receipt: Json; updated_at: string }
  Insert: { org_id: string; schema_version?: number; state: "mixed" | "active"; receipt: Json; updated_at?: string }
  Update: Partial<OrganizationFormSourceCutoversTable["Insert"]>
  Relationships: [
    { foreignKeyName: "organization_form_source_cutovers_org_id_fkey"; columns: ["org_id"]; referencedRelation: "organizations"; referencedColumns: ["user_id"] },
  ]
}

export type OrganizationFormCanvasClocksTable = {
  Row: { org_id: string; canvas_id: string; revision: number }
  Insert: { org_id: string; canvas_id: string; revision: number }
  Update: Partial<OrganizationFormCanvasClocksTable["Insert"]>
  Relationships: [
    { foreignKeyName: "organization_form_canvas_clocks_org_id_fkey"; columns: ["org_id"]; referencedRelation: "organizations"; referencedColumns: ["user_id"] },
  ]
}
