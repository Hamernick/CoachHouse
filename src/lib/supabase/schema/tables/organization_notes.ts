import type { Json } from "../json"

export type OrganizationNotesTable = {
  Row: {
    id: string; org_id: string; body: Json; revision: number; revision_token: string;
    created_by: string; updated_by: string; created_at: string; updated_at: string;
  }
  Insert: never
  Update: never
  Relationships: []
}

export type OrganizationNoteOperationsTable = {
  Row: {
    org_id: string; operation_id: string; actor_id: string; note_id: string;
    operation_hash: string; revision_token: string; created_at: string;
  }
  Insert: never
  Update: never
  Relationships: []
}
