-- Discover existing native saved views without creating a source or placement.
-- Reuse canonical workspace source authority and closure-read semantics.
begin;
create function public.list_native_table_views(p_org uuid,p_after uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); item record; views jsonb:='[]'::jsonb;
 last_id uuid; next_id uuid; count_seen integer:=0;
begin
 if actor is null then raise exception 'Dataset access required' using errcode='42501'; end if;
 if p_org is null then raise exception 'Organization required' using errcode='22023'; end if;
 if current_setting('transaction_isolation')<>'read committed' then
   raise exception 'Read committed required' using errcode='40001'; end if;
 if not public.data_view_workspace_access(p_org,false) then
   raise exception 'Dataset access required' using errcode='42501'; end if;
 perform 1 from public.organizations where user_id=p_org for share nowait;
 if not found then raise exception 'Organization unavailable' using errcode='42501'; end if;
 perform public.guard_organization_closure(p_org,true);
 -- Stabilize the same authority facts as the canonical native reader.
 perform 1 from public.profiles where id=actor for share nowait;
 perform 1 from public.organization_memberships where org_id=p_org and member_id=actor for share nowait;
 if not public.data_view_workspace_access(p_org,false) then
   raise exception 'Dataset access changed' using errcode='42501'; end if;
 -- UUID order is immutable: renaming a view does not move it across pages.
 -- The extra row proves continuation; never truncate a directory silently.
 for item in
   select v.id,v.table_id,v.name,v.revision,t.name as table_name
   from public.organization_data_views v
   join public.organization_data_tables t on t.id=v.table_id and t.org_id=v.org_id
   where v.org_id=p_org and v.source='table' and (p_after is null or v.id>p_after)
   order by v.id limit 51 for share of v,t nowait
 loop
   count_seen:=count_seen+1;
   if count_seen>50 then next_id:=last_id;exit;end if;
   views:=views||jsonb_build_array(jsonb_build_object('viewId',item.id,'tableId',item.table_id,
     'name',item.name,'tableName',item.table_name,'viewRevision',item.revision,'source','table'));
   last_id:=item.id;
 end loop;
 -- Recheck clock-bound closure before disclosing metadata. Row locks retain
 -- authority and source identity through return; opening uses the current reader.
 perform public.guard_organization_closure(p_org,true);
 if not public.data_view_workspace_access(p_org,false) then
   raise exception 'Dataset access changed' using errcode='42501'; end if;
 return jsonb_build_object('organizationId',p_org,'actorId',actor,'views',views,'nextCursor',next_id);
exception when lock_not_available then
 raise exception 'Saved views or access are changing; reload' using errcode='40001';
end $$;
revoke all on function public.list_native_table_views(uuid,uuid) from public,anon,service_role;
grant execute on function public.list_native_table_views(uuid,uuid) to authenticated;
commit;
