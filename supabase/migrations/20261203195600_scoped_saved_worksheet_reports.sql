begin;

-- Stable addresses recorded by the managed worksheet producer. This reader
-- never creates a receipt or changes the managed conversation owner.
create table if not exists public.workspace_ai_worksheet_lookups(
  run_id uuid primary key references public.workspace_ai_runs(id) on delete cascade,
  org_id uuid not null, actor_id uuid not null, conversation_id uuid not null, turn integer not null,
  policy_id uuid not null, configuration_hash text not null, canvas_id text not null,
  selection jsonb not null, terminal jsonb
);
alter table public.workspace_ai_worksheet_lookups enable row level security;
revoke all on public.workspace_ai_worksheet_lookups from public,anon,authenticated,service_role;

create or replace function public.read_workspace_ai_worksheet_evidence(p_id uuid,p_org_id uuid,p_actor_id uuid,p_canvas text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare bound public.workspace_ai_worksheet_lookups%rowtype; authorized jsonb;
begin
  if auth.role() is distinct from 'service_role' or p_actor_id is null or public.organization_activity_actor_id() is distinct from p_actor_id then
    raise exception 'Managed caller unavailable' using errcode='42501';
  end if;
  authorized:=public.manage_workspace_ai_conversation('read',p_id,p_org_id,p_actor_id,'{}'::jsonb);
  if authorized->>'state' is distinct from 'authorized' or not (authorized ? 'canvasId')
    or authorized->>'canvasId' is distinct from p_canvas then
    raise exception 'Worksheet unavailable' using errcode='42501';
  end if;
  select * into bound from public.workspace_ai_worksheet_lookups where run_id=p_id;
  if not found then return jsonb_build_object('state','absent','runId',p_id); end if;
  if bound.org_id is distinct from p_org_id or bound.actor_id is distinct from p_actor_id
    or bound.canvas_id is distinct from coalesce(p_canvas,'default') or bound.terminal is null
    or (authorized#>>'{identity,conversationId}')::uuid is distinct from bound.conversation_id
    or (authorized#>>'{identity,turn}')::integer is distinct from bound.turn then
    raise exception 'Worksheet receipt unavailable' using errcode='42501';
  end if;
  return jsonb_build_object('state','recorded','runId',p_id,'evidence',bound.terminal->'evidence');
end $$;
revoke all on function public.read_workspace_ai_worksheet_evidence(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.read_workspace_ai_worksheet_evidence(uuid,uuid,uuid,text) to service_role;
-- Read the same authorized, complete saved-view selection used for native
-- analysis. Bind it to the selected workbook in this transaction. A view ID
-- alone can also refer to an independent table or a tab in a different book.
create or replace function public.read_native_worksheet_selection(
  p_org uuid, p_canvas text, p_book uuid, p_view uuid, p_table uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  snapshot jsonb;
begin
  if auth.uid() is null or p_canvas is null or p_org is null or p_book is null
    or p_view is null or p_table is null then
    raise exception 'Worksheet unavailable' using errcode='42501';
  end if;
  snapshot := public.native_table_analysis(p_org, p_view, p_canvas);
  -- native_table_analysis holds the selected native view and its table for share.
  if snapshot#>>'{view,tableId}' is distinct from p_table::text
    or not exists (select 1 from public.organization_data_views v
      where v.org_id=p_org and v.id=p_view and v.table_id=p_table
      and coalesce(v.workbook_id,v.id)=p_book) then
    raise exception 'Worksheet unavailable' using errcode='42501';
  end if;
  return snapshot;
end $$;

revoke all on function public.read_native_worksheet_selection(uuid,text,uuid,uuid,uuid) from public,anon,service_role;
grant execute on function public.read_native_worksheet_selection(uuid,text,uuid,uuid,uuid) to authenticated;

-- The export owner locks the current view/table, verifies canvas and export
-- authority, and returns the complete saved selection. Verify enrollment while
-- those locks still protect this exact workbook address.
create or replace function public.export_native_worksheet_selection(
  p_org uuid, p_canvas text, p_book uuid, p_view uuid, p_table uuid, p_view_revision integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare snapshot jsonb;
begin
  snapshot := public.export_workspace_table_snapshot_in_context(p_org,p_view,p_table,p_view_revision,p_canvas);
  if p_book is null or not exists (
    select 1 from public.organization_data_views v where v.org_id=p_org and v.id=p_view
      and v.table_id=p_table and coalesce(v.workbook_id,v.id)=p_book
  ) then raise exception 'Worksheet unavailable' using errcode='42501'; end if;
  return snapshot;
end $$;
revoke all on function public.export_native_worksheet_selection(uuid,text,uuid,uuid,uuid,integer) from public,anon,service_role;
grant execute on function public.export_native_worksheet_selection(uuid,text,uuid,uuid,uuid,integer) to authenticated;

commit;
