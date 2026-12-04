begin;

-- Source values stay in the native table. Moving a saved reference into a
-- canvas must authorize the destination in the same transaction as the board.
create function public.native_canvas_view_references(p_state jsonb)
returns table(canvas text, particle_id text, view_id uuid)
language sql immutable set search_path='' as $$
  select case g.canvas when 'root' then 'default' else substr(g.canvas,8) end,
    p->>'id', case when (p#>>'{data,widget,viewId}') ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
      then (p#>>'{data,widget,viewId}')::uuid end
  from public.workspace_particle_board_graphs(p_state) g
  cross join lateral jsonb_array_elements(public.workspace_particle_array(g.graph->'particles')) p
  where p->>'type'='activity' and p#>>'{data,widget,kind}'='data_view'
    and p->'canvasHidden' is distinct from 'true'::jsonb;
$$;

create function public.guard_native_canvas_view_placements() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  previous jsonb;
  ref record;
  actor uuid;
  source public.organization_data_tables%rowtype;
  saved_view public.organization_data_views%rowtype;
  visible jsonb;
begin
  if tg_op='UPDATE' then previous:=old.state; end if;
  if previous is not distinct from new.state then return new; end if;
  for ref in
    select added.* from (
      select * from public.native_canvas_view_references(new.state)
      except select * from public.native_canvas_view_references(previous)
    ) added
    -- Empty Data View cards are intentionally created before a source exists.
    join public.organization_data_views v on v.id=added.view_id and v.source='table'
    order by added.view_id,added.canvas
  loop
    actor:=public.organization_activity_actor_id();
    if actor is null then raise exception 'Table placement access required.' using errcode='42501'; end if;
    select * into strict saved_view from public.organization_data_views where id=ref.view_id for share nowait;
    if saved_view.org_id<>new.org_id then raise exception 'Table placement access required.' using errcode='42501'; end if;
    perform public.native_table_lock_authority(new.org_id,saved_view.table_id);
    perform 1 from public.profiles where id=actor for share nowait;
    perform 1 from public.organization_memberships where org_id=new.org_id and member_id=actor for share nowait;
    if not public.workspace_canvas_actor_can(new.org_id,ref.canvas,actor,'edit') then
      raise exception 'Table placement access required.' using errcode='42501';
    end if;
    select * into strict source from public.organization_data_tables
      where id=saved_view.table_id and org_id=new.org_id for share nowait;
    -- Resolve the same independent folder and workspace grants used by native
    -- table reads. The service-role board writer has a verified actor header.
    select coalesce(jsonb_agg(c order by ord),'[]'::jsonb) into visible
    from jsonb_array_elements(source.columns) with ordinality fields(c,ord)
    where not exists (
      select 1 from public.native_table_folder_authorities a
      join public.project_asset_folders f on (f.project_id,f.id)=(a.project_id,a.folder_id)
      join public.organization_projects pr on pr.id=a.project_id
      where a.table_id=source.id and a.field_key in ('',c->>'key')
        and (pr.org_id is distinct from new.org_id or f.audience<>'restricted'
          or not public.project_folder_actor_can(a.project_id,a.folder_id,actor,'view')
          or not public.workspace_ai_folder_available(new.org_id,ref.canvas,a.project_id,a.folder_id,actor))
    );
    perform public.native_table_project_config(saved_view.config,visible);
  end loop;
  return new;
exception when lock_not_available or no_data_found then
  raise exception 'Table access changed. Reload before placing.' using errcode='40001';
end;
$$;
revoke all on function public.native_canvas_view_references(jsonb),public.guard_native_canvas_view_placements()
from public,anon,authenticated,service_role;
create trigger native_canvas_view_placement before insert or update of state on public.organization_workspace_boards
for each row execute function public.guard_native_canvas_view_placements();

-- One table-level restriction plus all 26 registered columns may be reviewed together.
do $$
declare original text:=pg_get_functiondef('public.native_table_access(uuid,uuid,bigint,jsonb)'::regprocedure);
  marker constant text:='jsonb_array_length(p_changes) not between 1 and 13';
begin
  if strpos(original,marker)=0 then raise exception 'Unexpected native table access owner'; end if;
  execute replace(original,marker,'jsonb_array_length(p_changes) not between 1 and 27');
  -- Pre-integration receipts have no canvas. Read them only after the original
  -- RPC checks current table and field access in the caller's supplied canvas.
  original:=pg_get_functiondef('public.read_existing_data_view_creation(jsonb)'::regprocedure);
  if strpos(original,'if receipt.command<>p_command then')=0 then raise exception 'Unexpected creation receipt owner'; end if;
  execute replace(original,'if receipt.command<>p_command then',
    'if receipt.command<>p_command and not (source->>''kind''=''table'' and p_command ? ''canvasId'' and receipt.command=p_command-''canvasId'') then');
end;
$$;
commit;
