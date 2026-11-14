-- Native CSV export is narrower than workspace viewing/editing. No new store,
-- provider fallback or platform-admin grant; reuse the coherent native reader.
begin;
create function public.export_workspace_table_snapshot(
 p_org uuid,p_view uuid,p_table uuid,p_view_revision integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); snapshot jsonb;
begin
 if actor is null then raise exception 'Organization owner or admin required' using errcode='42501'; end if;
 if p_org is null or p_view is null or p_table is null or p_view_revision is null or p_view_revision<1 then
   raise exception 'Exact native table selection required' using errcode='22023'; end if;
 if actor<>p_org and not exists(select 1 from public.organization_memberships
   where org_id=p_org and member_id=actor and role='admin') then
   raise exception 'Organization owner or admin required' using errcode='42501'; end if;

 -- The existing reader requires READ COMMITTED, locks organization/profile/
 -- membership/view/table authority and selects the complete bounded row set in
 -- one statement. Its 500-row/1,000,000-byte limits remain authoritative.
 snapshot:=public.read_workspace_table_analysis(p_org,p_view);
 -- Recheck after acquiring those locks: ordinary readers (including staff and
 -- platform admins) must not inherit this separately restricted export right.
 if actor<>p_org and not exists(select 1 from public.organization_memberships
   where org_id=p_org and member_id=actor and role='admin') then
   raise exception 'Export access changed' using errcode='42501'; end if;
 -- Recheck the clock-bound existing export window before disclosing bytes.
 perform public.guard_organization_closure(p_org,true);
 if snapshot#>>'{view,source}' is distinct from 'table'
   or snapshot#>>'{view,tableId}' is distinct from p_table::text
   or snapshot#>>'{view,revision}' is distinct from p_view_revision::text
   or snapshot->'complete' is distinct from 'true'::jsonb then
   raise exception 'Export selection changed' using errcode='40001'; end if;
 return snapshot;
exception when lock_not_available then
 raise exception 'Export source or access is changing; retry' using errcode='40001';
end $$;
revoke all on function public.export_workspace_table_snapshot(uuid,uuid,uuid,integer) from public,anon,service_role;
grant execute on function public.export_workspace_table_snapshot(uuid,uuid,uuid,integer) to authenticated;
commit;
