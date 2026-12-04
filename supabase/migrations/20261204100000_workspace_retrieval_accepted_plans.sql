-- Preserve previously supported source IDs and admit accepted canvas plan summaries.
-- The existing service-only retrieval RPC, actor/canvas scope and CAS stay in force.
begin;
alter table public.workspace_document_chunks drop constraint workspace_document_chunks_source_id_check,
  add constraint workspace_document_chunks_source_id_check check (
    source_id ~ '^(document|file):[^:]+$' or source_id ~ '^particle:[^:[:space:]]+:plan:[^:[:space:]]+$'
  );
commit;
