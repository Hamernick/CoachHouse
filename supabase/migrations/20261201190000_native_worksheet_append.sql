begin;

-- Convert only explicitly mapped fields against the current destination schema.
-- Text remains exact, including empty strings and leading zeroes.
create function public.worksheet_csv_row(p_row jsonb,p_keys text[],p_columns jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare cells jsonb:='{}'; field record; raw text; cell jsonb;
begin
  if jsonb_typeof(p_row) is distinct from 'object' or not p_row ?& p_keys or p_row-p_keys <> '{}'::jsonb then
    raise exception 'CSV fields do not match the mapping' using errcode='22023';
  end if;
  for field in select col->>'key' as key,col->>'type' as kind
    from jsonb_array_elements(p_columns) col where col->>'key'=any(p_keys) loop
    raw:=p_row->>field.key;
    if jsonb_typeof(p_row->field.key) is distinct from 'string' or length(raw)>4000 then
      raise exception 'Invalid CSV text' using errcode='22023';
    end if;
    if field.kind='text' then cell:=to_jsonb(raw);
    elsif raw='' then cell:='null'::jsonb;
    elsif field.kind='number' then
      if raw !~ '^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$' then
        raise exception 'Use a numeric value or map this column to text' using errcode='22023';
      end if;
      cell:=to_jsonb(raw::numeric);
    elsif field.kind='boolean' then
      if raw not in('true','false') then raise exception 'Use true or false' using errcode='22023'; end if;
      cell:=to_jsonb(raw='true');
    else cell:=to_jsonb(raw);
    end if;
    cells:=cells||jsonb_build_object(field.key,cell);
  end loop;
  perform public.validate_data_values(p_columns,cells);
  return cells;
exception when numeric_value_out_of_range then raise exception 'Number out of range' using errcode='22023';
end $$;

create function public.workspace_worksheet_append(p_command jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); org uuid:=(p_command->>'organizationId')::uuid;
  view_id uuid:=(p_command->>'viewId')::uuid; source_id uuid:=(p_command->>'destinationTableId')::uuid;
  req uuid:=(p_command->>'requestId')::uuid; canvas text:=p_command->>'canvasId';
  items jsonb:=p_command->'rows'; mapping jsonb:=p_command->'mapping'; keys text[]; visible jsonb;
  source public.organization_data_tables%rowtype; dest public.organization_data_views%rowtype;
  receipt public.organization_data_view_receipts%rowtype; signature jsonb; result jsonb;
  start_pos integer; item record; cells jsonb; new_row uuid; links jsonb:='[]';
  required_keys text[]:=array['action','organizationId','viewId','destinationTableId','requestId','canvasId',
    'viewRevision','accessRevision','audienceConfirmed','filename','mapping','rows'];
begin
  if actor is null or not public.data_view_workspace_access(org,true) then
    raise exception 'Workspace editing required' using errcode='42501';
  end if;
  if jsonb_typeof(p_command) is distinct from 'object' or not p_command ?& required_keys or p_command-required_keys<>'{}'::jsonb
    or p_command->>'action' is distinct from 'workbook_append_rows' or org is null or view_id is null or source_id is null or req is null
    or canvas is null or length(canvas) not between 1 and 128 or p_command->'audienceConfirmed' is distinct from 'true'::jsonb
    or jsonb_typeof(p_command->'accessRevision') is distinct from 'number' or p_command->>'accessRevision' !~ '^[0-9]{1,18}$'
    or jsonb_typeof(p_command->'viewRevision') is distinct from 'number' or p_command->>'viewRevision' !~ '^[1-9][0-9]{0,9}$'
    or jsonb_typeof(p_command->'filename') is distinct from 'string' or length(p_command->>'filename') not between 1 and 255
    or p_command->>'filename' !~* '\.csv$' or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 500
    or jsonb_typeof(mapping) is distinct from 'array' or jsonb_array_length(mapping) not between 1 and 26 or octet_length(p_command::text)>1000000 then
    raise exception 'Invalid worksheet append' using errcode='22023';
  end if;
  if exists(select from jsonb_array_elements(mapping) m where jsonb_typeof(m) is distinct from 'object'
    or not m ?& array['sourceKey','destinationKey'] or m-array['sourceKey','destinationKey']<>'{}'::jsonb
    or jsonb_typeof(m->'sourceKey') is distinct from 'string' or m->>'sourceKey' !~ '^column_([1-9]|1[0-9]|2[0-6])$'
    or jsonb_typeof(m->'destinationKey') not in ('string','null') or m->>'destinationKey' !~ '^[a-z][a-z0-9_]{0,39}$')
    or exists(select from jsonb_array_elements(mapping) m group by m->>'sourceKey' having count(*)>1) then
    raise exception 'Invalid column mapping' using errcode='22023';
  end if;
  select array_agg(m->>'destinationKey' order by m->>'destinationKey') into keys
    from jsonb_array_elements(mapping) m where m->>'destinationKey' is not null;
  if keys is null or cardinality(keys)<>(select count(distinct k) from unnest(keys) k) then
    raise exception 'Select distinct destination fields' using errcode='22023';
  end if;
  perform public.guard_uploaded_document_organization(org);
  perform public.native_table_lock_authority(org,source_id);
  -- Native cell/row/schema writers take a table lock. Use the same source before assigning positions.
  select * into source from public.organization_data_tables where id=source_id and org_id=org for update nowait;
  if not found or not public.native_table_can(org,source_id,'','edit',canvas) then
    raise exception 'Destination unavailable' using errcode='42501';
  end if;
  select * into dest from public.organization_data_views v where v.id=view_id and v.table_id=source_id and v.org_id=org and v.source='table' for share nowait;
  if not found then raise exception 'Destination unavailable' using errcode='42501'; end if;
  visible:=public.native_table_visible_columns(org,source_id,source.columns,canvas);
  perform public.native_table_project_config(dest.config,visible);
  if exists(select from unnest(keys) k where not (dest.config->'columns' ? k)
    or not exists(select from jsonb_array_elements(visible) c where c->>'key'=k and c->'writable'='true'::jsonb)) then
    raise exception 'Mapped field unavailable' using errcode='42501';
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended(org::text||req::text,0)) then
    raise exception 'Import in flight' using errcode='40001';
  end if;
  signature:=(p_command-'rows')||jsonb_build_object('rowsSha256',encode(sha256(convert_to(items::text,'UTF8')),'hex'));
  select * into receipt from public.organization_data_view_receipts where org_id=org and request_id=req;
  if found then
    if receipt.actor_id<>actor or receipt.command<>signature then raise exception 'Import request changed' using errcode='PT409'; end if;
    return receipt.result;
  end if;
  if source.access_revision<>(p_command->>'accessRevision')::bigint or dest.revision<>(p_command->>'viewRevision')::bigint then
    raise exception 'Destination changed' using errcode='PT409';
  end if;
  -- An existing independent view may contain unpositioned legacy rows. Leave its rows and revisions intact.
  select greatest(count(*),coalesce(max(grid_position),0)) into start_pos from public.organization_data_rows where org_id=org and table_id=source_id;
  if start_pos + jsonb_array_length(items) > 500 then raise exception 'Worksheet supports up to 500 rows' using errcode='22023'; end if;
  for item in select value,ordinality from jsonb_array_elements(items) with ordinality loop
    cells:=public.worksheet_csv_row(item.value,keys,visible);
    insert into public.organization_data_rows(org_id,table_id,values,grid_position)
      values(org,source_id,cells,start_pos+item.ordinality) returning id into new_row;
    links:=links||jsonb_build_array(jsonb_build_object('sourceRecord',item.ordinality,'rowId',new_row));
  end loop;
  result:=jsonb_build_object('viewId',view_id,'tableId',source_id,'workbookId',coalesce(dest.workbook_id,view_id),
    'requestId',req,'rows',links);
  insert into public.organization_data_view_receipts(org_id,request_id,actor_id,command,result) values(org,req,actor,signature,result);
  return result;
exception when lock_not_available then raise exception 'Worksheet is changing' using errcode='40001';
end $$;

revoke all on function public.worksheet_csv_row(jsonb,text[],jsonb),public.workspace_worksheet_append(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.workspace_worksheet_append(jsonb) to authenticated;
commit;
