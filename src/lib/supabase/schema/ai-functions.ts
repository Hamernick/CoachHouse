import type { Json } from "./json"

export type AiCreditFunctions = {
  read_saved_private_editor_file: { Args: { p_format: "pdf" | "pptx"; p_org: string; p_actor: string; p_file: string; p_version: string }; Returns: Json }
  list_saved_private_editor_files: { Args: { p_format: "pdf" | "pptx"; p_org: string; p_actor: string; p_section: string; p_before_sequence: number | null; p_limit: number }; Returns: Json }
  private_editor_pdf_source: { Args: { p_org: string; p_actor: string; p_canvas: string | null; p_run: string }; Returns: Json }
  private_editor_presentation_source: { Args: { p_org: string; p_actor: string; p_canvas: string | null; p_run: string }; Returns: Json }
  manage_generated_grant_pdf: {
    Args: { p_action: string; p_request: string; p_run: string; p_org: string; p_actor: string; p_canvas: string | null;
      p_source_digest: string; p_source_revision?: string; p_section_updated_at?: string; p_sha256?: string; p_size?: number }
    Returns: Json
  }
  manage_saved_public_grant_document: { Args: { p_action:string; p_run:string; p_org:string; p_actor:string; p_canvas:string|null; p_digest:string; p_revision?:string|null; p_section?:Json|null;p_support?:boolean }; Returns: Json }
  read_saved_generated_grant_pdf: { Args: { p_org: string; p_actor: string; p_file: string; p_version: string }; Returns: Json }
  list_saved_generated_grant_files: { Args: { p_format: "pdf" | "pptx"; p_org: string; p_actor: string; p_section: string; p_before_sequence: number | null; p_limit: number }; Returns: Json }
  read_saved_generated_grant_file: { Args: { p_format: "pdf" | "pptx"; p_org: string; p_actor: string; p_file: string; p_version: string }; Returns: Json }
  manage_generated_grant_file: {
    Args: { p_format: "pdf" | "pptx"; p_action: string; p_request: string; p_run: string; p_org: string; p_actor: string; p_canvas: string | null;
      p_source_digest: string; p_source_revision?: string; p_section_updated_at?: string; p_sha256?: string; p_size?: number }
    Returns: Json
  }
  list_saved_generated_grant_pdfs: { Args: { p_org: string; p_actor: string; p_section: string; p_before_sequence: number | null; p_limit: number }; Returns: Json }
  workspace_memory_provider_route: { Args: { p_parent: string; p_org: string; p_actor: string; p_canvas: string | null; p_runtime: "managed_chat" | "bounded_responses_chat" }; Returns: Json }
  conversational_memory_turn: { Args: { p_phase: "prepare" | "save" | "cancel"; p_id: string; p_org: string; p_canvas: string | null; p_revision: number; p_root: string | null; p_audience: "personal" | "organization" | null; p_value: string | null; p_context_hash: string | null }; Returns: Json }
  manage_workspace_ai_managed_question: { Args: { p_action: string; p_id: string; p_org_id: string; p_actor_id: string; p_payload: Json }; Returns: Json }
  read_workspace_ai_staging_managed_policy: { Args: { p_org_id: string; p_actor_id: string; p_policy_id: string; p_environment: string; p_provider_project_id: string }; Returns: Json }
  manage_workspace_ai_conversation: { Args: { p_action: string; p_id: string; p_org_id: string; p_actor_id: string; p_payload: Json }; Returns: Json }
  manage_workspace_ai_grants_evidence: { Args: { p_action: string; p_id: string; p_org_id: string; p_actor_id: string; p_payload: Json }; Returns: Json }
  manage_workspace_ai_canvas_plan: { Args: { p_action: string; p_id: string; p_org_id: string; p_actor_id: string; p_payload: Json }; Returns: Json }
  manage_workspace_ai_grant_plan: { Args: { p_action: string; p_id: string; p_org_id: string; p_actor_id: string; p_payload: Json }; Returns: Json }
  quarantine_workspace_ai_staging_delivery: { Args: { p_run_id: string; p_org_id: string; p_actor_id: string; p_provider_project_id: string }; Returns: Json }
  manage_workspace_ai_managed_stop: { Args: { p_action: string; p_id: string; p_org_id: string; p_actor_id: string; p_payload: Json }; Returns: Json }
  manage_workspace_bounded_chat: { Args: { p_action: string; p_id: string; p_org_id: string | null; p_actor_id: string | null; p_payload: Json }; Returns: Json }
  managed_workspace_ai_accounting: { Args: { p_action: string; p_id: string; p_org_id: string; p_actor_id: string; p_payload: Json }; Returns: Json }
  workspace_document_retrieval: { Args: { p_org_id: string; p_actor_id: string; p_canvas_id: string | null; p_operation: string; p_payload: Json }; Returns: Json }
  manage_personal_workspace_memory: { Args: { p_org_id: string; p_action?: string; p_revision?: number | null; p_entry_id?: string | null; p_value?: string | null; p_enabled?: boolean | null }; Returns: Json }
  manage_organization_workspace_memory: { Args: { p_org_id: string; p_action?: string; p_revision?: number | null; p_entry_id?: string | null; p_value?: string | null; p_enabled?: boolean | null }; Returns: Json }
  reserve_workspace_ai_research_run: { Args: { p_id:string; p_org_id:string; p_actor_id:string; p_hash:string; p_target:Json; p_prompt:string; p_tariff:Json; p_max_credits:number; p_max_cost:number }; Returns:Json }
  correlate_workspace_ai_research_response: { Args:{p_id:string;p_response_id:string}; Returns:undefined }
  read_ai_credit_allowance_setup: { Args: { p_org_id: string; p_actor_id: string; p_mode: string }; Returns: Json }
  bind_ai_credit_subscription: { Args: { p_org_id: string; p_actor_id: string; p_mode: string; p_subscription: string; p_customer: string; p_operation_id: string }; Returns: undefined }
  find_ai_credit_subscription_binding: { Args: { p_mode: string; p_subscription: string }; Returns: Json }
  grant_ai_credit_allowance: { Args: { p_mode: string; p_subscription: string; p_customer: string; p_rule_key: string; p_invoice: string; p_start: string; p_end: string }; Returns: string }
  read_workspace_ai_usage: { Args: { p_org_id: string; p_actor_id: string; p_member_id: string | null; p_task: string | null; p_before_at: string | null; p_before_id: string | null }; Returns: Json }
  find_ai_credit_payment: { Args: { p_payment: string; p_mode: string }; Returns: Json }
  record_ai_credit_payment_restriction: { Args: { p_order_id: string; p_payment: string; p_mode: string; p_kind: string; p_provider_id: string; p_status: string; p_amount: number; p_currency: string; p_operation_key: string; p_event_created: number }; Returns: undefined }
  read_ai_credit_limits: { Args: { p_org_id: string; p_actor_id: string }; Returns: Json }
  set_ai_credit_limit: { Args: { p_org_id: string; p_actor_id: string; p_member_id: string | null; p_limit: number | null; p_revision: string | null; p_operation_id: string }; Returns: Json }
  set_ai_credit_member_default: { Args: { p_org_id: string; p_actor_id: string; p_limit: number | null; p_revision: string | null; p_operation_id: string }; Returns: Json }
  read_ai_credit_purchases: { Args: { p_org_id: string; p_actor_id: string; p_mode: string }; Returns: Json }
  prepare_ai_credit_purchase: { Args: { p_id: string; p_org_id: string; p_actor_id: string; p_pack: string; p_mode: string; p_return_url: string }; Returns: Json }
  read_ai_credit_purchase_order: { Args: { p_id: string }; Returns: Json }
  bind_ai_credit_checkout: { Args: { p_id: string; p_session: string }; Returns: undefined }
  expire_ai_credit_purchase: { Args: { p_id: string; p_session: string; p_mode: string }; Returns: undefined }
  fulfill_ai_credit_purchase: { Args: { p_id: string; p_session: string; p_payment: string; p_mode: string; p_amount: number; p_currency: string }; Returns: string }
  commit_workspace_ai_document: {
    Args: { p_id:string; p_org_id:string; p_actor_id:string; p_expected_updated_at:string; p_expected_section_revision:string | null; p_profile:Json; p_section:Json; p_content_hash:string; p_reviewed_revision?:string }
    Returns: Json
  }
  can_use_workspace_ai: { Args: { p_org_id: string; p_actor_id: string }; Returns: boolean }
  reserve_workspace_ai_plan_run: {
    Args: { p_id: string; p_org_id: string; p_actor_id: string; p_hash: string; p_target: Json; p_prompt: string; p_tariff: Json; p_max_credits: number; p_max_cost: number }
    Returns: Json
  }
  reserve_workspace_ai_run: {
    Args: { p_id: string; p_org_id: string; p_actor_id: string; p_hash: string; p_target: Json; p_prompt: string; p_tariff: Json; p_max_credits: number; p_max_cost: number }
    Returns: Json
  }
  claim_workspace_ai_run: { Args: { p_id: string; p_actor_id: string }; Returns: boolean }
  settle_workspace_ai_run: {
    Args: { p_id: string; p_status: string; p_cost: number; p_credits: number; p_proposal: string | null; p_usage: Json; p_response_id: string | null }
    Returns: Json
  }
  correlate_workspace_ai_response: { Args: { p_id: string; p_response_id: string }; Returns: undefined }
  record_workspace_ai_result: AiCreditFunctions["settle_workspace_ai_run"] extends { Args: infer Args } ? { Args: Args; Returns: undefined } : never
  settle_recorded_workspace_ai_run: { Args: { p_id: string }; Returns: Json }
  recover_workspace_ai_runs: { Args: { p_org_id?: string }; Returns: number }
  read_workspace_ai_account: { Args: { p_org_id: string; p_actor_id: string }; Returns: Json }
  manage_workspace_research_conversation: { Args: { p_org_id: string; p_actor_id: string; p_canvas_id: string | null; p_root_id: string; p_operation: string; p_revision?: number; p_title?: string | null; p_pinned?: boolean | null }; Returns: { title: string | null; pinned: boolean; revision: number; deleted: boolean } }
  page_workspace_research_conversation: {
    Args: { p_org_id: string; p_actor_id: string; p_canvas_id: string | null; p_root_id: string; p_before_turn?: number | null; p_for_context?: boolean }
    Returns: Json
  }
  page_workspace_recent_chats: {
    Args: { p_org_id: string; p_actor_id: string; p_canvas_id: string | null; p_before_pinned: boolean | null; p_before_created_at: string | null; p_before_id: string | null }
    Returns: Json
  }
  list_workspace_research_conversation: { Args: { p_org_id: string; p_actor_id: string; p_canvas_id: string | null; p_root_id: string | null }; Returns: Json }
  save_chatkit_interrupted_reply: { Args: { p_id: string; p_org: string; p_actor: string; p_canvas: string | null; p_text: string }; Returns: boolean }
  read_workspace_ai_run: { Args: { p_id: string; p_org_id: string; p_actor_id: string }; Returns: Json }
  access_workspace_research_draft: { Args: { p_run_id: string; p_org_id: string; p_actor_id: string; p_base: string; p_edit_id: string | null; p_revision: number | null; p_draft: Json; p_attempted: boolean }; Returns: Json }
  list_workspace_research_runs: { Args: { p_org_id: string; p_actor_id: string; p_objective_id: string | null; p_canvas_id: string | null; p_plan_id: string | null }; Returns: Json }
  reconcile_workspace_ai_run: { Args: { p_id: string; p_response_id: string | null }; Returns: undefined }
  cancel_workspace_ai_run: { Args: { p_id: string; p_org_id: string; p_actor_id: string }; Returns: boolean }
}
