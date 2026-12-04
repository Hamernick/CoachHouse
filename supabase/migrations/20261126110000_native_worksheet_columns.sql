begin;

create or replace function public.validate_data_columns(p_columns jsonb) returns void language plpgsql set search_path='' as $$
declare col jsonb; seen text[]:='{}';
begin
 if jsonb_typeof(p_columns)<>'array' or jsonb_array_length(p_columns) not between 1 and 26 then raise exception 'Invalid columns' using errcode='22023'; end if;
 for col in select value from jsonb_array_elements(p_columns) loop
   if jsonb_typeof(col) is distinct from 'object' or (col-array['key','label','type','options','writable'])<>'{}'::jsonb
    or jsonb_typeof(col->'key') is distinct from 'string' or jsonb_typeof(col->'label') is distinct from 'string' or jsonb_typeof(col->'type') is distinct from 'string' or col->>'key' is null or col->>'key' !~ '^[a-z][a-z0-9_]{0,39}$' or col->>'key'=any(seen)
    or coalesce(length(col->>'label'),0) not between 1 and 80 or coalesce(col->>'type','') not in('text','number','boolean','date','select')
    or jsonb_typeof(col->'writable') is distinct from 'boolean' or jsonb_typeof(col->'options') is distinct from 'array'
    or jsonb_array_length(col->'options')>30 then raise exception 'Invalid column' using errcode='22023'; end if;
   if col->>'type'='select' and jsonb_array_length(col->'options')=0 then raise exception 'Selection options required' using errcode='22023'; end if;
   if exists(select 1 from jsonb_array_elements(col->'options') option where jsonb_typeof(option)<>'string' or length(option#>>'{}') not between 1 and 80) then raise exception 'Invalid options' using errcode='22023'; end if;
   seen:=array_append(seen,col->>'key');
 end loop;
end $$;

create or replace function public.validate_data_view_config(p_columns jsonb,p_config jsonb) returns void language plpgsql set search_path='' as $$
declare key text; keys text[];
begin
 select array_agg(value->>'key') into keys from jsonb_array_elements(p_columns);
 if jsonb_typeof(p_config) is distinct from 'object' or (p_config-array['columns','filter','sort'])<>'{}'::jsonb
   or jsonb_typeof(p_config->'sort') is distinct from 'object' or ((p_config->'sort')-array['column','direction'])<>'{}'::jsonb
   or (p_config->'filter'<>'null'::jsonb and ((p_config->'filter')-array['column','value'])<>'{}'::jsonb) or not (p_config ?& array['columns','filter','sort'])
   or jsonb_typeof(p_config->'columns') is distinct from 'array' or jsonb_array_length(p_config->'columns') not between 1 and 26
   or coalesce(p_config#>>'{sort,direction}','') not in('asc','desc') or not coalesce(p_config#>>'{sort,column}'=any(keys),false)
   or (p_config->'filter'<>'null'::jsonb and (jsonb_typeof(p_config->'filter') is distinct from 'object' or jsonb_typeof(p_config#>'{filter,value}') is distinct from 'string' or not coalesce(p_config#>>'{filter,column}'=any(keys),false) or length(p_config#>>'{filter,value}')>120))
 then raise exception 'Invalid view configuration' using errcode='22023'; end if;
 for key in select jsonb_array_elements_text(p_config->'columns') loop
   if not key=any(keys) then raise exception 'Unknown view column' using errcode='22023'; end if;
 end loop;
 if (select count(distinct value) from jsonb_array_elements_text(p_config->'columns'))<>jsonb_array_length(p_config->'columns') then raise exception 'Duplicate view column' using errcode='22023'; end if;
end $$;

commit;
