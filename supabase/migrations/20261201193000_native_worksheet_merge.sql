begin;

-- Match exact, typed cell values. A filtered-out match cannot be used to insert a duplicate.
create function public.worksheet_merge_preview_rows(p_org uuid,p_table uuid,p_rows jsonb,p_keys text[],p_key text,p_cols jsonb,p_filter jsonb)
returns jsonb language sql stable set search_path='' as $$
 with incoming as materialized (
   select public.worksheet_csv_row(value,p_keys,p_cols) cells,ordinality as n
   from jsonb_array_elements(p_rows) with ordinality
 ), requested as (select distinct cells->p_key as val from incoming),
 candidates as materialized (
   select r.id,r.revision,r.values->p_key as val,
     p_filter='null'::jsonb or position(lower(p_filter->>'value') in lower(coalesce(r.values->>(p_filter->>'column'),'')))>0 as in_view
   from public.organization_data_rows r join requested k on k.val=r.values->p_key
   where r.org_id=p_org and r.table_id=p_table
 ), counts as materialized (
   select val,count(*) filter(where in_view) total,bool_or(not in_view) outside from candidates group by val
 ), choices as not materialized (
   select c.val,c.id,jsonb_build_object('rowId',c.id,'revision',c.revision,'current',
     (select coalesce(jsonb_object_agg(k,r.values->k),'{}') from unnest(p_keys) k)) as choice
   from candidates c join counts n on n.val=c.val and not n.outside and n.total<=25
   join public.organization_data_rows r on r.id=c.id where c.in_view
 ), sizes as (
   select val,sum(octet_length(choice::text)+2) bytes from choices group by val
 ), matches as (
   select n.*,(select jsonb_agg(c.choice order by c.id) from choices c where c.val=n.val) choices from counts n
 ), planned as (
   select i.*,count(*) over(partition by i.cells->p_key) input_count,m.total,m.outside,m.choices
   from incoming i left join matches m on m.val=i.cells->p_key
 )
 -- Bound repeated candidates before constructing the combined preview.
 select case when (select sum(coalesce(s.bytes,0)+octet_length(i.cells::text)+96) from incoming i
     left join sizes s on s.val=i.cells->p_key)>1000000 then null else (
 select jsonb_agg(jsonb_build_object('sourceRecord',n,'incoming',cells,'sameKeyRecords',input_count,
   'status',case when nullif(btrim(cells->>p_key),'') is null then 'missing_key'
     when outside then 'outside_filter' when total>25 then 'too_many_matches'
     when coalesce(total,0)=0 and p_filter<>'null'::jsonb and position(lower(p_filter->>'value') in lower(coalesce(cells->>(p_filter->>'column'),'')))=0 then 'outside_filter'
     when coalesce(total,0)=0 then 'unmatched' else 'matched' end,
   'matches',case when outside or total>25 or nullif(btrim(cells->>p_key),'') is null then '[]'::jsonb else coalesce(choices,'[]') end)
   order by n) from planned) end;
$$;

create function public.workspace_worksheet_merge(p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); org uuid:=(p_command->>'organizationId')::uuid; view_id uuid:=(p_command->>'viewId')::uuid;
  source_id uuid:=(p_command->>'destinationTableId')::uuid; req uuid:=(p_command->>'requestId')::uuid;
  canvas text:=p_command->>'canvasId'; action text:=p_command->>'action'; match_key text:=p_command->>'mergeKey';
  items jsonb:=p_command->'rows'; mapping jsonb:=p_command->'mapping'; decisions jsonb:=p_command->'decisions';
  keys text[]; visible jsonb; key_writable boolean; source_row public.organization_data_tables%rowtype; dest public.organization_data_views%rowtype;
  receipt public.organization_data_view_receipts%rowtype; signature jsonb; token text; plan jsonb; result jsonb;
  step jsonb; choice jsonb; candidate jsonb; selected text[]; update_cells jsonb; row_id uuid;
  start_pos integer; record_number integer; touched uuid[]:='{}'; inserts jsonb:='[]'; links jsonb:='[]';
  required_keys text[]:=array['action','organizationId','viewId','destinationTableId','requestId','canvasId',
    'viewRevision','accessRevision','audienceConfirmed','filename','mapping','rows','mergeKey'];
