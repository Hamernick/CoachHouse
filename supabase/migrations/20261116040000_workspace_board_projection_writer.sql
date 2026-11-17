-- Additive layout-only bridge for an installation without independent sources.
-- Preserve the existing five-argument writer/OID/ACL and all row/history guards.
-- Canonical form/note installations already have their complete writer: no-op.
begin;
do $install$
declare raw_oid oid; projection_oid oid; existing_oid oid; definition text;
begin
 existing_oid:=to_regprocedure('public.commit_workspace_board(uuid,uuid,timestamp with time zone,jsonb,jsonb,jsonb)');
 if existing_oid is not null then
  if (select md5(prosrc) from pg_proc where oid=existing_oid) in ('9eb5d6c10dc02deb6e8023b1abeca3c8','218bc9af0933dc1b5b8a68768b8a56df') then return;end if;
  raise exception 'Unknown projection writer; reconcile before installing layout bridge';
 end if;
 raw_oid:=to_regprocedure('public.commit_workspace_board(uuid,uuid,timestamp with time zone,jsonb,jsonb)');
 projection_oid:=to_regprocedure('public.read_workspace_canvas_projection(uuid,uuid)');
 if raw_oid is null or projection_oid is null
 or md5(pg_get_functiondef(raw_oid))<>'677fb4a7f75f82d8f2f4ba696e5f6d40'
 or md5(pg_get_functiondef(projection_oid))<>'8eff94771462ad62661a2443702014c6'
 or not (select prosecdef and proowner='postgres'::regrole and proconfig @> array['search_path=""'] from pg_proc where oid=raw_oid)
 or not has_function_privilege('service_role',raw_oid,'EXECUTE')
 or has_function_privilege('anon',raw_oid,'EXECUTE') or has_function_privilege('authenticated',raw_oid,'EXECUTE')
 or not has_function_privilege('service_role',projection_oid,'EXECUTE')
 or has_function_privilege('anon',projection_oid,'EXECUTE') or has_function_privilege('authenticated',projection_oid,'EXECUTE')
 or to_regprocedure('public.commit_workspace_board_projection_base(uuid,uuid,timestamp with time zone,jsonb,jsonb)') is not null
 then raise exception 'Layout bridge writer/projection baseline drift';end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in
 ('organization_form_canvas_clocks','organization_workspace_placements','organization_form_source_cutovers','organization_notes','organization_note_operations','organization_note_placements','organization_note_placement_operations'))
 or exists(select 1 from pg_attribute where attrelid='public.organization_forms'::regclass and attname='draft_content' and not attisdropped)
 or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and
 (p.proname like 'merge_independent_%' or p.proname like 'project_independent_%' or p.proname in('commit_workspace_board_before_forms','commit_workspace_board_before_notes')))
 then raise exception 'Independent source contract requires its canonical projection writer';end if;
 definition:=replace(pg_get_functiondef(raw_oid),'public.commit_workspace_board(', 'public.commit_workspace_board_projection_base(');
 execute definition;
 revoke all on function public.commit_workspace_board_projection_base(uuid,uuid,timestamptz,jsonb,jsonb) from public,anon,authenticated,service_role;
 execute $writer$
