begin;

-- Resume an unconfirmed provider write from a new browser using the original
-- operation and destination. This lookup neither claims nor sends a copy.
create function public.pending_form_sheet_copy(p_actor_id uuid,p_version_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare pending public.organization_form_sheet_copies%rowtype;
begin
  if auth.role() is distinct from 'service_role' or p_actor_id is null
    or public.organization_activity_actor_id() is distinct from p_actor_id then
    raise exception 'Copy unavailable' using errcode='42501';
  end if;
  perform public.organization_form_intake(p_actor_id,jsonb_build_object('action','responses','versionId',p_version_id));
  select * into pending from public.organization_form_sheet_copies
    where actor_id=p_actor_id and version_id=p_version_id and state='dispatching'
    order by created_at, operation_id limit 1;
  if not found then return null; end if;
  return jsonb_build_object('operationId',pending.operation_id,'spreadsheetId',pending.spreadsheet_id);
end $$;
revoke all on function public.pending_form_sheet_copy(uuid,uuid) from public,anon,authenticated;
grant execute on function public.pending_form_sheet_copy(uuid,uuid) to service_role;

commit;
