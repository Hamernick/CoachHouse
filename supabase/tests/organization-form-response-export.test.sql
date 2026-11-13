\set ON_ERROR_STOP on
begin;
select public.fixture_form_publish(0);
do $$ declare result jsonb; actor integer; begin
 if has_function_privilege('anon','public.organization_form_response_export(uuid,uuid)','execute')
   or has_function_privilege('authenticated','public.organization_form_response_export(uuid,uuid)','execute')
   or not has_function_privilege('service_role','public.organization_form_response_export(uuid,uuid)','execute') then raise exception 'Export RPC ACL'; end if;
 result:=public.organization_form_response_export(public.fixture_form_id(1),public.fixture_form_id(80));
 if result->>'count'<>'0' or result->'responses'<>'[]' or result->'next'<>'null' then raise exception 'Empty export'; end if;
 foreach actor in array array[2,3,4,5,7,9] loop
   begin perform public.organization_form_response_export(public.fixture_form_id(actor),public.fixture_form_id(80)); raise exception 'Unauthorized export %',actor; exception when insufficient_privilege then null; end;
 end loop;
 begin perform public.organization_form_response_export(null,public.fixture_form_id(80)); raise exception 'Anonymous export'; exception when insufficient_privilege then null; end;
 begin perform public.organization_form_response_export(public.fixture_form_id(1),null); raise exception 'Null version'; exception when insufficient_privilege then null; end;
 begin perform public.organization_form_response_export(public.fixture_form_id(1),public.fixture_form_id(81)); raise exception 'Foreign/missing version'; exception when insufficient_privilege then null; end;
end $$;
\echo 'PASS empty export and service-only RPC/current form ACL'
select public.fixture_export_seed(137);
do $$ declare result jsonb; expected jsonb; begin
 result:=public.organization_form_response_export(public.fixture_form_id(1),public.fixture_form_id(80));
 select jsonb_agg(public.organization_form_response_json(r) order by submitted_at desc,id desc) into expected from public.organization_form_responses r;
 if result->>'count'<>'137' or jsonb_array_length(result->'responses')<>137 or result->'responses'<>expected
   or result->'next'<>'null' or result#>>'{version,id}'<>public.fixture_form_id(80)::text then raise exception 'All-page identity/order/content'; end if;
 if jsonb_array_length(public.fixture_form_command('responses',1)->'responses')<>50 then raise exception 'Ordinary response page changed'; end if;
end $$;
\echo 'PASS 137 responses across all pages, timestamp ties, exact identity/content/order'
delete from public.organization_form_responses;
select public.fixture_export_seed(50);
set local role service_role;
do $$ declare result jsonb; begin
 result:=public.organization_form_response_export(public.fixture_form_id(1),public.fixture_form_id(80));
 if result->>'count'<>'50' or jsonb_array_length(result->'responses')<>50 or result->'next'<>'null' then raise exception 'Exact page boundary'; end if;
end $$;
reset role;
\echo 'PASS exact-50 export through service_role'
rollback;

begin;
select public.fixture_form_publish(0);
select public.fixture_form_command('submit');
do $$ declare receipt jsonb; original jsonb; revision integer; begin
 original:=public.fixture_form_command('submit');
 perform public.fixture_form_command('correct',1,jsonb_build_object('hash',repeat('c',64),'answers',jsonb_build_array(jsonb_build_object('questionId',public.fixture_form_id(90),'value','Joanne'))));
 if public.fixture_form_command('submit')<>original then raise exception 'Submit receipt changed'; end if;
 receipt:=public.organization_form_response_export(public.fixture_form_id(1),public.fixture_form_id(80));
 if receipt->>'count'<>'1' or receipt#>>'{responses,0,answers,0,value}'<>'Joanne' or receipt#>>'{responses,0,revision}'<>'2' then raise exception 'Correction/retry overwritten'; end if;
 begin
   perform public.fixture_form_command('correct',1,jsonb_build_object('operationId',public.fixture_form_id(93),'hash',repeat('d',64),'answers',jsonb_build_array(jsonb_build_object('questionId',public.fixture_form_id(90),'value','Stale'))));
   raise exception 'Stale correction accepted';
 exception when sqlstate 'PT409' then null; end;
 perform public.fixture_form_command('delete_response',1,jsonb_build_object('operationId',public.fixture_form_id(94),'expectedRevision',2));
 receipt:=public.organization_form_response_export(public.fixture_form_id(1),public.fixture_form_id(80));
 if receipt->>'count'<>'0' then raise exception 'Deletion retained in export'; end if;
 begin perform public.fixture_form_command('submit'); raise exception 'Deleted submit resurrected'; exception when no_data_found then null; end;
 if exists(select 1 from public.organization_form_corrections) then raise exception 'Deleted correction retained'; end if;
end $$;
\echo 'PASS canonical correction, exact submit retry, business conflict, deletion and non-resurrection'
rollback;

