-- A source and its registered columns may narrow the existing organization
-- audience through canonical restricted folders. All placements use the same bindings.
begin;

alter table public.organization_data_tables add column access_revision bigint not null default 0 check(access_revision>=0);
create table public.native_table_folder_authorities (
 table_id uuid not null references public.organization_data_tables(id) on delete cascade,
 field_key text not null check(field_key='' or field_key ~ '^[a-z][a-z0-9_]{0,39}$'),
 project_id uuid not null, folder_id uuid not null,
 primary key(table_id,field_key),
 foreign key(project_id,folder_id) references public.project_asset_folders(project_id,id) on delete restrict
);
create index native_table_folder_authorities_folder on public.native_table_folder_authorities(project_id,folder_id);
alter table public.native_table_folder_authorities enable row level security;
alter table public.native_table_folder_authorities force row level security;
revoke all on public.native_table_folder_authorities from public,anon,authenticated,service_role;

create function public.native_table_org_manager(p_org uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid()=p_org or exists(select 1 from public.organization_memberships
   where org_id=p_org and member_id=auth.uid() and role='admin');
$$;

create function public.native_table_canvas_available(p_org uuid,p_canvas text) returns boolean
language sql stable security definer set search_path='' as $$
 select p_canvas is null or (public.workspace_canvas_actor_can(p_org,p_canvas,auth.uid(),'view') and
   (public.workspace_source_scope_exists(p_org,p_canvas) or
     (p_canvas='default' and not exists(select 1 from public.organization_workspace_boards where org_id=p_org))));
$$;

create function public.native_table_can(p_org uuid,p_table uuid,p_key text,p_cap text,p_canvas text default null)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare source_bound boolean:=false; binding record;
begin
 if auth.uid() is null or p_cap not in ('view','edit','manage') or not public.data_view_workspace_access(p_org,false)
   or not public.native_table_canvas_available(p_org,p_canvas) then return false; end if;
 if p_canvas is not null and p_cap<>'view' and not public.workspace_canvas_actor_can(p_org,p_canvas,auth.uid(),p_cap)
   then return false; end if;
 for binding in select a.*,f.audience,p.org_id from public.native_table_folder_authorities a
   join public.project_asset_folders f on f.project_id=a.project_id and f.id=a.folder_id
   join public.organization_projects p on p.id=f.project_id
   where a.table_id=p_table and a.field_key in ('',p_key)
 loop
   if binding.org_id is distinct from p_org or binding.audience<>'restricted' or not public.can_read_workspace_particle_origins(p_org,auth.uid())
     or not public.project_folder_actor_can(binding.project_id,binding.folder_id,auth.uid(),p_cap)
     or (p_canvas is not null and not public.workspace_ai_folder_available(
       p_org,p_canvas,binding.project_id,binding.folder_id,auth.uid()))
     or (p_canvas is not null and p_cap='edit' and not exists(select 1 from public.project_folder_workspace_grants g
       where g.project_id=binding.project_id and g.folder_id=binding.folder_id and g.canvas_id=p_canvas
         and g.capability in ('edit','manage') and public.workspace_source_actor_can(p_org,p_canvas,auth.uid(),'edit')))
     then return false; end if;
   source_bound:=source_bound or binding.field_key='';
 end loop;
 return source_bound or case p_cap when 'view' then true when 'edit' then public.data_view_workspace_access(p_org,true)
   else public.native_table_org_manager(p_org) end;
end $$;

create function public.native_table_visible_columns(p_org uuid,p_table uuid,p_columns jsonb,p_canvas text default null)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(c||jsonb_build_object('writable',
   c->>'writable'='true' and public.native_table_can(p_org,p_table,c->>'key','edit',p_canvas)) order by ord),'[]'::jsonb)
 from jsonb_array_elements(p_columns) with ordinality registered(c,ord)
 where public.native_table_can(p_org,p_table,c->>'key','view',p_canvas);
$$;