begin
  if actor is null or not public.data_view_workspace_access(org,true) then raise exception 'Workspace editing required' using errcode='42501'; end if;
  if action='workbook_merge_rows' then required_keys:=required_keys||array['previewToken','decisions']; end if;
  if action is null or action not in ('workbook_merge_preview','workbook_merge_rows') or jsonb_typeof(p_command) is distinct from 'object'
    or not p_command ?& required_keys or p_command-required_keys<>'{}'::jsonb or org is null or view_id is null or source_id is null or req is null
    or canvas is null or length(canvas) not between 1 and 128 or p_command->'audienceConfirmed' is distinct from 'true'::jsonb
    or jsonb_typeof(p_command->'accessRevision') is distinct from 'number' or p_command->>'accessRevision' !~ '^[0-9]{1,18}$'
    or jsonb_typeof(p_command->'viewRevision') is distinct from 'number' or p_command->>'viewRevision' !~ '^[1-9][0-9]{0,9}$'
    or jsonb_typeof(p_command->'filename') is distinct from 'string' or length(p_command->>'filename') not between 1 and 255 or p_command->>'filename' !~* '\.csv$'
    or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 500
    or jsonb_typeof(mapping) is distinct from 'array' or jsonb_array_length(mapping) not between 1 and 26 or octet_length(p_command::text)>1000000
    or (action='workbook_merge_rows' and (jsonb_typeof(decisions) is distinct from 'array' or jsonb_array_length(decisions)<>jsonb_array_length(items)
      or jsonb_typeof(p_command->'previewToken') is distinct from 'string' or p_command->>'previewToken' !~ '^[a-f0-9]{64}$')) then
    raise exception 'Invalid worksheet merge' using errcode='22023';
  end if;
  if exists(select from jsonb_array_elements(mapping) m where jsonb_typeof(m) is distinct from 'object' or not m ?& array['sourceKey','destinationKey']
    or m-array['sourceKey','destinationKey']<>'{}'::jsonb or jsonb_typeof(m->'sourceKey') is distinct from 'string'
    or m->>'sourceKey' !~ '^column_([1-9]|1[0-9]|2[0-6])$' or jsonb_typeof(m->'destinationKey') not in('string','null')
    or m->>'destinationKey' !~ '^[a-z][a-z0-9_]{0,39}$')
    or exists(select from jsonb_array_elements(mapping) m group by m->>'sourceKey' having count(*)>1) then
    raise exception 'Invalid column mapping' using errcode='22023';
  end if;
  select array_agg(m->>'destinationKey' order by m->>'destinationKey') into keys from jsonb_array_elements(mapping) m where m->>'destinationKey' is not null;
  if keys is null or match_key is null or not match_key=any(keys) or cardinality(keys)<>(select count(distinct k) from unnest(keys) k) then
    raise exception 'Select mapped merge key and distinct fields' using errcode='22023';
  end if;

  perform public.guard_uploaded_document_organization(org);
  perform public.native_table_lock_authority(org,source_id);
  select * into source_row from public.organization_data_tables where org_id=org and id=source_id for update nowait;
  if not found or not public.native_table_can(org,source_id,'','edit',canvas) then raise exception 'Destination unavailable' using errcode='42501'; end if;
  select * into dest from public.organization_data_views v where v.org_id=org and v.id=view_id and v.source='table' and v.table_id=source_id for share nowait;
  if not found then raise exception 'Destination unavailable' using errcode='42501'; end if;
  visible:=public.native_table_visible_columns(org,source_id,source_row.columns,canvas);
  perform public.native_table_project_config(dest.config,visible);
  if exists(select from unnest(keys) k where not dest.config->'columns' ? k
    or not exists(select from jsonb_array_elements(visible) c where c->>'key'=k and (k=match_key or c->'writable'='true'::jsonb))) then
    raise exception 'Mapped field unavailable' using errcode='42501';
  end if;
  signature:=(p_command-'rows')||jsonb_build_object('rowsSha256',encode(sha256(convert_to(items::text,'UTF8')),'hex'));
  if action='workbook_merge_rows' then
    if not pg_try_advisory_xact_lock(hashtextextended(org::text||req::text,0)) then raise exception 'Merge in flight' using errcode='40001'; end if;
    select * into receipt from public.organization_data_view_receipts where org_id=org and request_id=req;
    if found then
      if receipt.actor_id<>actor or receipt.command<>signature then raise exception 'Merge request changed' using errcode='PT409'; end if;
      return receipt.result;
    end if;
  end if;
  if source_row.access_revision<>(p_command->>'accessRevision')::bigint or dest.revision<>(p_command->>'viewRevision')::bigint then
    raise exception 'Destination changed' using errcode='PT409';
  end if;
  -- Matching an existing identity needs read access. Insertion also writes that identity.
  select (c->>'writable')::boolean into key_writable from jsonb_array_elements(visible) c where c->>'key'=match_key;
  select jsonb_agg(case when c->>'key'=match_key then c||'{"writable":true}'::jsonb else c end order by n)
    into visible from jsonb_array_elements(visible) with ordinality cols(c,n);
  plan:=public.worksheet_merge_preview_rows(org,source_id,items,keys,match_key,visible,dest.config->'filter');
  if plan is null or octet_length(plan::text)>1000000 then raise exception 'Split this merge into a smaller CSV' using errcode='22023'; end if;
  token:=encode(sha256(convert_to(jsonb_build_array(actor,signature-array['action','decisions','previewToken'],key_writable,plan)::text,'UTF8')),'hex');
  if action='workbook_merge_preview' then
    return jsonb_build_object('viewId',view_id,'tableId',source_id,'previewToken',token,'canInsert',key_writable,'rows',plan);
  end if;
  if token<>p_command->>'previewToken' then raise exception 'Merge candidates changed. Preview again' using errcode='PT409'; end if;
  if exists(select from jsonb_array_elements(decisions) d where jsonb_typeof(d) is distinct from 'object'
    or jsonb_typeof(d->'sourceRecord') is distinct from 'number' or d->>'sourceRecord' !~ '^[1-9][0-9]{0,2}$')
    or exists(select from jsonb_array_elements(decisions) d group by d->>'sourceRecord' having count(*)>1) then
    raise exception 'Choose one decision per source record' using errcode='22023';
  end if;
  select greatest(count(*),coalesce(max(grid_position),0)) into start_pos from public.organization_data_rows where org_id=org and table_id=source_id;
  for step in select value from jsonb_array_elements(plan) loop
    record_number:=(step->>'sourceRecord')::integer;
    select d into choice from jsonb_array_elements(decisions) d where d->>'sourceRecord'=record_number::text;
    if choice is null or coalesce(choice->>'action','') not in('skip','insert','update') then raise exception 'Choose every source record' using errcode='22023'; end if;
    row_id:=null;
    if choice->>'action' in('skip','insert') and choice-array['sourceRecord','action']<>'{}'::jsonb then raise exception 'Invalid merge choice' using errcode='22023'; end if;
    if choice->>'action'='insert' then
      if not key_writable then raise exception 'Merge key is read only' using errcode='42501'; end if;
      if step->>'status'<>'unmatched' or inserts @> jsonb_build_array(step->'incoming'->match_key) then
        raise exception 'Select one new record per unmatched key' using errcode='22023';
      end if;
      inserts:=inserts||jsonb_build_array(step->'incoming'->match_key);
      start_pos:=start_pos+1;
      if start_pos > 500 then raise exception 'Worksheet supports up to 500 rows' using errcode='22023'; end if;
      insert into public.organization_data_rows(org_id,table_id,values,grid_position) values(org,source_id,step->'incoming',start_pos) returning id into row_id;
    elsif choice->>'action'='update' then
      if step->>'status'<>'matched' or not choice ?& array['rowId','rowRevision','columns'] or choice-array['sourceRecord','action','rowId','rowRevision','columns']<>'{}'::jsonb
        or jsonb_typeof(choice->'rowId') is distinct from 'string' or jsonb_typeof(choice->'rowRevision') is distinct from 'number'
        or jsonb_typeof(choice->'columns') is distinct from 'array' or jsonb_array_length(choice->'columns') not between 1 and 26 then
        raise exception 'Choose an existing row and changed fields' using errcode='22023';
      end if;
      select m into candidate from jsonb_array_elements(step->'matches') m
        where m->>'rowId'=choice->>'rowId' and m->'revision'=choice->'rowRevision';
      if candidate is null then raise exception 'Selected match changed' using errcode='PT409'; end if;
      row_id:=(candidate->>'rowId')::uuid;
      select array_agg(k) into selected from jsonb_array_elements_text(choice->'columns') k;
      if row_id=any(touched) or match_key=any(selected) or not selected<@keys or cardinality(selected)<>(select count(distinct k) from unnest(selected) k)
        or exists(select from unnest(selected) k where step->'incoming'->k is not distinct from candidate->'current'->k) then
        raise exception 'Choose distinct changed fields and one update per target' using errcode='22023';
      end if;
      touched:=array_append(touched,row_id);
      select jsonb_object_agg(k,step->'incoming'->k) into update_cells from unnest(selected) k;
      update public.organization_data_rows set values=values||update_cells,revision=revision+1,updated_at=clock_timestamp()
        where org_id=org and table_id=source_id and id=row_id and revision=(candidate->>'revision')::int;
      if not found then raise exception 'Selected match changed' using errcode='PT409'; end if;
    end if;
    links:=links||jsonb_build_array(jsonb_build_object('sourceRecord',record_number,'action',choice->>'action','rowId',row_id));
  end loop;
  result:=jsonb_build_object('viewId',view_id,'tableId',source_id,'workbookId',coalesce(dest.workbook_id,view_id),'requestId',req,'rows',links);
  insert into public.organization_data_view_receipts(org_id,request_id,actor_id,command,result) values(org,req,actor,signature,result);
  return result;
exception when lock_not_available then raise exception 'Worksheet is changing' using errcode='40001';
end $$;

revoke all on function public.worksheet_merge_preview_rows(uuid,uuid,jsonb,text[],text,jsonb,jsonb),public.workspace_worksheet_merge(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.workspace_worksheet_merge(jsonb) to authenticated;
commit;
