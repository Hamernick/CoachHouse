begin;
-- One bounded transaction, no answer copy/queue. The existing reader acquires
-- the canonical form UPDATE lock used by submission/correction/deletion and
-- access changes; all pages keep that fence until this transaction ends.
create function public.organization_form_response_export(p_actor_id uuid,p_version_id uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare page jsonb; first_page jsonb; rows jsonb:='[]'; cursor_id uuid; total integer:=0; bytes bigint:=0;
begin
 if p_actor_id is null or p_version_id is null then
   raise exception 'Form access required' using errcode='42501';
 end if;
 loop
   page:=public.organization_form_intake(p_actor_id,jsonb_build_object('action','responses','versionId',p_version_id,'before',cursor_id));
   if first_page is null then first_page:=page; bytes:=octet_length((page-'responses')::text); end if;
   total:=total+jsonb_array_length(page->'responses');
   bytes:=bytes+octet_length((page->'responses')::text);
   if total>10000 or bytes>16777216 then raise exception 'Export too large' using errcode='54000'; end if;
   rows:=rows||(page->'responses');
   exit when page->>'next' is null;
   if cursor_id is not distinct from (page->>'next')::uuid then
     raise exception 'Invalid export cursor' using errcode='22023';
   end if;
   cursor_id:=(page->>'next')::uuid;
 end loop;
 return first_page||jsonb_build_object('responses',rows,'next',null,'count',total);
end; $$;
revoke all on function public.organization_form_response_export(uuid,uuid) from public,anon,authenticated;
grant execute on function public.organization_form_response_export(uuid,uuid) to service_role;
commit;
