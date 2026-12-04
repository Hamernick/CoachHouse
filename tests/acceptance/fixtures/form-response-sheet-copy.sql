-- Start with an independent clone of the source-only worksheet HTTP fixture.
-- Apply organization_form_response_export and reviewed_form_sheet_copy first.
do $$ begin
  if current_database() <> 'workspace_sharing_fixture_form_sheetcopy_1201'
     or (select count(*) from public.organization_form_responses where version_id='10000000-0000-4000-8000-000000000080') <> 1
  then raise exception 'A fresh synthetic form-copy fixture is required'; end if;
end $$;
begin;
insert into public.google_drive_connections(id,user_id,google_subject,google_email,refresh_token_ciphertext,
  refresh_token_iv,refresh_token_auth_tag,key_version,granted_scopes,connected_at)
values('10000000-0000-4000-8000-000000005599','10000000-0000-4000-8000-000000000001','local-fixture',
  'synthetic@example.invalid','x','y','z','test',array['https://www.googleapis.com/auth/drive.file'],'2026-12-01T00:00:00Z');
insert into public.organization_form_responses(version_id,id,original_hash,answers)
select r.version_id,gen_random_uuid(),r.original_hash,jsonb_set(r.answers,'{0,value}',
  to_jsonb(case when n=50 then '=1+1' when n=49 then '0007' else 'Sample '||n::text end))
from public.organization_form_responses r cross join generate_series(1,50) n
where r.version_id='10000000-0000-4000-8000-000000000080';
commit;