create function public.commit_workspace_board(p_org_id uuid,p_actor_id uuid,p_expected_revision timestamptz,p_expected_state jsonb,p_state jsonb,p_expected_projection jsonb)
returns boolean language plpgsql security definer set search_path='' as $body$
declare stored jsonb; visible jsonb; before_canvas jsonb; after_canvas jsonb; canvas text; current_projection oid; current_raw oid;
begin
 if auth.role() is distinct from 'service_role' or p_actor_id is null
 or p_actor_id is distinct from public.organization_activity_actor_id() then raise exception 'Verified workspace actor required.' using errcode='42501';end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'Workspace permission changed; retry.' using errcode='40001';end if;
 perform 1 from public.organizations where user_id=p_org_id for update nowait;
 perform public.guard_organization_closure(p_org_id);
 perform 1 from public.organization_memberships where org_id=p_org_id and member_id=p_actor_id for share nowait;
 perform 1 from public.platform_staff_members where user_id=p_actor_id for share nowait;
 if not public.can_read_workspace_particle_origins(p_org_id,p_actor_id) or not (
  p_org_id=p_actor_id
  or exists(select 1 from public.organization_memberships where org_id=p_org_id and member_id=p_actor_id and role in ('owner','admin','staff'))
  or exists(select 1 from public.platform_staff_members where user_id=p_actor_id and access_level='developer')
 ) then raise exception 'Workspace editor access required.' using errcode='42501';end if;
 perform 1 from public.profiles where id=p_actor_id for key share;
 select state into stored from public.organization_workspace_boards where org_id=p_org_id for update nowait;
 -- A later independent-source rollout must replace this bounded bridge in the
 -- same transaction. Never infer empty sources or bypass absent merge helpers.
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in
 ('organization_form_canvas_clocks','organization_workspace_placements','organization_form_source_cutovers','organization_notes','organization_note_operations','organization_note_placements','organization_note_placement_operations'))
 or exists(select 1 from pg_attribute where attrelid='public.organization_forms'::regclass and attname='draft_content' and not attisdropped)
 or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and
 (p.proname like 'merge_independent_%' or p.proname like 'project_independent_%' or p.proname in('commit_workspace_board_before_forms','commit_workspace_board_before_notes')))
 then raise exception 'Independent source contract requires its canonical projection writer' using errcode='40001';end if;
 current_projection:=to_regprocedure('public.read_workspace_canvas_projection(uuid,uuid)');
 current_raw:=to_regprocedure('public.commit_workspace_board(uuid,uuid,timestamp with time zone,jsonb,jsonb)');
 if current_raw is null or md5(pg_get_functiondef(current_raw))<>'677fb4a7f75f82d8f2f4ba696e5f6d40'
 or not has_function_privilege('service_role',current_raw,'EXECUTE')
 or current_projection is null or md5(pg_get_functiondef(current_projection))<>'8eff94771462ad62661a2443702014c6'
 then raise exception 'Workspace projection contract changed; retry after writer upgrade.' using errcode='40001';end if;
 visible:=public.read_workspace_canvas_projection(p_org_id,p_actor_id)->'state';
 if visible is distinct from p_expected_projection then return false;end if;
 -- This bridge owns layout only. A filtered/redacted projection is never a
 -- storage snapshot. Preserve hidden/native source state by refusing the write.
 if stored is distinct from visible then raise exception 'Full unredacted workspace required for layout bridge.' using errcode='42501';end if;
 if jsonb_typeof(p_state) is distinct from 'object' then raise exception 'Invalid workspace snapshot.' using errcode='22023';end if;
 if jsonb_path_exists(coalesce(stored,'{}'::jsonb),'$.**.source ? (@.kind == "workspace_form" || @.kind == "organization_note")')
 or jsonb_path_exists(p_state,'$.**.source ? (@.kind == "workspace_form" || @.kind == "organization_note")')
 then raise exception 'Independent source handle requires its canonical writer.' using errcode='42501';end if;
 if stored->'particleGraph' is distinct from p_state->'particleGraph' or stored->'particles' is distinct from p_state->'particles'
 then raise exception 'Layout bridge cannot replace native graph state.' using errcode='42501';end if;
 for canvas in select distinct value->>'id' from jsonb_array_elements(coalesce(stored#>'{workspaceCatalog,entries}','[]'))
 union select distinct value->>'id' from jsonb_array_elements(coalesce(p_state#>'{workspaceCatalog,entries}','[]')) loop
  select value->'state' into before_canvas from jsonb_array_elements(coalesce(stored#>'{workspaceCatalog,entries}','[]')) where value->>'id'=canvas;
  select value->'state' into after_canvas from jsonb_array_elements(coalesce(p_state#>'{workspaceCatalog,entries}','[]')) where value->>'id'=canvas;
  if before_canvas->'particleGraph' is distinct from after_canvas->'particleGraph' or before_canvas->'particles' is distinct from after_canvas->'particles'
  then raise exception 'Layout bridge cannot replace native graph state.' using errcode='42501';end if;
 end loop;
 -- Recheck under all acquired scope/audit locks immediately before persistence.
 -- A later independent-source rollout must replace this bounded bridge in the
 -- same transaction. Never infer empty sources or bypass absent merge helpers.
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in
 ('organization_form_canvas_clocks','organization_workspace_placements','organization_form_source_cutovers','organization_notes','organization_note_operations','organization_note_placements','organization_note_placement_operations'))
 or exists(select 1 from pg_attribute where attrelid='public.organization_forms'::regclass and attname='draft_content' and not attisdropped)
 or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and
 (p.proname like 'merge_independent_%' or p.proname like 'project_independent_%' or p.proname in('commit_workspace_board_before_forms','commit_workspace_board_before_notes')))
 then raise exception 'Independent source contract requires its canonical projection writer' using errcode='40001';end if;
 current_projection:=to_regprocedure('public.read_workspace_canvas_projection(uuid,uuid)');
 current_raw:=to_regprocedure('public.commit_workspace_board(uuid,uuid,timestamp with time zone,jsonb,jsonb)');
 if current_raw is null or md5(pg_get_functiondef(current_raw))<>'677fb4a7f75f82d8f2f4ba696e5f6d40'
 or not has_function_privilege('service_role',current_raw,'EXECUTE')
 or current_projection is null or md5(pg_get_functiondef(current_projection))<>'8eff94771462ad62661a2443702014c6'
 then raise exception 'Workspace projection contract changed; retry after writer upgrade.' using errcode='40001';end if;
 -- The exact old writer repeats editor/closure authority and original complete
 -- raw-state/timestamp CAS; all existing source/receipt/row triggers still run.
 return public.commit_workspace_board_projection_base(p_org_id,p_actor_id,p_expected_revision,p_expected_state,p_state);
exception when lock_not_available then raise exception 'Workspace permission or content is changing; retry.' using errcode='40001';
end $body$;
$writer$;
 revoke all on function public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb,jsonb) from public,anon,authenticated,service_role;
 grant execute on function public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb,jsonb) to service_role;
end $install$;
-- Mandatory sixth argument avoids ambiguity with the preserved five-argument API.
notify pgrst,'reload schema';
commit;
