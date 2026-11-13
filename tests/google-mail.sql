\set ON_ERROR_STOP on
-- Standalone native disposable PostgreSQL qualification, never an existing DB.
-- Example: psql -X -d ch_mail_p05_test -f tests/google-mail.sql
select current_database() like 'ch_mail_p05_%' as disposable \gset
\if :disposable
\else
 \echo 'Refusing non-disposable database'
 \quit 3
\endif
create schema extensions;
create extension pgcrypto with schema extensions;
create extension dblink with schema extensions;
do $$ begin
 if not exists(select from pg_roles where rolname='anon') then create role anon;end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated;end if;
 if not exists(select from pg_roles where rolname='service_role') then create role service_role;end if;
end $$;
create table public.profiles(id uuid primary key);
create table public.organizations(user_id uuid primary key references public.profiles);
create table public.organization_memberships(org_id uuid,member_id uuid,role text,primary key(org_id,member_id));
create table public.organization_closures(org_id uuid primary key,state text,export_until timestamptz);
-- Exact READ COMMITTED production guard definitions are inserted below; the
-- READ ONLY branch is intentionally unsupported by this disposable fixture.
create function public.lock_organization_read_only(uuid) returns boolean language sql as $$ select false $$;
create or replace function public.guard_organization_closure(p_org_id uuid,p_export_read boolean default false)
 returns boolean language plpgsql security definer set search_path='' as $$
declare closure public.organization_closures%rowtype;
begin
 -- Every joined writer/reader holds the organization lock through its effect.
 -- Request/cancel uses UPDATE on the same row. No unlocked preflight authority.
 if current_setting('transaction_read_only')='on' then
  if not public.lock_organization_read_only(p_org_id) then
   raise exception 'Organization unavailable' using errcode='42501'; end if;
 else
  perform 1 from public.organizations where user_id=p_org_id for share;
  if not found then raise exception 'Organization unavailable' using errcode='42501'; end if;
 end if;
 select * into closure from public.organization_closures where org_id=p_org_id;
 if not found or closure.state='active' then return false; end if;
 if p_export_read is distinct from true or clock_timestamp()>=closure.export_until then
   raise exception 'Organization unavailable' using errcode='42501'; end if;
 return true;
end; $$;
create or replace function public.guard_uploaded_document_organization(p_org uuid) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if current_setting('transaction_isolation')<>'read committed' then
   raise exception 'Closure boundary requires read committed isolation' using errcode='40001'; end if;
 begin
   if current_setting('transaction_read_only')='on' then
    if not public.lock_organization_read_only(p_org) then
     raise exception 'Organization is changing; retry document edit' using errcode='40001'; end if;
   else
    perform 1 from public.organizations where user_id=p_org for share nowait;
    if not found then raise exception 'Organization unavailable' using errcode='42501'; end if;
   end if;
 exception when lock_not_available then
   raise exception 'Organization is changing; retry document edit' using errcode='40001';
 end;
 perform public.guard_organization_closure(p_org);
