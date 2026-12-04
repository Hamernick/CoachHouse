import type { Json } from "../json"

// Recovery reads these columns. Run creation and settlement belong to accounting RPCs.
export type WorkspaceAiRunsTable = {
  Row: {
    id: string
    org_id: string
    actor_id: string
    prompt: string
    provider_response_id: string | null
    target: Json
    usage: Json
    status: string
    cancel_requested_at: string | null
    settled_at: string | null
  }
  Insert: never
  Update: never
  Relationships: []
}