begin;
select public.fixture_form_publish(0);
select public.fixture_export_seed(63);
do $$ declare result jsonb; rev integer; begin
 select access_revision into rev from public.organization_forms;
 perform public.organization_form_viewer_access(public.fixture_form_id(1),jsonb_build_object('action','invite_viewer','versionId',public.fixture_form_id(80),'email','person2@example.org','responsePermission','view','operationId',public.fixture_form_id(500),'expectedRevision',rev));
 begin perform public.organization_form_response_export(public.fixture_form_id(2),public.fixture_form_id(80)); raise exception 'Unaccepted invitation allowed'; exception when insufficient_privilege then null; end;
 perform public.organization_form_viewer_access(public.fixture_form_id(2),jsonb_build_object('action','accept_viewer','versionId',public.fixture_form_id(80),'invitationId',public.fixture_form_id(500)));
 result:=public.organization_form_response_export(public.fixture_form_id(2),public.fixture_form_id(80));
 if result->>'count'<>'63' then raise exception 'Invited reader incomplete'; end if;
 select access_revision into rev from public.organization_forms;
 perform public.organization_form_viewer_access(public.fixture_form_id(1),jsonb_build_object('action','revoke_viewer','versionId',public.fixture_form_id(80),'invitationId',public.fixture_form_id(500),'operationId',public.fixture_form_id(502),'expectedRevision',rev));
 begin perform public.organization_form_response_export(public.fixture_form_id(2),public.fixture_form_id(80)); raise exception 'Revoked invitation allowed'; exception when insufficient_privilege then null; end;
 select access_revision into rev from public.organization_forms;
 perform public.organization_form_review_access(public.fixture_form_id(1),jsonb_build_object('action','grant_reviewer','versionId',public.fixture_form_id(80),'email','person4@example.org','role','view','operationId',public.fixture_form_id(501),'expectedRevision',rev));
 if public.organization_form_response_export(public.fixture_form_id(4),public.fixture_form_id(80))->>'count'<>'63' then raise exception 'Reviewer denied'; end if;
 update public.organization_forms set primary_revoked_at=clock_timestamp();
 begin perform public.organization_form_response_export(public.fixture_form_id(1),public.fixture_form_id(80)); raise exception 'Retired primary allowed'; exception when insufficient_privilege then null; end;
 if public.organization_form_response_export(public.fixture_form_id(4),public.fixture_form_id(80))->>'count'<>'63' then raise exception 'Independent reviewer lost'; end if;
end $$;
\echo 'PASS invited/accepted/revoked and retired-primary/independent-reviewer authority'
rollback;

begin;
select public.fixture_form_publish(0);
select public.fixture_export_seed(63);
select public.fixture_closure('request',600,0);
do $$ declare result jsonb; begin
 result:=public.organization_form_response_export(public.fixture_form_id(1),public.fixture_form_id(80));
 if result->>'count'<>'63' or result#>>'{permissions,canCorrect}'<>'false' or result#>>'{permissions,canDelete}'<>'false' then raise exception 'Closing export permissions'; end if;
 begin perform public.fixture_form_command('submit'); raise exception 'Closing write allowed'; exception when insufficient_privilege then null; end;
 update public.organization_closures set requested_at=statement_timestamp()-interval '721 hours',export_until=statement_timestamp()-interval '1 hour';
 begin perform public.organization_form_response_export(public.fixture_form_id(1),public.fixture_form_id(80)); raise exception 'Expired export allowed'; exception when insufficient_privilege then null; end;
end $$;
\echo 'PASS closure-window export, disabled corrections/deletions, expired-window denial'
rollback;

begin;
select public.fixture_form_publish(0);
select public.fixture_export_seed(10000,1);
do $$ begin
 if public.organization_form_response_export(public.fixture_form_id(1),public.fixture_form_id(80))->>'count'<>'10000' then raise exception 'Exact row limit'; end if;
end $$;
insert into public.organization_form_responses(version_id,id,original_hash,answers,submitted_at)
 values(public.fixture_form_id(80),public.fixture_form_id(99999),repeat('b',64),'[]','2020-01-02T00:00:00Z');
do $$ begin
 begin perform public.organization_form_response_export(public.fixture_form_id(1),public.fixture_form_id(80)); raise exception 'Oversize row export allowed'; exception when program_limit_exceeded then null; end;
end $$;
\echo 'PASS exact-10000 row limit and 10001 refusal without partial export'
rollback;

begin;
select public.fixture_form_publish(0);
select public.fixture_export_seed(100,170000);
do $$ begin
 begin perform public.organization_form_response_export(public.fixture_form_id(1),public.fixture_form_id(80)); raise exception 'Oversize byte export allowed'; exception when program_limit_exceeded then null; end;
 if (select count(*) from public.organization_form_responses)<>100 then raise exception 'Failed export mutated source'; end if;
end $$;
\echo 'PASS 16MiB byte-bound refusal without source mutation'
rollback;