create function public.native_table_project_cells(p_cells jsonb,p_columns jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select coalesce(jsonb_object_agg(c->>'key',p_cells->(c->>'key')),'{}'::jsonb)
 from jsonb_array_elements(p_columns) c where p_cells ? (c->>'key');
$$;

create function public.native_table_project_config(p_config jsonb,p_columns jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare keys text[]; selected jsonb;
begin
 select array_agg(c->>'key') into keys from jsonb_array_elements(p_columns) c;
 if keys is null or not (p_config#>>'{sort,column}'=any(keys))
   or (p_config->'filter'<>'null'::jsonb and not (p_config#>>'{filter,column}'=any(keys))) then
   raise exception 'Saved view unavailable.' using errcode='42501'; end if;
 select jsonb_agg(k order by n) into selected from jsonb_array_elements_text(p_config->'columns')
   with ordinality fields(k,n) where k=any(keys);
 return jsonb_set(p_config,'{columns}',coalesce(selected,jsonb_build_array(keys[1])));
end $$;

create function public.native_table_lock_authority(p_org uuid,p_table uuid default null) returns void
language plpgsql security definer set search_path='' as $$
begin
 if current_setting('transaction_isolation')<>'read committed' then
   raise exception 'Read committed required.' using errcode='40001'; end if;
 perform 1 from public.organizations where user_id=p_org for share nowait;
 perform 1 from public.profiles where id=auth.uid() for share nowait;
 perform 1 from public.organization_memberships where org_id=p_org and member_id=auth.uid() for share nowait;
 perform 1 from public.organization_projects p where p.org_id=p_org and exists(
   select 1 from public.native_table_folder_authorities a where a.project_id=p.id
   and (p_table is null or a.table_id=p_table)) order by p.id for share nowait;
exception when lock_not_available then raise exception 'Table access is changing. Reload.' using errcode='40001';
end $$;

-- An audience change on a folder cannot convert a bound source into a public
-- or inherited table. Explicitly rebind it through the reviewed source command.
create function public.guard_native_table_folder_audience() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.audience='inherited' and old.audience='restricted' and exists(
   select 1 from public.native_table_folder_authorities where project_id=old.project_id and folder_id=old.id) then
   raise exception 'Review the bound table access first.' using errcode='42501'; end if;
 return new;
end $$;
create trigger native_table_folder_audience before update of audience on public.project_asset_folders
 for each row execute function public.guard_native_table_folder_audience();

create function public.native_table_access(p_org uuid,p_table uuid,p_expected_revision bigint default null,p_changes jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.organization_data_tables%rowtype; actor uuid:=auth.uid(); manager boolean; change jsonb; k text;
 project uuid; folder uuid; bindings jsonb:='[]'; folders jsonb:='[]'; locked jsonb:='[]'; visible jsonb; closing boolean;
begin
 if actor is null or not public.data_view_workspace_access(p_org,false) then
   raise exception 'Table unavailable.' using errcode='42501'; end if;
 if p_changes is not null then
   perform public.guard_uploaded_document_organization(p_org);
   perform 1 from public.organizations where user_id=p_org for update nowait;
 end if;
 perform public.native_table_lock_authority(p_org,p_table);
 closing:=public.guard_organization_closure(p_org,true);
 select * into t from public.organization_data_tables where id=p_table and org_id=p_org for share nowait;
 if not found or not public.native_table_can(p_org,p_table,'','view') then
   raise exception 'Table unavailable.' using errcode='42501'; end if;
 visible:=public.native_table_visible_columns(p_org,p_table,t.columns);
 if visible='[]'::jsonb then raise exception 'Table unavailable.' using errcode='42501'; end if;
 manager:=not closing and public.native_table_can(p_org,p_table,'','manage');
 if p_changes is not null then
   if not manager then raise exception 'Table management required.' using errcode='42501'; end if;
   if p_expected_revision is distinct from t.access_revision then raise exception 'Table access changed.' using errcode='40001'; end if;
   if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 13 then
     raise exception 'Invalid table audience change.' using errcode='22023'; end if;
   if exists(select 1 from jsonb_array_elements(p_changes) c group by c->>'columnKey' having count(*)>1) then
     raise exception 'Duplicate table audience change.' using errcode='22023'; end if;
   -- Check every delegation against the pre-change state, then apply atomically.
   for change in select value from jsonb_array_elements(p_changes) loop
     if jsonb_typeof(change) is distinct from 'object' or change-array['columnKey','projectId','folderId']<>'{}'::jsonb
       or not (change ?& array['columnKey','projectId','folderId'])
       or jsonb_typeof(change->'columnKey') not in ('string','null')
       or jsonb_typeof(change->'projectId') not in ('string','null') or jsonb_typeof(change->'folderId') not in ('string','null')
       or (change->'projectId'='null'::jsonb)<>(change->'folderId'='null'::jsonb)
       or change->>'columnKey'='' then raise exception 'Invalid table audience change.' using errcode='22023'; end if;
     k:=coalesce(change->>'columnKey',''); project:=(change->>'projectId')::uuid; folder:=(change->>'folderId')::uuid;
     if (k<>'' and not exists(select 1 from jsonb_array_elements(visible) c where c->>'key'=k))
       or not public.native_table_can(p_org,p_table,k,'manage') then
       raise exception 'Table audience unavailable.' using errcode='42501'; end if;
     if folder is null and k='' and not public.native_table_org_manager(p_org) then
       raise exception 'Organization audience management required.' using errcode='42501'; end if;
     if folder is not null then
       perform 1 from public.organization_projects p join public.project_asset_folders f on f.project_id=p.id
       where p.org_id=p_org and p.id=project and f.id=folder and f.audience='restricted'
         and public.can_read_workspace_particle_origins(p_org,actor)
         and not exists(select 1 from public.fiscal_guest_submissions s where s.project_id=p.id)
         and public.project_folder_actor_can(p.id,f.id,actor,'manage') order by p.id for share of p,f nowait;
       if not found then raise exception 'Folder management required.' using errcode='42501'; end if;
     end if;
   end loop;
   for change in select value from jsonb_array_elements(p_changes) loop
     k:=coalesce(change->>'columnKey',''); project:=(change->>'projectId')::uuid; folder:=(change->>'folderId')::uuid;
     if folder is null then delete from public.native_table_folder_authorities where table_id=p_table and field_key=k;
     else insert into public.native_table_folder_authorities(table_id,field_key,project_id,folder_id)
       values(p_table,k,project,folder) on conflict(table_id,field_key) do update set project_id=excluded.project_id,folder_id=excluded.folder_id;
     end if;
   end loop;
   if exists(select 1 from jsonb_array_elements(p_changes) c
     where not public.native_table_can(p_org,p_table,coalesce(c->>'columnKey',''),'manage')) then
     raise exception 'Keep your table management access.' using errcode='42501'; end if;
   update public.organization_data_tables set access_revision=access_revision+1 where id=p_table returning * into t;
   visible:=public.native_table_visible_columns(p_org,p_table,t.columns);
 end if;
 if manager then
   select coalesce(jsonb_agg(jsonb_build_object('columnKey',nullif(a.field_key,''),'projectId',a.project_id,
     'folderId',a.folder_id) order by a.field_key),'[]'::jsonb) into bindings
   from public.native_table_folder_authorities a where a.table_id=p_table and public.native_table_can(p_org,p_table,a.field_key,'manage')
     and (a.field_key='' or exists(select 1 from jsonb_array_elements(visible) c where c->>'key'=a.field_key));
   select coalesce(jsonb_agg(a.field_key order by a.field_key),'[]'::jsonb) into locked
   from public.native_table_folder_authorities a where a.table_id=p_table and a.field_key<>'' and public.native_table_can(p_org,p_table,a.field_key,'view')
     and not public.native_table_can(p_org,p_table,a.field_key,'manage');
   select coalesce(jsonb_agg(jsonb_build_object('projectId',p.id,'folderId',f.id,'name',f.name,'projectName',p.name)
     order by p.name,f.name,p.id,f.id),'[]'::jsonb) into folders from public.organization_projects p
   join public.project_asset_folders f on f.project_id=p.id where p.org_id=p_org and f.audience='restricted'
     and not exists(select 1 from public.fiscal_guest_submissions s where s.project_id=p.id)
     and public.can_read_workspace_particle_origins(p_org,actor) and public.project_folder_actor_can(p.id,f.id,actor,'manage');
 end if;
 return jsonb_build_object('revision',t.access_revision,'canManage',manager,'canUseWorkspaceAccess',manager and public.native_table_org_manager(p_org),'bindings',bindings,'folders',folders,'lockedColumns',locked);
exception when lock_not_available then raise exception 'Table access is changing. Reload.' using errcode='40001';
end $$;

create or replace function public.workspace_data_view_command_nonresponse(p_command jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); org uuid:=(p_command->>'organizationId')::uuid; view_id uuid:=(p_command->>'viewId')::uuid;
 canvas text:=p_command->>'canvasId'; target_table uuid; permitted jsonb;
 action text:=p_command->>'action'; writable boolean; closing boolean:=false; allowed text[]; v public.organization_data_views%rowtype; source_table public.organization_data_tables%rowtype;
 cols jsonb; config jsonb; saved_config jsonb; result jsonb; receipt public.organization_data_view_receipts%rowtype; request uuid;
 record_id uuid; row_record public.organization_data_rows%rowtype; source_kind text; input_source jsonb; entry jsonb;
 page_number integer:=coalesce((p_command->>'page')::integer,0); sort_key text; numeric_sort boolean; direction text;
begin
 allowed:=array['action','organizationId','viewId','canvasId'] || case action
  when 'read' then array['page'] when 'sources' then array[]::text[]
  when 'create_view' then array['requestId','name','source'] when 'save_view' then array['requestId','revision','config']
  when 'edit_cell' then array['requestId','rowId','revision','column','value'] when 'add_row' then array['requestId','values'] else array[]::text[] end;
 if jsonb_typeof(p_command) is distinct from 'object' or coalesce(action,'') not in('read','sources','create_view','save_view','edit_cell','add_row') or octet_length(p_command::text)>1000000
   or (p_command-allowed)<>'{}'::jsonb or not (p_command ?& array['action','organizationId','viewId'])
   or jsonb_typeof(p_command->'organizationId') is distinct from 'string' or jsonb_typeof(p_command->'viewId') is distinct from 'string'
   or (action='create_view' and (jsonb_typeof(p_command->'name') is distinct from 'string' or length(btrim(p_command->>'name')) not between 1 and 100))
   or (action='save_view' and jsonb_typeof(p_command->'revision') is distinct from 'number')
   or (action='edit_cell' and (jsonb_typeof(p_command->'rowId') is distinct from 'string' or jsonb_typeof(p_command->'revision') is distinct from 'string' or jsonb_typeof(p_command->'column') is distinct from 'string' or not p_command?'value'))
 then raise exception 'Invalid bounded data view command' using errcode='22023'; end if;
 if actor is null or org is null or view_id is null or not public.data_view_workspace_access(org,false) then raise exception 'Dataset access required' using errcode='42501'; end if;
 if p_command ? 'canvasId' and (jsonb_typeof(p_command->'canvasId') is distinct from 'string'
   or not public.native_table_canvas_available(org,canvas)) then raise exception 'Workspace context unavailable.' using errcode='42501'; end if;
 if action in('read','sources') then
   if current_setting('transaction_isolation')<>'read committed' then raise exception 'Read committed required' using errcode='40001'; end if;
   perform 1 from public.organizations where user_id=org for share nowait;
   closing:=public.guard_organization_closure(org,true);
 else perform public.guard_uploaded_document_organization(org); end if;
 -- Stabilize the existing authorization facts before waiting on source writes.
 perform 1 from public.profiles where id=actor for share nowait;
 perform 1 from public.organization_memberships where org_id=org and member_id=actor for share nowait;
 if not public.data_view_workspace_access(org,false) then raise exception 'Dataset access changed' using errcode='42501'; end if;
 writable:=not closing and public.data_view_workspace_access(org,true);
 if action='sources' then
   perform public.native_table_lock_authority(org);
   return coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id) from (select id,name from public.organization_data_tables where org_id=org
     and public.native_table_visible_columns(org,id,columns,canvas)<>'[]'::jsonb order by name,id limit 100) t),'[]'::jsonb);
 end if;
 if action not in('read','create_view','save_view','edit_cell','add_row') then raise exception 'Invalid action' using errcode='22023'; end if;
 select * into v from public.organization_data_views where id=view_id and org_id=org;
 source_kind:=case when action='create_view' then p_command#>>'{source,kind}' else v.source end;
 target_table:=case when source_kind='table' and action='create_view' then (p_command#>>'{source,tableId}')::uuid else v.table_id end;
 if target_table is not null then
   perform public.native_table_lock_authority(org,target_table);
   select public.native_table_visible_columns(org,id,columns,canvas) into permitted from public.organization_data_tables
     where org_id=org and id=target_table for share nowait;
   if permitted is null or permitted='[]'::jsonb then raise exception 'Dataset unavailable' using errcode='42501'; end if;
   writable:=not closing and public.native_table_can(org,target_table,'','edit',canvas);
   -- Reject inaccessible predicates before computing counts, looking up rows or replaying receipts.
   if v.id is not null and v.table_id=target_table then
     perform 1 from public.organization_data_views where id=v.id and org_id=org for share nowait;
     select * into strict v from public.organization_data_views where id=view_id and org_id=org;
     perform public.native_table_project_config(v.config,permitted);
   end if;
   if action='edit_cell' then perform public.validate_data_values(permitted,jsonb_build_object(p_command->>'column',p_command->'value'));
   elsif action='add_row' then perform public.validate_data_values(permitted,p_command->'values');
   elsif action='save_view' then perform public.validate_data_view_config(permitted,p_command->'config');
   end if;
 end if;
 if canvas is not null and action not in ('read','sources') and not public.workspace_canvas_actor_can(org,canvas,actor,'edit') then
   raise exception 'Workspace editing unavailable.' using errcode='42501'; end if;
 if source_kind='projects' then
   perform 1 from public.subscriptions where user_id=org for share nowait;
   if not public.can_read_member_workspace_org(org) or (action<>'read' and not public.can_write_member_workspace_org(org)) then
     raise exception 'Project source access required' using errcode='42501'; end if;
 end if;
 if action<>'read' then
   if not writable then raise exception 'Dataset editing required' using errcode='42501'; end if;
   request:=(p_command->>'requestId')::uuid;
   if request is null then raise exception 'Request identity required' using errcode='22023'; end if;
   if not pg_try_advisory_xact_lock(hashtextextended(org::text||request::text,0)) then raise exception 'Request is in flight; retry unchanged' using errcode='40001'; end if;
   select * into receipt from public.organization_data_view_receipts where org_id=org and request_id=request;
   if found then
     if receipt.actor_id<>actor or receipt.command<>p_command then raise exception 'Request identity reused' using errcode='PT409'; end if;
     return receipt.result;
   end if;
   if not pg_try_advisory_xact_lock(hashtextextended(org::text||view_id::text,1)) then raise exception 'View is changing; retry' using errcode='40001'; end if;
 end if;
 select * into v from public.organization_data_views where id=view_id and org_id=org;
 if action='create_view' then
   if v.id is not null then raise exception 'View already exists' using errcode='PT409'; end if;
   input_source:=p_command->'source'; source_kind:=input_source->>'kind';
   if jsonb_typeof(input_source) is distinct from 'object'
     or (input_source-(case source_kind when 'projects' then array['kind'] when 'table' then array['kind','tableId'] when 'new_table' then array['kind','columns','rows','provenance','audienceConfirmed'] else array[]::text[] end))<>'{}'::jsonb
   then raise exception 'Invalid source fields' using errcode='22023'; end if;
   if source_kind='new_table' then
     if input_source->'audienceConfirmed' is distinct from 'true'::jsonb then raise exception 'Audience review required' using errcode='22023'; end if;
     if jsonb_typeof(input_source->'provenance') is distinct from 'object' or ((input_source->'provenance')-array['kind','filename','rowCount'])<>'{}'::jsonb
       or not (input_source->'provenance' ?& array['kind','filename','rowCount'])
       or jsonb_typeof(input_source#>'{provenance,rowCount}') is distinct from 'number'
       or jsonb_typeof(input_source#>'{provenance,filename}') not in('string','null') or coalesce(length(input_source#>>'{provenance,filename}'),0)>255
     then raise exception 'Invalid import provenance' using errcode='22023'; end if;
     cols:=input_source->'columns'; perform public.validate_data_columns(cols);
     if jsonb_typeof(input_source->'rows') is distinct from 'array' or jsonb_array_length(input_source->'rows')>500
       or coalesce(input_source#>>'{provenance,kind}','') not in('new','csv_copy')
       or (input_source#>>'{provenance,rowCount}')::integer is distinct from jsonb_array_length(input_source->'rows')
     then raise exception 'Invalid import receipt' using errcode='22023'; end if;
     insert into public.organization_data_tables(org_id,name,columns,provenance) values(org,p_command->>'name',cols,input_source->'provenance') returning * into source_table;
     for entry in select value from jsonb_array_elements(input_source->'rows') loop
       perform public.validate_data_values(cols,entry);
       insert into public.organization_data_rows(org_id,table_id,values) values(org,source_table.id,entry);
     end loop;
     source_kind:='table';
   elsif source_kind='table' then
     select * into source_table from public.organization_data_tables where id=(input_source->>'tableId')::uuid and org_id=org;
     if not found then raise exception 'Dataset unavailable' using errcode='42501'; end if;
     cols:=permitted;
   elsif source_kind<>'projects' or source_kind is null then raise exception 'Invalid source' using errcode='22023'; end if;
 else
   if v.table_id is not null and permitted is null then raise exception 'Dataset changed. Reload.' using errcode='40001'; end if;
   if v.id is null then
     if action='read' then return jsonb_build_object('view',null,'columns','[]'::jsonb,'rows','[]'::jsonb,'total',0,'page',0,'canEdit',writable,'provenance',null); end if;
     raise exception 'View unavailable' using errcode='42501';
   end if;
   source_kind:=v.source;
   if source_kind='table' then select * into source_table from public.organization_data_tables where id=v.table_id and org_id=org; cols:=permitted; end if;
 end if;
 if source_kind='projects' then
   cols:='[{"key":"title","label":"Project","type":"text","options":[],"writable":false},{"key":"status","label":"Status","type":"select","options":["backlog","planned","active","cancelled","completed"],"writable":true},{"key":"start_date","label":"Starts","type":"date","options":[],"writable":false},{"key":"end_date","label":"Ends","type":"date","options":[],"writable":false}]'::jsonb;
 end if;
 if action='create_view' then
   config:=jsonb_build_object('columns',(select jsonb_agg(value->'key') from jsonb_array_elements(cols)),'filter',null,'sort',jsonb_build_object('column',cols->0->>'key','direction','asc'));
   insert into public.organization_data_views(id,org_id,name,source,table_id,config) values(view_id,org,p_command->>'name',source_kind,source_table.id,config) returning * into v;
   result:=jsonb_build_object('viewId',v.id,'revision',v.revision);
 elsif action='save_view' then
   perform public.validate_data_view_config(cols,p_command->'config');
   saved_config:=p_command->'config';
   if source_kind='table' then
     saved_config:=jsonb_set(saved_config,'{columns}',(saved_config->'columns')||coalesce((
       select jsonb_agg(k order by n) from jsonb_array_elements_text(v.config->'columns') with ordinality old(k,n)
       where not exists(select 1 from jsonb_array_elements(cols) c where c->>'key'=k)
     ),'[]'::jsonb));
   end if;
   update public.organization_data_views set config=saved_config,revision=revision+1,updated_at=clock_timestamp() where id=view_id and revision=(p_command->>'revision')::integer returning * into v;
   if not found then raise exception 'View changed' using errcode='PT409'; end if;
   result:=jsonb_build_object('viewId',v.id,'revision',v.revision);
 elsif action='edit_cell' then
   record_id:=(p_command->>'rowId')::uuid;
   perform public.validate_data_values(cols,jsonb_build_object(p_command->>'column',p_command->'value'));
   if source_kind='projects' then
     if p_command->'value'='null'::jsonb then raise exception 'Project status required' using errcode='22023'; end if;
     perform 1 from public.organization_projects where id=record_id and org_id=org and public.fiscal_guest_project_reviewer_access(id,actor) is null for update nowait;
     if not found then raise exception 'Project unavailable' using errcode='42501'; end if;
     result:=public.update_organization_project_status_transition(record_id,actor,org,(p_command->>'revision')::timestamptz,p_command->>'value');
     if result->>'ok' is distinct from 'true' then raise exception 'Project changed or unavailable' using errcode='PT409'; end if;
   else
     select * into row_record from public.organization_data_rows where id=record_id and table_id=v.table_id and org_id=org for update nowait;
     if not found then raise exception 'Row unavailable' using errcode='42501'; end if;
     if row_record.revision::text is distinct from p_command->>'revision' then raise exception 'Row changed' using errcode='PT409'; end if;
     update public.organization_data_rows set values=jsonb_set(values,array[p_command->>'column'],p_command->'value'),revision=revision+1,updated_at=clock_timestamp() where id=record_id returning * into row_record;
     result:=jsonb_build_object('rowId',record_id,'revision',row_record.revision::text);
   end if;
 elsif action='add_row' then
   if source_kind<>'table' then raise exception 'Use the project creator' using errcode='42501'; end if;
   perform public.validate_data_values(cols,p_command->'values');
   insert into public.organization_data_rows(org_id,table_id,values) values(org,v.table_id,p_command->'values') returning id into record_id;
   result:=jsonb_build_object('rowId',record_id,'revision','1');
 else
   if page_number not between 0 and 400 then raise exception 'Invalid page' using errcode='22023'; end if;
   config:=case when source_kind='table' then public.native_table_project_config(v.config,cols) else v.config end; sort_key:=config#>>'{sort,column}'; direction:=config#>>'{sort,direction}';
   numeric_sort:=exists(select 1 from jsonb_array_elements(cols) c where c->>'key'=sort_key and c->>'type'='number');
   with source_rows as (
     select id,revision::text as row_revision,public.native_table_project_cells(values,cols) as cells from public.organization_data_rows where source_kind='table' and table_id=v.table_id and org_id=org
     union all
     select id,updated_at::text,jsonb_build_object('title',name,'status',status,'start_date',start_date,'end_date',end_date) from public.organization_projects where source_kind='projects' and org_id=org and public.fiscal_guest_project_reviewer_access(id,actor) is null
   ), filtered as (
     select * from source_rows where config->'filter'='null'::jsonb or position(lower(config#>>'{filter,value}') in lower(coalesce(cells->>(config#>>'{filter,column}'),'')))>0
   ), page_rows as (
     select * from filtered order by
       case when numeric_sort and direction='asc' then (cells->>sort_key)::numeric end asc nulls last,
       case when numeric_sort and direction='desc' then (cells->>sort_key)::numeric end desc nulls last,
       case when not numeric_sort and direction='asc' then cells->>sort_key end collate "C" asc nulls last,
       case when not numeric_sort and direction='desc' then cells->>sort_key end collate "C" desc nulls last,id
       limit 25 offset page_number*25
   ) select jsonb_build_object('view',jsonb_build_object('id',v.id,'name',v.name,'revision',v.revision,'source',v.source,'tableId',v.table_id,'config',config),
     'columns',cols,'rows',coalesce((select jsonb_agg(jsonb_build_object('id',id,'revision',row_revision,'values',cells)) from page_rows),'[]'::jsonb),
     'total',(select count(*) from filtered),'page',page_number,'canEdit',writable,'provenance',source_table.provenance) into result;
   return result;
 end if;
 insert into public.organization_data_view_receipts(org_id,request_id,actor_id,command,result) values(org,request,actor,p_command,result);
 return result;
end $$;

-- Discover only eligible views; apply field and canvas policy before pagination.
create function public.native_table_view_config_available(p_config jsonb,p_columns jsonb)
returns boolean language sql immutable set search_path='' as $$
 select exists(select 1 from jsonb_array_elements(p_columns) c where c->>'key'=p_config#>>'{sort,column}')
   and (p_config->'filter'='null'::jsonb or exists(select 1 from jsonb_array_elements(p_columns) c
     where c->>'key'=p_config#>>'{filter,column}'));
$$;
create function public.native_table_directory(p_org uuid,p_canvas text,p_after uuid)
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
 perform public.native_table_lock_authority(p_org);
 if not public.native_table_canvas_available(p_org,p_canvas) then raise exception 'Workspace context unavailable.' using errcode='42501'; end if;
 -- UUID order is immutable: renaming a view does not move it across pages.
 -- The extra row proves continuation; never truncate a directory silently.
 for item in
   select v.id,v.table_id,v.name,v.revision,t.name as table_name
   from public.organization_data_views v
   join public.organization_data_tables t on t.id=v.table_id and t.org_id=v.org_id
   where v.org_id=p_org and v.source='table'
     and public.native_table_view_config_available(v.config,public.native_table_visible_columns(p_org,t.id,t.columns,p_canvas))
     and (p_after is null or v.id>p_after)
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

create or replace function public.list_native_table_views(p_org uuid,p_after uuid default null) returns jsonb
 language sql security definer set search_path='' as $$ select public.native_table_directory(p_org,null,p_after); $$;
create function public.list_native_table_views_in_context(p_org uuid,p_canvas text,p_after uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_canvas is null then raise exception 'Workspace context required.' using errcode='42501'; end if;
 return public.native_table_directory(p_org,p_canvas,p_after);
end $$;
create function public.native_table_analysis(p_org uuid,p_view uuid,p_canvas text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare page jsonb; v public.organization_data_views%rowtype; cols jsonb; selected jsonb; result jsonb;
begin
 -- Existing reader stabilizes actor/membership/organization and closure authority.
 page:=public.workspace_data_view_command(jsonb_build_object('action','read','organizationId',p_org,'viewId',p_view,'page',0) || case when p_canvas is null then '{}'::jsonb else jsonb_build_object('canvasId',p_canvas) end);
 if page#>>'{view,source}' is distinct from 'table' then raise exception 'Native table unavailable' using errcode='42501'; end if;
 select * into v from public.organization_data_views where id=p_view and org_id=p_org and source='table' for share nowait;
 if not found or v.revision::text is distinct from page#>>'{view,revision}' or v.table_id::text is distinct from page#>>'{view,tableId}' then raise exception 'Source changed' using errcode='40001'; end if;
 select public.native_table_visible_columns(p_org,id,columns,p_canvas) into cols from public.organization_data_tables where id=v.table_id and org_id=p_org for share nowait;
 if not found or cols is distinct from page->'columns' then raise exception 'Source changed' using errcode='40001'; end if;
 -- One SQL statement observes a coherent row set, including revisions. No pages,
 -- semantic samples, dynamic SQL, provider data, mutation or copied authority.
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'revision',revision::text,'values',values) order by id),'[]'::jsonb)
 into selected from (
   select id,revision,public.native_table_project_cells(values,cols) as values from public.organization_data_rows where org_id=p_org and table_id=v.table_id
    and (v.config->'filter'='null'::jsonb or position(lower(v.config#>>'{filter,value}') in lower(coalesce(values->>(v.config#>>'{filter,column}'),'')))>0)
   order by id limit 501
 ) rows;
 if jsonb_array_length(selected)>500 then raise exception 'Complete selection exceeds analysis limit' using errcode='22023'; end if;
 result:=jsonb_build_object('view',page->'view','columns',cols,'rows',selected,'total',jsonb_array_length(selected),'complete',true);
 if octet_length(result::text)>1000000 then raise exception 'Complete selection exceeds analysis byte limit' using errcode='22023'; end if;
 return result;
end $$;

create or replace function public.read_workspace_table_analysis(p_org uuid,p_view uuid) returns jsonb
 language sql security definer set search_path='' as $$ select public.native_table_analysis(p_org,p_view,null); $$;
create function public.read_workspace_table_analysis_in_context(p_org uuid,p_view uuid,p_canvas text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_canvas is null then raise exception 'Workspace context required.' using errcode='42501'; end if;
 return public.native_table_analysis(p_org,p_view,p_canvas);
end $$;

create or replace function public.require_composable_data_view_source(p_org uuid,p_source jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); version public.organization_form_versions%rowtype; title text; role_name text;
begin
 if actor is null then raise exception 'Source unavailable' using errcode='42501'; end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'Read committed required' using errcode='40001'; end if;
 perform 1 from public.organizations where user_id=p_org for share nowait;
 if not found then raise exception 'Source unavailable' using errcode='42501'; end if;
 perform public.guard_organization_closure(p_org,true);
 perform 1 from public.profiles where id=actor for share nowait;
 if not found then raise exception 'Source unavailable' using errcode='42501'; end if;
 select role into role_name from public.organization_memberships where org_id=p_org and member_id=actor for share nowait;
 if p_source->>'kind'='table' and (p_source-array['kind','tableId'])='{}'::jsonb and jsonb_typeof(p_source->'tableId')='string' then
   perform public.native_table_lock_authority(p_org,(p_source->>'tableId')::uuid);
   select name into title from public.organization_data_tables where id=(p_source->>'tableId')::uuid and org_id=p_org
     and public.native_table_can(p_org,id,'','edit') and public.native_table_visible_columns(p_org,id,columns)<>'[]'::jsonb for share nowait;
   if not found then raise exception 'Source unavailable' using errcode='42501'; end if;
 elsif p_source->>'kind'='responses' and (p_source-array['kind','versionId'])='{}'::jsonb and jsonb_typeof(p_source->'versionId')='string' then
   select * into version from public.organization_form_versions where id=(p_source->>'versionId')::uuid and org_id=p_org;
   if not found then raise exception 'Source unavailable' using errcode='42501'; end if;
   -- Existing authority and form locks, with definition-only action. No response rows.
   perform public.organization_form_intake(actor,jsonb_build_object('action','editor_version','versionId',version.id));
   if not (((actor=p_org or coalesce(role_name,'') in('owner','admin','staff')) and public.can_edit_organization_form(p_org,version.form_id,actor))
       or public.can_correct_invited_form_responses(p_org,version.form_id,actor)) then raise exception 'Source unavailable' using errcode='42501'; end if;
   title:=version.version->>'title';
 else raise exception 'Invalid source' using errcode='22023'; end if;
 return left(coalesce(title,''),240);
end $$;

create function public.native_table_composable_metadata(p_org uuid,p_view uuid,p_canvas text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v public.organization_data_views%rowtype; source jsonb; title text; closing boolean; writable boolean:=true; cols jsonb;
begin
 if not public.native_table_canvas_available(p_org,p_canvas) then raise exception 'Workspace context unavailable.' using errcode='42501'; end if;
 select * into v from public.organization_data_views dv where dv.id=p_view and dv.org_id=p_org and dv.source in('table','responses');
 if not found then raise exception 'Source unavailable' using errcode='42501'; end if;
 source:=case v.source when 'table' then jsonb_build_object('kind','table','tableId',v.table_id) else jsonb_build_object('kind','responses','versionId',v.response_version_id) end;
 if v.source='table' then
   perform public.native_table_lock_authority(p_org,v.table_id);
   select name,public.native_table_visible_columns(p_org,id,columns,p_canvas) into title,cols from public.organization_data_tables
     where org_id=p_org and id=v.table_id for share nowait;
   if not found or cols='[]'::jsonb then raise exception 'Source unavailable' using errcode='42501'; end if;
   writable:=public.native_table_can(p_org,v.table_id,'','edit',p_canvas);
 else title:=public.require_composable_data_view_source(p_org,source); end if;
 select * into v from public.organization_data_views where id=p_view and org_id=p_org for share nowait;
 if not found or (case v.source when 'table' then jsonb_build_object('kind','table','tableId',v.table_id) when 'responses' then jsonb_build_object('kind','responses','versionId',v.response_version_id) else '{}'::jsonb end) is distinct from source then raise exception 'Source unavailable' using errcode='42501'; end if;
 if v.source='table' then perform public.native_table_project_config(v.config,cols); end if;
 closing:=public.guard_organization_closure(p_org,true);
 return jsonb_build_object('viewId',v.id,'updatedAt',v.updated_at,'name',left(v.name,100),'source',source,'sourceTitle',title,'canCreate',not closing and writable);
end $$;

create or replace function public.read_composable_data_view_source(p_org uuid,p_view uuid) returns jsonb
 language sql security definer set search_path='' as $$ select public.native_table_composable_metadata(p_org,p_view,null); $$;
create function public.read_composable_data_view_source_in_context(p_org uuid,p_view uuid,p_canvas text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_canvas is null then raise exception 'Workspace context required.' using errcode='42501'; end if;
 return public.native_table_composable_metadata(p_org,p_view,p_canvas);
end $$;

create function public.native_table_export(
 p_org uuid,p_view uuid,p_table uuid,p_view_revision integer,p_canvas text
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
 snapshot:=public.native_table_analysis(p_org,p_view,p_canvas);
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

create or replace function public.export_workspace_table_snapshot(p_org uuid,p_view uuid,p_table uuid,p_view_revision integer) returns jsonb
 language sql security definer set search_path='' as $$ select public.native_table_export(p_org,p_view,p_table,p_view_revision,null); $$;
create function public.export_workspace_table_snapshot_in_context(p_org uuid,p_view uuid,p_table uuid,p_view_revision integer,p_canvas text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_canvas is null then raise exception 'Workspace context required.' using errcode='42501'; end if;
 return public.native_table_export(p_org,p_view,p_table,p_view_revision,p_canvas);
end $$;

create or replace function public.read_existing_data_view_creation(p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); org uuid; request uuid; view_id uuid; source jsonb;
 receipt public.organization_data_view_receipts%rowtype; v public.organization_data_views%rowtype;
begin
 if p_command is null or jsonb_typeof(p_command) is distinct from 'object' or octet_length(p_command::text)>4096
  or (p_command-array['action','organizationId','viewId','requestId','name','source','canvasId'])<>'{}'::jsonb
  or not(p_command ?& array['action','organizationId','viewId','requestId','name','source'])
  or p_command->>'action' is distinct from 'create_view' or jsonb_typeof(p_command->'source') is distinct from 'object'
  or jsonb_typeof(p_command->'organizationId') is distinct from 'string' or jsonb_typeof(p_command->'viewId') is distinct from 'string'
  or jsonb_typeof(p_command->'requestId') is distinct from 'string' or jsonb_typeof(p_command->'name') is distinct from 'string'
  or length(btrim(p_command->>'name')) not between 1 and 100 then raise exception 'Invalid creation receipt request' using errcode='22023'; end if;
 org:=(p_command->>'organizationId')::uuid;request:=(p_command->>'requestId')::uuid;view_id:=(p_command->>'viewId')::uuid;source:=p_command->'source';
 perform public.require_composable_data_view_source(org,source);
 if source->>'kind'='table' then
   if p_command ? 'canvasId' and (jsonb_typeof(p_command->'canvasId') is distinct from 'string'
     or not public.native_table_canvas_available(org,p_command->>'canvasId')) then
     raise exception 'Workspace context unavailable.' using errcode='42501'; end if;
   if not public.native_table_can(org,(source->>'tableId')::uuid,'','edit',p_command->>'canvasId') then
     raise exception 'Creation receipt unavailable' using errcode='42501'; end if;
   if exists(select 1 from public.organization_data_views where id=view_id and org_id=org and table_id=(source->>'tableId')::uuid) then
     perform public.native_table_composable_metadata(org,view_id,p_command->>'canvasId');
   end if;
 end if;
 select * into receipt from public.organization_data_view_receipts where org_id=org and request_id=request;
 if not found then return jsonb_build_object('receipt',null,'view',null); end if;
 if receipt.actor_id<>actor then raise exception 'Creation receipt unavailable' using errcode='42501'; end if;
 if receipt.command<>p_command then raise exception 'Creation request changed' using errcode='40001'; end if;
 select * into v from public.organization_data_views dv where dv.id=view_id and dv.org_id=org and dv.source=(p_command#>>'{source,kind}')
   and (case p_command#>>'{source,kind}' when 'table' then dv.table_id=(p_command#>>'{source,tableId}')::uuid else dv.response_version_id=(p_command#>>'{source,versionId}')::uuid end);
 return jsonb_build_object('receipt',receipt.result,'view',case when v.id is null then null else jsonb_build_object('id',v.id,'name',v.name,'revision',v.revision) end);
end $$;

revoke all on function public.native_table_org_manager(uuid),public.native_table_canvas_available(uuid,text),
 public.native_table_can(uuid,uuid,text,text,text),public.native_table_visible_columns(uuid,uuid,jsonb,text),
 public.native_table_project_cells(jsonb,jsonb),public.native_table_project_config(jsonb,jsonb),
 public.native_table_lock_authority(uuid,uuid),public.guard_native_table_folder_audience(),
 public.native_table_view_config_available(jsonb,jsonb),public.native_table_directory(uuid,text,uuid),
 public.native_table_analysis(uuid,uuid,text),public.native_table_composable_metadata(uuid,uuid,text),
 public.native_table_export(uuid,uuid,uuid,integer,text)
 from public,anon,authenticated,service_role;
revoke all on function public.native_table_access(uuid,uuid,bigint,jsonb),
 public.list_native_table_views_in_context(uuid,text,uuid),public.read_workspace_table_analysis_in_context(uuid,uuid,text),
 public.read_composable_data_view_source_in_context(uuid,uuid,text),public.export_workspace_table_snapshot_in_context(uuid,uuid,uuid,integer,text)
 from public,anon,authenticated,service_role;
grant execute on function public.native_table_access(uuid,uuid,bigint,jsonb),
 public.list_native_table_views_in_context(uuid,text,uuid),public.read_workspace_table_analysis_in_context(uuid,uuid,text),
 public.read_composable_data_view_source_in_context(uuid,uuid,text),public.export_workspace_table_snapshot_in_context(uuid,uuid,uuid,integer,text)
 to authenticated;
commit;