end; $$;
\ir ../supabase/migrations/20261113020000_google_mail.sql
\o /dev/null
create function public.mail_assert(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;end $$;
create function public.mail_error(statement text,expected text) returns void language plpgsql as $$
begin
 begin execute statement;exception when others then
  if sqlerrm=expected then return;end if;
  raise exception 'Expected %, got %: %',expected,sqlstate,sqlerrm;
 end;
 raise exception 'Expected failure %',expected;
end $$;
create function public.mail_identity(actor uuid default '10000000-0000-4000-8000-000000000002',revision text default 'connection-revision-0001')
 returns jsonb language sql as $$select jsonb_build_object('actorId',actor,'orgId','10000000-0000-4000-8000-000000000001',
 'subject','mail-subject','email','member@example.invalid','connectionRevision',revision)$$;
create function public.mail_cmd(command jsonb,actor uuid default '10000000-0000-4000-8000-000000000002')
 returns jsonb language sql as $$select public.google_mail_command(actor,'10000000-0000-4000-8000-000000000001',command)$$;
create function public.mail_draft() returns jsonb language sql as $$select '{"to":["to@example.invalid"],"cc":["cc@example.invalid"],"bcc":["bcc@example.invalid"],"subject":"Original","text":"Unicode: café","attachments":[{"name":"bytes.bin","mimeType":"application/octet-stream","data":"AAH/"}],"threadId":"thread1","inReplyTo":"<source@example.invalid>","references":["<source@example.invalid>"]}'::jsonb$$;
create function public.mail_prepare(id uuid) returns void language plpgsql as $$begin
 perform public.mail_cmd(jsonb_build_object('op','create','identity',public.mail_identity(),'id',id,'draft',public.mail_draft()));
 perform public.mail_cmd(jsonb_build_object('op','approve','identity',public.mail_identity(),'id',id,'revision',1,
  'messageId','<'||id::text||'@coachhouse.invalid>','raw','YWJj','digest',encode(extensions.digest('YWJj','sha256'),'hex')));
end $$;
create function public.mail_try(command jsonb,actor uuid default '10000000-0000-4000-8000-000000000002') returns jsonb language plpgsql as $$begin
 return public.mail_cmd(command,actor);exception when others then return jsonb_build_object('error',sqlstate);end $$;
-- Test convenience still crosses the actual intent/consume/complete boundary.
create function public.mail_connect(command jsonb,actor uuid default '10000000-0000-4000-8000-000000000002') returns jsonb language plpgsql as $$
declare callback jsonb; state text:=encode(extensions.digest(gen_random_uuid()::text,'sha256'),'hex');
begin
 perform public.mail_cmd(jsonb_build_object('op','intent','stateHash',state,'encryptedVerifier','{"ciphertext":"fixture"}'::jsonb,'expiresAt',clock_timestamp()+interval '10 minutes'),actor);
 callback:=public.mail_cmd(jsonb_build_object('op','consumeIntent','stateHash',state),actor);
 return public.mail_cmd(command||jsonb_build_object('expectedRevision',callback->>'expectedRevision','completionToken',callback->>'completionToken'),actor);
end $$;
insert into public.profiles values('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002'),('10000000-0000-4000-8000-000000000003');
insert into public.organizations values('10000000-0000-4000-8000-000000000001');
insert into public.organization_memberships values('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','board');
select public.mail_assert(not has_table_privilege('authenticated','public.google_mail_drafts','SELECT'),'private RLS tables deny direct access');
select public.mail_assert(not has_table_privilege('service_role','public.google_mail_drafts','UPDATE'),'service cannot bypass command state machine');
select public.mail_assert(not has_function_privilege('authenticated','public.google_mail_command(uuid,uuid,jsonb)','EXECUTE'),'authenticated cannot impersonate actor RPC');
select public.mail_assert(has_function_privilege('service_role','public.google_mail_command(uuid,uuid,jsonb)','EXECUTE'),'service-only command');
select public.mail_connect(jsonb_build_object('op','connect','expectedRevision',null,'connection',jsonb_build_object(
 'actorId','10000000-0000-4000-8000-000000000002','subject','mail-subject','email','member@example.invalid',
 'revision','connection-revision-0001','status','connected','refreshSecret','{"ciphertext":"fixture"}'::jsonb,
 'scopes','["https://www.googleapis.com/auth/gmail.readonly","https://www.googleapis.com/auth/gmail.send"]'::jsonb)));
select public.mail_prepare('20000000-0000-4000-8000-000000000001');
select public.mail_assert((public.mail_cmd(jsonb_build_object('op','create','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000001','draft',public.mail_draft()))->>'state')='approved','create replay preserves approval');
select public.mail_error($s$select public.mail_cmd(jsonb_build_object('op','edit','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000001','revision',0,'draft',public.mail_draft()))$s$,'draft_conflict');
select public.mail_cmd(jsonb_build_object('op','edit','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000001','revision',1,'draft',jsonb_set(public.mail_draft(),'{subject}','"Edited"')));
select public.mail_assert((select revision=2 and state='draft' and digest is null and raw is null and draft-'subject'=public.mail_draft()-'subject' from public.google_mail_drafts where id='20000000-0000-4000-8000-000000000001'),'edit invalidates approval and preserves recipients/thread/body/attachment');
select public.mail_error($s$select public.mail_cmd(jsonb_build_object('op','claim','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000001','revision',1,'digest',encode(extensions.digest('YWJj','sha256'),'hex')))$s$,'draft_conflict');
select public.mail_prepare('20000000-0000-4000-8000-000000000002');
select public.mail_assert(public.mail_cmd(jsonb_build_object('op','claim','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000002','revision',1,'digest',encode(extensions.digest('YWJj','sha256'),'hex')))->>'claimed'='true','first dispatch admitted');
select public.mail_assert(public.mail_cmd(jsonb_build_object('op','claim','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000002','revision',1,'digest',encode(extensions.digest('YWJj','sha256'),'hex')))->>'claimed'='false','lost claim reply never dispatches again');
select public.mail_cmd(jsonb_build_object('op','settle','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000002','digest',encode(extensions.digest('YWJj','sha256'),'hex'),'state','unknown'));
select public.mail_error($s$select public.mail_cmd(jsonb_build_object('op','edit','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000002','revision',1,'draft',public.mail_draft()))$s$,'dispatch_locked');
select public.mail_assert(public.mail_cmd(jsonb_build_object('op','claim','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000002','revision',1,'digest',encode(extensions.digest('YWJj','sha256'),'hex')))->>'claimed'='false','unknown never resends');
select public.mail_cmd(jsonb_build_object('op','settle','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000002','digest',encode(extensions.digest('YWJj','sha256'),'hex'),'state','sent','providerMessageId','message1','providerThreadId','thread1'));
select public.mail_assert(public.mail_cmd(jsonb_build_object('op','settle','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000002','digest',encode(extensions.digest('YWJj','sha256'),'hex'),'state','unknown'))->>'state'='sent','late timeout cannot regress positive receipt');
select public.mail_error($s$select public.mail_cmd(jsonb_build_object('op','settle','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000002','digest',encode(extensions.digest('YWJj','sha256'),'hex'),'state','sent','providerMessageId','message2','providerThreadId','thread1'))$s$,'receipt_conflict');
-- Concurrent independent sessions race the same exact approved intent.
select public.mail_prepare('20000000-0000-4000-8000-000000000003');
select extensions.dblink_connect('mail_a','dbname='||current_database()||' host='||split_part(current_setting('unix_socket_directories'),',',1)||' port='||current_setting('port'));
select extensions.dblink_connect('mail_b','dbname='||current_database()||' host='||split_part(current_setting('unix_socket_directories'),',',1)||' port='||current_setting('port'));
select extensions.dblink_send_query('mail_a',$q$select public.mail_cmd(jsonb_build_object('op','claim','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000003','revision',1,'digest',encode(extensions.digest('YWJj','sha256'),'hex')))$q$);
select extensions.dblink_send_query('mail_b',$q$select public.mail_cmd(jsonb_build_object('op','claim','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000003','revision',1,'digest',encode(extensions.digest('YWJj','sha256'),'hex')))$q$);
create temporary table mail_race as select result from extensions.dblink_get_result('mail_a') as t(result jsonb);
insert into mail_race select result from extensions.dblink_get_result('mail_b') as t(result jsonb);
select public.mail_assert((select count(*) filter(where result->>'claimed'='true')=1 and count(*) filter(where result->>'claimed'='false')=1 from mail_race),'concurrent independent claims admit exactly one');
select * from extensions.dblink_get_result('mail_a') as t(result jsonb);
select * from extensions.dblink_get_result('mail_b') as t(result jsonb);
-- Revocation committed first must deny claim and reads with no dispatch change.
select public.mail_prepare('20000000-0000-4000-8000-000000000004');
delete from public.organization_memberships where member_id='10000000-0000-4000-8000-000000000002';
select public.mail_error($s$select public.mail_cmd(jsonb_build_object('op','claim','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000004','revision',1,'digest',encode(extensions.digest('YWJj','sha256'),'hex')))$s$,'forbidden');
select public.mail_error($s$select public.mail_cmd(jsonb_build_object('op','get','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000002'))$s$,'forbidden');
select public.mail_assert((select state='approved' from public.google_mail_drafts where id='20000000-0000-4000-8000-000000000004'),'revoked claim preserved state');
insert into public.organization_memberships values('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','board');
-- Claim admitted first holds membership lock until commit; revocation waits.
select extensions.dblink_exec('mail_a','begin');
select result from extensions.dblink('mail_a',$q$select public.mail_cmd(jsonb_build_object('op','claim','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000004','revision',1,'digest',encode(extensions.digest('YWJj','sha256'),'hex')))$q$) as t(result jsonb);
select extensions.dblink_send_query('mail_b',$q$delete from public.organization_memberships where member_id='10000000-0000-4000-8000-000000000002'$q$);
select pg_sleep(0.1);
select public.mail_assert(extensions.dblink_is_busy('mail_b')=1,'revocation waits behind admitted claim');
select extensions.dblink_exec('mail_a','commit');
select * from extensions.dblink_get_result('mail_b') as t(status text);
select * from extensions.dblink_get_result('mail_b') as t(status text);
select public.mail_error($s$select public.mail_cmd(jsonb_build_object('op','get','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000004'))$s$,'forbidden');
insert into public.organization_memberships values('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','board');
-- In-flight revocation first: membership NOWAIT refuses without admitting.
select public.mail_prepare('20000000-0000-4000-8000-000000000006');
select extensions.dblink_exec('mail_a','begin');
select extensions.dblink_exec('mail_a',$q$delete from public.organization_memberships where member_id='10000000-0000-4000-8000-000000000002'$q$);
select public.mail_assert(public.mail_try(jsonb_build_object('op','claim','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000006','revision',1,'digest',encode(extensions.digest('YWJj','sha256'),'hex')))->>'error'='55P03','uncommitted revocation denies admission');
select public.mail_assert((select state='approved' from public.google_mail_drafts where id='20000000-0000-4000-8000-000000000006'),'busy membership leaves draft approved');
select extensions.dblink_exec('mail_a','rollback');
-- Concurrent draft edits use one content revision, preserve unrelated fields.
select public.mail_cmd(jsonb_build_object('op','create','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000007','draft',public.mail_draft()));
select extensions.dblink_send_query('mail_a',$q$select public.mail_try(jsonb_build_object('op','edit','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000007','revision',1,'draft',jsonb_set(public.mail_draft(),'{subject}','"Editor A"')))$q$);
select extensions.dblink_send_query('mail_b',$q$select public.mail_try(jsonb_build_object('op','edit','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000007','revision',1,'draft',jsonb_set(public.mail_draft(),'{subject}','"Editor B"')))$q$);
truncate mail_race;
insert into mail_race select result from extensions.dblink_get_result('mail_a') as t(result jsonb);
insert into mail_race select result from extensions.dblink_get_result('mail_b') as t(result jsonb);
select public.mail_assert((select count(*) filter(where result->>'revision'='2')=1 and count(*) filter(where result->>'error'='40001')=1 from mail_race),'one stale concurrent editor rejected');
select public.mail_assert((select draft-'subject'=public.mail_draft()-'subject' from public.google_mail_drafts where id='20000000-0000-4000-8000-000000000007'),'concurrent edit preserves recipients/thread/body/attachment');
select * from extensions.dblink_get_result('mail_a') as t(result jsonb);
select * from extensions.dblink_get_result('mail_b') as t(result jsonb);
-- Explicit editing an approved draft invalidates even byte-identical content.
select public.mail_prepare('20000000-0000-4000-8000-000000000009');
select public.mail_assert(public.mail_cmd(jsonb_build_object('op','edit','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000009','revision',1,'draft',public.mail_draft()))->>'state'='draft','same-content edit requires renewed approval');
select public.mail_assert((select revision=2 and digest is null and raw is null from public.google_mail_drafts where id='20000000-0000-4000-8000-000000000009'),'same-content edit advances revision');
select public.mail_error($s$select public.mail_cmd(jsonb_build_object('op','claim','identity',public.mail_identity(),'id','20000000-0000-4000-8000-000000000009','revision',1,'digest',encode(extensions.digest('YWJj','sha256'),'hex')))$s$,'draft_conflict');
-- FIRST connection: consumed callback cannot reactivate after disconnect,
-- including when its completion waits behind the disconnect transaction.
insert into public.organization_memberships values('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','board');
create table public.mail_callbacks(label text primary key,command jsonb);
select public.mail_cmd(jsonb_build_object('op','intent','stateHash',repeat('b',64),'encryptedVerifier','{"ciphertext":"fixture"}'::jsonb,'expiresAt',clock_timestamp()+interval '10 minutes'),'10000000-0000-4000-8000-000000000003');
insert into public.mail_callbacks select 'canceled',jsonb_build_object('op','connect','expectedRevision',callback->>'expectedRevision','completionToken',callback->>'completionToken','connection',jsonb_build_object(
 'actorId','10000000-0000-4000-8000-000000000003','subject','first-account','email','first@example.invalid','revision','first-connection-revision-0001','status','connected','refreshSecret','{"ciphertext":"fixture"}'::jsonb,
 'scopes','["https://www.googleapis.com/auth/gmail.readonly","https://www.googleapis.com/auth/gmail.send"]'::jsonb))
 from (select public.mail_cmd(jsonb_build_object('op','consumeIntent','stateHash',repeat('b',64)),'10000000-0000-4000-8000-000000000003') callback) c;
select extensions.dblink_exec('mail_a','begin');
select result from extensions.dblink('mail_a',$q$select public.mail_cmd('{"op":"disconnect"}','10000000-0000-4000-8000-000000000003')$q$) as t(result jsonb);
select extensions.dblink_send_query('mail_b',$q$select public.mail_try((select command from public.mail_callbacks where label='canceled'),'10000000-0000-4000-8000-000000000003')$q$);
select pg_sleep(0.1);
select public.mail_assert(extensions.dblink_is_busy('mail_b')=1,'first callback waits for disconnect fence');
select extensions.dblink_exec('mail_a','commit');
select public.mail_assert(result->>'error'='40001','consumed first callback cannot reactivate') from extensions.dblink_get_result('mail_b') as t(result jsonb);
select * from extensions.dblink_get_result('mail_b') as t(result jsonb);
select public.mail_assert(public.mail_cmd('{"op":"connection"}','10000000-0000-4000-8000-000000000003') is null,'disconnected tombstone remains unavailable');
-- A newer first-connection intent invalidates an already-consumed older flow.
select public.mail_cmd(jsonb_build_object('op','intent','stateHash',repeat('c',64),'encryptedVerifier','{"ciphertext":"fixture"}'::jsonb,'expiresAt',clock_timestamp()+interval '10 minutes'),'10000000-0000-4000-8000-000000000003');
insert into public.mail_callbacks select 'superseded',command||jsonb_build_object('expectedRevision',callback->>'expectedRevision','completionToken',callback->>'completionToken') from public.mail_callbacks,
 lateral(select public.mail_cmd(jsonb_build_object('op','consumeIntent','stateHash',repeat('c',64)),'10000000-0000-4000-8000-000000000003') callback) c where label='canceled';
select public.mail_cmd(jsonb_build_object('op','intent','stateHash',repeat('d',64),'encryptedVerifier','{"ciphertext":"fixture"}'::jsonb,'expiresAt',clock_timestamp()+interval '10 minutes'),'10000000-0000-4000-8000-000000000003');
select public.mail_assert(public.mail_try((select command from public.mail_callbacks where label='superseded'),'10000000-0000-4000-8000-000000000003')->>'error'='40001','newer intent fences consumed callback');
insert into public.mail_callbacks select 'current',command||jsonb_build_object('expectedRevision',callback->>'expectedRevision','completionToken',callback->>'completionToken') from public.mail_callbacks,
 lateral(select public.mail_cmd(jsonb_build_object('op','consumeIntent','stateHash',repeat('d',64)),'10000000-0000-4000-8000-000000000003') callback) c where label='canceled';
select public.mail_cmd((select command from public.mail_callbacks where label='current'),'10000000-0000-4000-8000-000000000003');
select public.mail_assert(public.mail_try((select command from public.mail_callbacks where label='current'),'10000000-0000-4000-8000-000000000003')->>'error'='40001','completion nonce cannot replay');
-- Truly concurrent starts serialize: only the latest intent can be consumed.
select extensions.dblink_send_query('mail_a',$q$select public.mail_cmd(jsonb_build_object('op','intent','stateHash',repeat('e',64),'encryptedVerifier','{"ciphertext":"fixture"}'::jsonb,'expiresAt',clock_timestamp()+interval '10 minutes'),'10000000-0000-4000-8000-000000000003')$q$);
select extensions.dblink_send_query('mail_b',$q$select public.mail_cmd(jsonb_build_object('op','intent','stateHash',repeat('f',64),'encryptedVerifier','{"ciphertext":"fixture"}'::jsonb,'expiresAt',clock_timestamp()+interval '10 minutes'),'10000000-0000-4000-8000-000000000003')$q$);
select * from extensions.dblink_get_result('mail_a') as t(result jsonb);
select * from extensions.dblink_get_result('mail_b') as t(result jsonb);
select * from extensions.dblink_get_result('mail_a') as t(result jsonb);
select * from extensions.dblink_get_result('mail_b') as t(result jsonb);
truncate mail_race;
insert into mail_race select public.mail_try(jsonb_build_object('op','consumeIntent','stateHash',repeat('e',64)),'10000000-0000-4000-8000-000000000003');
insert into mail_race select public.mail_try(jsonb_build_object('op','consumeIntent','stateHash',repeat('f',64)),'10000000-0000-4000-8000-000000000003');
select public.mail_assert((select count(*) filter(where result ? 'completionToken')=1 and count(*) filter(where result->>'error'='22023')=1 from mail_race),'concurrent intent starts leave exactly one consumable callback');
select public.mail_assert(public.mail_cmd('{"op":"connection"}','10000000-0000-4000-8000-000000000003')->>'revision'='first-connection-revision-0001','starting authorization preserves active account generation');
select public.mail_connect(jsonb_build_object('op','connect','connection',jsonb_build_object(
 'actorId','10000000-0000-4000-8000-000000000003','subject','replacement-account','email','replacement@example.invalid','revision','replacement-revision-0002','status','connected','refreshSecret','{"ciphertext":"fixture"}'::jsonb,
 'scopes','["https://www.googleapis.com/auth/gmail.readonly","https://www.googleapis.com/auth/gmail.send"]'::jsonb)),'10000000-0000-4000-8000-000000000003');
select public.mail_assert(public.mail_try((select command from public.mail_callbacks where label='current'),'10000000-0000-4000-8000-000000000003')->>'error'='40001','stale callback cannot replace newer account');
select public.mail_assert(public.mail_cmd('{"op":"connection"}','10000000-0000-4000-8000-000000000003')->>'subject'='replacement-account','account replacement preserved');
-- Same-account reconnect permits recovery/readback but old approvals cannot send.
select public.mail_prepare('20000000-0000-4000-8000-000000000005');
select public.mail_connect(jsonb_build_object('op','connect','expectedRevision','connection-revision-0001','connection',
 jsonb_set((select connection from public.google_mail_connections where actor_id='10000000-0000-4000-8000-000000000002'),'{revision}','"connection-revision-0002"')));
select public.mail_assert(public.mail_cmd(jsonb_build_object('op','get','identity',public.mail_identity(revision=>'connection-revision-0002'),'id','20000000-0000-4000-8000-000000000002'))->>'state'='sent','same-account receipt reopens');
select public.mail_error($s$select public.mail_cmd(jsonb_build_object('op','claim','identity',public.mail_identity(revision=>'connection-revision-0002'),'id','20000000-0000-4000-8000-000000000005','revision',1,'digest',encode(extensions.digest('YWJj','sha256'),'hex')))$s$,'connection_changed');
select public.mail_assert(public.mail_cmd(jsonb_build_object('op','edit','identity',public.mail_identity(revision=>'connection-revision-0002'),'id','20000000-0000-4000-8000-000000000005','revision',1,'draft',public.mail_draft()))->>'state'='draft','rebind invalidates approval even unchanged content');
select public.mail_error($s$select public.mail_cmd(jsonb_build_object('op','connect','expectedRevision','connection-revision-0001','connection',(select connection from public.google_mail_connections where actor_id='10000000-0000-4000-8000-000000000002')))$s$,'connection_changed');
-- Reconnect first holds the actor lock; waiting old-revision claim refuses.
select public.mail_cmd(jsonb_build_object('op','create','identity',public.mail_identity(revision=>'connection-revision-0002'),'id','20000000-0000-4000-8000-000000000008','draft',public.mail_draft()));
select public.mail_cmd(jsonb_build_object('op','approve','identity',public.mail_identity(revision=>'connection-revision-0002'),'id','20000000-0000-4000-8000-000000000008','revision',1,'raw','YWJj','digest',encode(extensions.digest('YWJj','sha256'),'hex'),'messageId','<20000000-0000-4000-8000-000000000008@coachhouse.invalid>'));
select extensions.dblink_exec('mail_a','begin');
select result from extensions.dblink('mail_a',$q$select public.mail_connect(jsonb_build_object('op','connect','expectedRevision','connection-revision-0002','connection',jsonb_set((select connection from public.google_mail_connections where actor_id='10000000-0000-4000-8000-000000000002'),'{revision}','"connection-revision-0003"')))$q$) as t(result jsonb);
select extensions.dblink_send_query('mail_b',$q$select public.mail_try(jsonb_build_object('op','claim','identity',public.mail_identity(revision=>'connection-revision-0002'),'id','20000000-0000-4000-8000-000000000008','revision',1,'digest',encode(extensions.digest('YWJj','sha256'),'hex')))$q$);
select pg_sleep(0.1);
select public.mail_assert(extensions.dblink_is_busy('mail_b')=1,'claim waits for reconnect transaction');
select extensions.dblink_exec('mail_a','commit');
select public.mail_assert(result->>'error'='40001','claim refuses committed account generation change') from extensions.dblink_get_result('mail_b') as t(result jsonb);
select * from extensions.dblink_get_result('mail_b') as t(result jsonb);
select public.mail_assert((select state='approved' from public.google_mail_drafts where id='20000000-0000-4000-8000-000000000008'),'reconnect race never admitted dispatch');
-- One-time actor/org-bound OAuth intent.
select public.mail_cmd(jsonb_build_object('op','intent','stateHash',repeat('a',64),'encryptedVerifier','{"ciphertext":"fixture"}'::jsonb,'expiresAt',clock_timestamp()+interval '10 minutes'));
select public.mail_assert(public.mail_cmd(jsonb_build_object('op','consumeIntent','stateHash',repeat('a',64)))->>'expectedRevision'='connection-revision-0003','intent binds connection generation');
select public.mail_error($s$select public.mail_cmd(jsonb_build_object('op','consumeIntent','stateHash',repeat('a',64)))$s$,'invalid_state');
-- Bounded metadata pagination carries no raw MIME, body or attachment payload.
do $$begin for i in 101..127 loop
 perform public.mail_cmd(jsonb_build_object('op','create','identity',public.mail_identity(revision=>'connection-revision-0003'),
  'id','20000000-0000-4000-8000-'||lpad(i::text,12,'0'),'draft',public.mail_draft()));
end loop;end $$;
create temporary table mail_pages as select public.mail_cmd(jsonb_build_object('op','list','identity',public.mail_identity(revision=>'connection-revision-0003'))) as page;
select public.mail_assert((select jsonb_array_length(page->'records')=25 and page->>'nextCursor' is not null from mail_pages),'first metadata page explicitly signals continuation');
select public.mail_assert((select bool_and(not value ? 'draft' and not value ? 'raw' and not value ? 'identity') from mail_pages,jsonb_array_elements(page->'records')),'list contains metadata only');
select public.mail_assert((select jsonb_array_length(public.mail_cmd(jsonb_build_object('op','list','identity',public.mail_identity(revision=>'connection-revision-0003'),'cursor',page->>'nextCursor'))->'records')=11 from mail_pages),'second metadata page preserves remaining history');
-- Closing workspace denies reading/sending but exact own disconnect survives.
insert into public.organization_closures values('10000000-0000-4000-8000-000000000001','closing',clock_timestamp()+interval '1 day');
select public.mail_error($s$select public.mail_cmd(jsonb_build_object('op','list','identity',public.mail_identity(revision=>'connection-revision-0002')))$s$,'Organization unavailable');
select public.mail_cmd('{"op":"disconnect"}');
select public.mail_assert((select count(*)=36 from public.google_mail_drafts),'disconnect preserves bodies and receipt history');
select extensions.dblink_disconnect('mail_a');
select extensions.dblink_disconnect('mail_b');
\o
select 'Gmail SQL: preservation, approval, replay, unknown, reconnect, revocation and independent-session claims passed' as result;
