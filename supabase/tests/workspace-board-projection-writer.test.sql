-- Synthetic rows only, exact allocated local namespace; whole proof rolls back.
begin;
set local timezone='UTC';
do $$begin
 if (current_database(),current_setting('coach_house.fixture',true)) is distinct from
    ('workspace_sharing_fixture_board_projection_20261116'::name,'board-projection-20261116'::text)
 and (current_database(),current_setting('coach_house.fixture',true)) is distinct from
    ('workspace_fixture_compiled_particle_20261117'::name,'compiled-particle-20261117'::text)
 then raise exception 'Wrong board projection fixture';end if;
end $$;
create temporary table bp_assertions(label text);
create temporary table bp_state(key text primary key,value jsonb);
grant all on bp_assertions,bp_state to service_role;
grant insert on bp_assertions to authenticated;
create function pg_temp.bp_check(ok boolean,label text) returns void language plpgsql as $$begin
 if ok is distinct from true then raise exception 'Board projection assertion: %',label;end if;
 insert into bp_assertions values(label);
end $$;
create function pg_temp.bp_keep(key text,value jsonb) returns void language sql as $$insert into bp_state values(key,value) on conflict(key) do update set value=excluded.value$$;
create function pg_temp.bp_get(key text) returns jsonb language sql as $$select value from bp_state where bp_state.key=bp_get.key$$;
create function pg_temp.bp_snapshot() returns jsonb language sql as $$select jsonb_build_object('state',state,'revision',updated_at) from public.organization_workspace_boards where org_id='e6400000-0000-4000-8000-000000000001'$$;
create function pg_temp.bp_call(next_state jsonb,expected_projection jsonb default null,expected_state jsonb default null,expected_revision timestamptz default null,actor uuid default 'e6400000-0000-4000-8000-000000000001',org uuid default 'e6400000-0000-4000-8000-000000000001') returns boolean language sql as $$
 select public.commit_workspace_board(org,actor,expected_revision,expected_state,next_state,expected_projection)$$;
create function pg_temp.bp_denied(command text,code text default '42501') returns boolean language plpgsql as $$begin
 begin execute command;exception when others then if sqlstate=code then return true;end if;raise;end;
 return false;
end $$;
select pg_temp.bp_check((select not rolsuper and not rolcanlogin from pg_roles where rolname='service_role'),'actual service role is nonsuperuser/nonlogin');
select pg_temp.bp_check(md5(pg_get_functiondef('public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb)'::regprocedure))='677fb4a7f75f82d8f2f4ba696e5f6d40','original five-argument definition unchanged');
select pg_temp.bp_check((select md5(a.prosrc)=md5(b.prosrc) from pg_proc a cross join pg_proc b where a.oid='public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb)'::regprocedure and b.oid='public.commit_workspace_board_projection_base(uuid,uuid,timestamptz,jsonb,jsonb)'::regprocedure),'private baseline is the exact original body');
select pg_temp.bp_check(has_function_privilege('service_role','public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb)','EXECUTE'),'original five-argument application ACL retained');
select pg_temp.bp_check(not has_function_privilege('service_role','public.commit_workspace_board_projection_base(uuid,uuid,timestamptz,jsonb,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.commit_workspace_board_projection_base(uuid,uuid,timestamptz,jsonb,jsonb)','EXECUTE'),'private clone has no direct application execute');
select pg_temp.bp_check((select pronargdefaults=0 from pg_proc where oid='public.commit_workspace_board(uuid,uuid,timestamptz,jsonb,jsonb,jsonb)'::regprocedure),'mandatory sixth argument avoids five-argument overload ambiguity');
insert into auth.users(id,email,email_confirmed_at) select ('e6400000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'board-projection-'||n||'@fixture.invalid',now() from generate_series(1,6)n;
insert into public.profiles(id) select ('e6400000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid from generate_series(1,6)n;
insert into public.organizations(user_id,profile) values('e6400000-0000-4000-8000-000000000001','{"name":"Synthetic board projection"}'),('e6400000-0000-4000-8000-000000000006','{"name":"Other synthetic board"}');
insert into public.organization_memberships(org_id,member_id,role) values('e6400000-0000-4000-8000-000000000001','e6400000-0000-4000-8000-000000000002','staff'),('e6400000-0000-4000-8000-000000000001','e6400000-0000-4000-8000-000000000003','board');
insert into public.platform_staff_members(user_id,access_level) values('e6400000-0000-4000-8000-000000000003','developer');
-- Real commitWorkspaceBoardState + mergeWorkspaceState payload, current UI source pins saved privately.
select pg_temp.bp_keep('uiFirst','{"version":1,"preset":"balanced","autoLayoutMode":"timeline","nodes":[{"id":"organization-overview","x":120,"y":192,"size":"md","positionMode":"managed"},{"id":"programs","x":744,"y":192,"size":"md","positionMode":"managed"},{"id":"accelerator","x":120,"y":888,"size":"sm","positionMode":"managed"},{"id":"roadmap","x":744,"y":888,"size":"sm","positionMode":"managed"},{"id":"brand-kit","x":120,"y":692,"size":"sm","positionMode":"managed"},{"id":"economic-engine","x":120,"y":220,"size":"md","positionMode":"managed"},{"id":"calendar","x":120,"y":1216,"size":"sm","positionMode":"managed"},{"id":"communications","x":120,"y":220,"size":"md","positionMode":"managed"},{"id":"deck","x":480,"y":692,"size":"md","positionMode":"managed"},{"id":"atlas","x":744,"y":1520,"size":"md","positionMode":"managed"},{"id":"fiscal-sponsorship","x":1728,"y":896,"size":"sm","positionMode":"managed"}],"connections":[{"id":"edge-organization-to-programs","source":"organization-overview","target":"programs"},{"id":"edge-organization-to-roadmap","source":"organization-overview","target":"roadmap"},{"id":"edge-roadmap-to-deck","source":"roadmap","target":"deck"},{"id":"edge-organization-to-atlas","source":"organization-overview","target":"atlas"},{"id":"edge-activity-to-fiscal-sponsorship","source":"programs","target":"fiscal-sponsorship"},{"id":"edge-organization-to-accelerator","source":"organization-overview","target":"accelerator"},{"id":"edge-deck-to-accelerator","source":"deck","target":"accelerator"},{"id":"edge-accelerator-to-economic","source":"accelerator","target":"economic-engine"},{"id":"edge-accelerator-to-calendar","source":"accelerator","target":"calendar"},{"id":"edge-accelerator-to-comms","source":"accelerator","target":"communications"}],"communications":{"channel":"social","mediaMode":"text","copy":"Launching this week: our next milestone and how partners can plug in.","scheduledFor":"2026-11-17T00:05:00.000Z","connectedChannels":{"social":false,"email":false,"blog":false},"channelConnections":{"social":{"connected":false,"provider":null,"connectedAt":null,"connectedBy":null},"email":{"connected":false,"provider":null,"connectedAt":null,"connectedBy":null},"blog":{"connected":false,"provider":null,"connectedAt":null,"connectedBy":null}},"activityByDay":{}},"tracker":{"tab":"accelerator","archivedAcceleratorGroups":[],"categories":[{"id":"general","title":"General","archived":false,"createdAt":"2026-11-16T23:50:00.000Z"}],"tickets":[]},"accelerator":{"activeStepId":null,"completedStepIds":[]},"acceleratorUi":{"stepOpen":false,"lastStepId":null},"onboardingFlow":{"active":false,"stage":2,"tutorialStepIndex":0,"openedTutorialStepIds":[],"acknowledgedTutorialStepIds":[],"completedStages":[],"updatedAt":"2026-11-16T23:50:00.000Z"},"hiddenCardIds":["brand-kit","atlas","deck","economic-engine","communications","fiscal-sponsorship"],"visibility":{"allCardsHiddenExplicitly":false},"ontology":{"updatedAt":null,"mode":"focus","expandedRootIds":[],"expandedNodeIds":[],"pinnedNodeIds":[],"nodePositions":{}},"updatedAt":"2026-11-16T23:50:00.000Z","workspaceCatalog":{"version":1,"defaultName":"Build","defaultDeleted":false,"entries":[{"id":"15ef1a52-7afd-4a82-8dfb-9dc90aa6d401","name":"Board","state":{"nodes":[],"connections":[],"visibility":{"allCardsHiddenExplicitly":true,"organizationHiddenExplicitly":true}},"createdAt":"2026-11-16T23:50:00.000Z","updatedAt":"2026-11-16T23:50:00.000Z"},{"id":"15ef1a52-7afd-4a82-8dfb-9dc90aa6d402","name":"Communications","state":{"nodes":[],"connections":[],"visibility":{"allCardsHiddenExplicitly":true,"organizationHiddenExplicitly":true}},"createdAt":"2026-11-16T23:50:00.000Z","updatedAt":"2026-11-16T23:50:00.000Z"},{"id":"15ef1a52-7afd-4a82-8dfb-9dc90aa6d403","name":"Finance","state":{"nodes":[],"connections":[],"visibility":{"allCardsHiddenExplicitly":true,"organizationHiddenExplicitly":true}},"createdAt":"2026-11-16T23:50:00.000Z","updatedAt":"2026-11-16T23:50:00.000Z"}]}}'::jsonb);
select pg_temp.bp_keep('uiLayout','{"version":1,"preset":"balanced","autoLayoutMode":"timeline","nodes":[{"id":"organization-overview","x":420,"y":920,"size":"md","positionMode":"manual"},{"id":"programs","x":744,"y":192,"size":"md","positionMode":"managed"},{"id":"accelerator","x":120,"y":888,"size":"sm","positionMode":"managed"},{"id":"roadmap","x":744,"y":888,"size":"sm","positionMode":"managed"},{"id":"brand-kit","x":120,"y":692,"size":"sm","positionMode":"managed"},{"id":"economic-engine","x":120,"y":220,"size":"md","positionMode":"managed"},{"id":"calendar","x":120,"y":1216,"size":"sm","positionMode":"managed"},{"id":"communications","x":120,"y":220,"size":"md","positionMode":"managed"},{"id":"deck","x":480,"y":692,"size":"md","positionMode":"managed"},{"id":"atlas","x":744,"y":1520,"size":"md","positionMode":"managed"},{"id":"fiscal-sponsorship","x":1728,"y":896,"size":"sm","positionMode":"managed"}],"connections":[{"id":"edge-organization-to-programs","source":"organization-overview","target":"programs"},{"id":"edge-organization-to-roadmap","source":"organization-overview","target":"roadmap"},{"id":"edge-roadmap-to-deck","source":"roadmap","target":"deck"},{"id":"edge-organization-to-atlas","source":"organization-overview","target":"atlas"},{"id":"edge-activity-to-fiscal-sponsorship","source":"programs","target":"fiscal-sponsorship"},{"id":"edge-organization-to-accelerator","source":"organization-overview","target":"accelerator"},{"id":"edge-deck-to-accelerator","source":"deck","target":"accelerator"},{"id":"edge-accelerator-to-economic","source":"accelerator","target":"economic-engine"},{"id":"edge-accelerator-to-calendar","source":"accelerator","target":"calendar"},{"id":"edge-accelerator-to-comms","source":"accelerator","target":"communications"}],"communications":{"channel":"social","mediaMode":"text","copy":"Launching this week: our next milestone and how partners can plug in.","scheduledFor":"2026-11-17T00:05:00.000Z","connectedChannels":{"social":false,"email":false,"blog":false},"channelConnections":{"social":{"connected":false,"provider":null,"connectedAt":null,"connectedBy":null},"email":{"connected":false,"provider":null,"connectedAt":null,"connectedBy":null},"blog":{"connected":false,"provider":null,"connectedAt":null,"connectedBy":null}},"activityByDay":{}},"tracker":{"tab":"accelerator","archivedAcceleratorGroups":[],"categories":[{"id":"general","title":"General","archived":false,"createdAt":"2026-11-16T23:50:00.000Z"}],"tickets":[]},"accelerator":{"activeStepId":null,"completedStepIds":[]},"acceleratorUi":{"stepOpen":false,"lastStepId":null},"onboardingFlow":{"active":false,"stage":2,"tutorialStepIndex":0,"openedTutorialStepIds":[],"acknowledgedTutorialStepIds":[],"completedStages":[],"updatedAt":"2026-11-16T23:50:00.000Z"},"hiddenCardIds":["brand-kit","atlas","deck","economic-engine","communications","fiscal-sponsorship"],"visibility":{"allCardsHiddenExplicitly":false},"ontology":{"updatedAt":null,"mode":"focus","expandedRootIds":[],"expandedNodeIds":[],"pinnedNodeIds":[],"nodePositions":{}},"updatedAt":"2026-11-16T23:50:00.000Z","workspaceCatalog":{"version":1,"defaultName":"Build","defaultDeleted":false,"entries":[{"id":"15ef1a52-7afd-4a82-8dfb-9dc90aa6d401","name":"Board","state":{"nodes":[],"connections":[],"visibility":{"allCardsHiddenExplicitly":true,"organizationHiddenExplicitly":true}},"createdAt":"2026-11-16T23:50:00.000Z","updatedAt":"2026-11-16T23:50:00.000Z"},{"id":"15ef1a52-7afd-4a82-8dfb-9dc90aa6d402","name":"Communications","state":{"nodes":[],"connections":[],"visibility":{"allCardsHiddenExplicitly":true,"organizationHiddenExplicitly":true}},"createdAt":"2026-11-16T23:50:00.000Z","updatedAt":"2026-11-16T23:50:00.000Z"},{"id":"15ef1a52-7afd-4a82-8dfb-9dc90aa6d403","name":"Finance","state":{"nodes":[],"connections":[],"visibility":{"allCardsHiddenExplicitly":true,"organizationHiddenExplicitly":true}},"createdAt":"2026-11-16T23:50:00.000Z","updatedAt":"2026-11-16T23:50:00.000Z"}]}}'::jsonb);
set local request.jwt.claim.role='service_role';
set local request.headers='{"x-coach-house-actor-id":"e6400000-0000-4000-8000-000000000001"}';
set local role authenticated;
select pg_temp.bp_check(pg_temp.bp_denied($cmd$select public.commit_workspace_board('e6400000-0000-4000-8000-000000000001','e6400000-0000-4000-8000-000000000001',null,null,'{}',null)$cmd$),'authenticated cannot execute six-argument API despite spoofed role claim');
reset role;
set local role service_role;
select pg_temp.bp_check(current_user='service_role' and not (select rolsuper from pg_roles where rolname=current_user),'application proof executes actual nonsuper service_role');
select pg_temp.bp_check(pg_temp.bp_call(pg_temp.bp_get('uiFirst')),'canonical owner first save needs no fabricated membership');
select pg_temp.bp_keep('saved',pg_temp.bp_snapshot());
select pg_temp.bp_check(public.read_workspace_canvas_projection('e6400000-0000-4000-8000-000000000001','e6400000-0000-4000-8000-000000000001')->'state'=pg_temp.bp_get('saved')->'state','first save reloads exact persisted authorized state');
select pg_temp.bp_check(pg_temp.bp_call(pg_temp.bp_get('uiLayout'),pg_temp.bp_get('saved')->'state',pg_temp.bp_get('saved')->'state',(pg_temp.bp_get('saved')->>'revision')::timestamptz),'layout update persists with projection and original raw CAS');
select pg_temp.bp_keep('current',pg_temp.bp_snapshot());
select pg_temp.bp_check(not pg_temp.bp_call(pg_temp.bp_get('current')->'state',pg_temp.bp_get('saved')->'state',pg_temp.bp_get('current')->'state',(pg_temp.bp_get('current')->>'revision')::timestamptz),'stale projection denies despite current raw snapshot');
select pg_temp.bp_check(not pg_temp.bp_call(pg_temp.bp_get('current')->'state',pg_temp.bp_get('current')->'state',pg_temp.bp_get('saved')->'state',(pg_temp.bp_get('saved')->>'revision')::timestamptz),'stale raw snapshot denies despite current projection');
select pg_temp.bp_check(not pg_temp.bp_call(pg_temp.bp_get('current')->'state',null,pg_temp.bp_get('current')->'state',(pg_temp.bp_get('current')->>'revision')::timestamptz),'existing board cannot omit projection CAS');
select pg_temp.bp_check(pg_temp.bp_snapshot()=pg_temp.bp_get('current'),'all CAS denials preserve state and revision');
select pg_temp.bp_check(public.commit_workspace_board('e6400000-0000-4000-8000-000000000001','e6400000-0000-4000-8000-000000000001',(pg_temp.bp_get('current')->>'revision')::timestamptz,pg_temp.bp_get('current')->'state',pg_temp.bp_get('current')->'state'),'existing exact five-argument caller remains usable and unambiguous');
select pg_temp.bp_keep('current',pg_temp.bp_snapshot());
set local request.headers='{"x-coach-house-actor-id":"e6400000-0000-4000-8000-000000000002"}';
select pg_temp.bp_check(pg_temp.bp_denied($cmd$select pg_temp.bp_call('{}')$cmd$),'spoofed actor differs from verified header and is denied');
select pg_temp.bp_check(pg_temp.bp_denied($cmd$select pg_temp.bp_call('{}',null,null,null,'e6400000-0000-4000-8000-000000000002','e6400000-0000-4000-8000-000000000006')$cmd$),'cross-organization editor denied before writing');
reset role;
update public.organization_memberships set role='member' where org_id='e6400000-0000-4000-8000-000000000001' and member_id='e6400000-0000-4000-8000-000000000002';
set local role service_role;
select pg_temp.bp_check(pg_temp.bp_denied($cmd$select pg_temp.bp_call('{}',null,null,null,'e6400000-0000-4000-8000-000000000002')$cmd$),'current role downgrade denies even layout-only stale request');
reset role;
update public.organization_memberships set role='staff' where org_id='e6400000-0000-4000-8000-000000000001' and member_id='e6400000-0000-4000-8000-000000000002';
set local request.headers='{"x-coach-house-actor-id":"e6400000-0000-4000-8000-000000000003"}';
set local role service_role;
select pg_temp.bp_check(pg_temp.bp_call(pg_temp.bp_snapshot()->'state',pg_temp.bp_snapshot()->'state',pg_temp.bp_snapshot()->'state',(pg_temp.bp_snapshot()->>'revision')::timestamptz,'e6400000-0000-4000-8000-000000000003'),'actual developer with board membership retains existing editor authority');
select pg_temp.bp_check(pg_temp.bp_call(pg_temp.bp_get('uiFirst'),null,null,null,'e6400000-0000-4000-8000-000000000003','e6400000-0000-4000-8000-000000000006'),'developer first save uses the real UI payload on an absent board');
select pg_temp.bp_check(not pg_temp.bp_call(pg_temp.bp_snapshot()->'state',pg_temp.bp_snapshot()->'state',pg_temp.bp_snapshot()->'state','2000-01-01T00:00:00Z','e6400000-0000-4000-8000-000000000003'),'stale raw timestamp denies even exact current raw state and projection');
reset role;
-- Controlled owner seeds native history; application tests never use owner+claims.
set local request.jwt.claim.role='';
update public.organization_workspace_boards set state=state||'{"particleGraph":{"schemaVersion":1,"particles":[],"connections":[],"receipts":[{"id":"synthetic-history-preserved"}]}}' where org_id='e6400000-0000-4000-8000-000000000001';
set local request.jwt.claim.role='service_role';
set local request.headers='{"x-coach-house-actor-id":"e6400000-0000-4000-8000-000000000001"}';
set local role service_role;
select pg_temp.bp_keep('native',pg_temp.bp_snapshot());
select pg_temp.bp_check(pg_temp.bp_call(jsonb_set(pg_temp.bp_get('native')->'state','{preset}','"native-history-layout"'),pg_temp.bp_get('native')->'state',pg_temp.bp_get('native')->'state',(pg_temp.bp_get('native')->>'revision')::timestamptz),'unredacted layout update preserves native graph and receipts');
select pg_temp.bp_keep('native',pg_temp.bp_snapshot());
select pg_temp.bp_check(pg_temp.bp_denied($cmd$select pg_temp.bp_call(jsonb_set(pg_temp.bp_get('native')->'state','{particleGraph,receipts}','[]'),pg_temp.bp_get('native')->'state',pg_temp.bp_get('native')->'state',(pg_temp.bp_get('native')->>'revision')::timestamptz)$cmd$),'layout bridge refuses native graph/history replacement');
select pg_temp.bp_check(pg_temp.bp_snapshot()=pg_temp.bp_get('native'),'native replacement denial preserves all history');
select pg_temp.bp_check(pg_temp.bp_denied($cmd$select pg_temp.bp_call(pg_temp.bp_get('native')->'state'||'{"widget":{"source":{"kind":"workspace_form","id":"independent-source"}}}',pg_temp.bp_get('native')->'state',pg_temp.bp_get('native')->'state',(pg_temp.bp_get('native')->>'revision')::timestamptz)$cmd$),'new independent form handle is denied without inventing source tables');
reset role;
set local request.jwt.claim.role='';
update public.organization_workspace_boards set state=state||'{"workspaceCatalog":{"version":1,"defaultName":"Main","entries":[{"id":"e6400000-0000-4000-8000-000000000009","name":"Hidden","state":{"privateNative":"HIDDEN_SOURCE_NEVER_RETURN"}}]}}' where org_id='e6400000-0000-4000-8000-000000000001';
insert into public.workspace_source_audiences(org_id,canvas_id,canvas_private) values('e6400000-0000-4000-8000-000000000001','e6400000-0000-4000-8000-000000000009',true);
set local request.jwt.claim.role='service_role';
set local request.headers='{"x-coach-house-actor-id":"e6400000-0000-4000-8000-000000000002"}';
set local role service_role;
select pg_temp.bp_keep('hiddenRaw',pg_temp.bp_snapshot());
select pg_temp.bp_keep('hiddenVisible',public.read_workspace_canvas_projection('e6400000-0000-4000-8000-000000000001','e6400000-0000-4000-8000-000000000002')->'state');
select pg_temp.bp_check(pg_temp.bp_get('hiddenVisible')::text not like '%HIDDEN_SOURCE_NEVER_RETURN%','actual authorized projection does not reveal hidden source');
select pg_temp.bp_check(pg_temp.bp_denied($cmd$select pg_temp.bp_call(jsonb_set(pg_temp.bp_get('hiddenRaw')->'state','{preset}','"hidden-attempt"'),pg_temp.bp_get('hiddenVisible'),pg_temp.bp_get('hiddenRaw')->'state',(pg_temp.bp_get('hiddenRaw')->>'revision')::timestamptz,'e6400000-0000-4000-8000-000000000002')$cmd$),'filtered projection fails closed rather than erasing or overwriting hidden source');
select pg_temp.bp_check(pg_temp.bp_snapshot()=pg_temp.bp_get('hiddenRaw'),'hidden-source denial preserves complete raw state and history');
reset role;
set local request.jwt.claim.role='';
select public.organization_closure_command('e6400000-0000-4000-8000-000000000001','e6400000-0000-4000-8000-000000000001','request','e6400000-0000-4000-8000-000000000080',0);
set local request.jwt.claim.role='service_role';
set local request.headers='{"x-coach-house-actor-id":"e6400000-0000-4000-8000-000000000001"}';
set local role service_role;
select pg_temp.bp_check(pg_temp.bp_denied($cmd$select pg_temp.bp_call('{}')$cmd$),'closure prevents first or layout write under current authority');
reset role;
select public.organization_closure_command('e6400000-0000-4000-8000-000000000001','e6400000-0000-4000-8000-000000000001','cancel','e6400000-0000-4000-8000-000000000081',1);

-- Exact canonical object, uncommitted subtransaction; no stub authority.
do $appearance$
declare blocked boolean:=false;begin
 begin
  execute $canonical$create table public.organization_notes (
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null references public.organizations(user_id),
 body jsonb not null check (jsonb_typeof(body)='object'),
 revision bigint not null default 1 check (revision between 1 and 9007199254740990),
 revision_token text not null check (revision_token ~ '^[a-f0-9]{64}$'),
 created_by uuid not null references public.profiles(id),
 updated_by uuid not null references public.profiles(id),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 unique(org_id,id)
);$canonical$;
  set local role service_role;
  blocked:=pg_temp.bp_denied('select pg_temp.bp_call(''{}'')','40001');
  reset role;
  raise exception 'Rollback canonical namespace probe' using errcode='ZX001';
 exception when sqlstate 'ZX001' then null;end;
 perform pg_temp.bp_check(blocked,'future canonical note-source namespace closes bridge');
end $appearance$;

-- Exact canonical object, uncommitted subtransaction; no stub authority.
do $appearance$
declare blocked boolean:=false;begin
 begin
  execute $canonical$create function public.merge_independent_form_canvas(p_org uuid,p_canvas text,p_before jsonb,p_visible jsonb,p_next jsonb,p_bound boolean)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare graph jsonb; nodes jsonb; links jsonb; hidden jsonb; expected jsonb; candidate jsonb; placement record;
begin
 if p_before->'particleGraph' is not distinct from p_next->'particleGraph' then return p_next; end if;
 if not exists(select 1 from public.organization_form_canvas_clocks where org_id=p_org and canvas_id=p_canvas)
  and not exists(select 1 from public.organization_workspace_placements where org_id=p_org and canvas_id=p_canvas) then return p_next; end if;
 if not p_bound then raise exception 'Reload form projection before saving.' using errcode='PT409'; end if;
 graph:=p_next->'particleGraph'; nodes:=coalesce(graph->'particles','[]'); links:=coalesce(graph->'connections','[]');
 for placement in select id from public.organization_workspace_placements where org_id=p_org and canvas_id=p_canvas loop
  select p into expected from jsonb_array_elements(coalesce(p_visible#>'{particleGraph,particles}','[]')) p where p->>'id'=placement.id::text;
  select p into candidate from jsonb_array_elements(nodes) p where p->>'id'=placement.id::text;
  if expected is distinct from candidate then raise exception 'Use the form source or placement command.' using errcode='42501'; end if;
 end loop;
 select coalesce(jsonb_agg(p order by n),'[]') into nodes from jsonb_array_elements(nodes) with ordinality x(p,n)
  where not exists(select 1 from public.organization_workspace_placements where org_id=p_org and canvas_id=p_canvas and id=(p->>'id')::uuid);
 select coalesce(jsonb_agg(e order by n),'[]') into hidden from jsonb_array_elements(coalesce(p_before#>'{particleGraph,connections}','[]')) with ordinality x(e,n)
  where not exists(select 1 from jsonb_array_elements(coalesce(p_visible#>'{particleGraph,connections}','[]')) v where v->>'id'=e->>'id');
 if exists(select 1 from jsonb_array_elements(links) e
  where exists(select 1 from public.organization_workspace_placements p where p.org_id=p_org and p.canvas_id=p_canvas
   and p.id::text in (e->>'source',e->>'target') and not exists(
    select 1 from jsonb_array_elements(coalesce(p_visible#>'{particleGraph,particles}','[]')) v where v->>'id'=p.id::text))
   and not exists(select 1 from jsonb_array_elements(hidden) h where h=e)) then
  raise exception 'Connection access required.' using errcode='42501'; end if;
 if exists(select 1 from jsonb_array_elements(hidden) h join jsonb_array_elements(links) n on n->>'id'=h->>'id' where n is distinct from h) then
  raise exception 'Connection access required.' using errcode='42501'; end if;
 select links||coalesce(jsonb_agg(h),'[]') into links from jsonb_array_elements(hidden) h
  where not exists(select 1 from jsonb_array_elements(links) n where n->>'id'=h->>'id');
 return jsonb_set(p_next,'{particleGraph}',graph||jsonb_build_object('particles',nodes,'connections',links));
end $$;$canonical$;
  set local role service_role;
  blocked:=pg_temp.bp_denied('select pg_temp.bp_call(''{}'')','40001');
  reset role;
  raise exception 'Rollback canonical namespace probe' using errcode='ZX001';
 exception when sqlstate 'ZX001' then null;end;
 perform pg_temp.bp_check(blocked,'future canonical form merge helper closes bridge');
end $appearance$;

select pg_temp.bp_check(to_regclass('public.organization_notes') is null and to_regprocedure('public.merge_independent_form_canvas(uuid,text,jsonb,jsonb,jsonb,boolean)') is null,'canonical appearance probes leave no source objects behind');

\if :{?compiled_particle_writer}
-- Prove the new intent on a first canvas save, then test unchanged restrictions.
reset role;
set local request.jwt.claim.role='';
insert into public.organizations(user_id,profile)
 values('e6400000-0000-4000-8000-000000000004','{"name":"Compiled objective fixture"}');
select pg_temp.bp_keep('compiledFirst',pg_temp.bp_get('uiFirst') || jsonb_build_object('particleGraph',
 $graph${"schemaVersion":1,"workspaceId":"e6400000-0000-4000-8000-000000000004","revision":1,"minimumBaseRevision":0,"rootId":null,
 "particles":[{"id":"e6400000-0000-4000-8000-000000000010","workspaceId":"e6400000-0000-4000-8000-000000000004","type":"objective","title":"Community objective","revision":1}],
 "connections":[],"receipts":[{"id":"e6400000-0000-4000-8000-000000000011","fingerprint":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","revision":1}]}$graph$::jsonb));
set local request.jwt.claim.role='service_role';
set local request.headers='{"x-coach-house-actor-id":"e6400000-0000-4000-8000-000000000004"}';
set local role service_role;
select pg_temp.bp_check(pg_temp.bp_denied($cmd$select pg_temp.bp_call(pg_temp.bp_get('compiledFirst'),null,null,null,'e6400000-0000-4000-8000-000000000004','e6400000-0000-4000-8000-000000000004')$cmd$),'untagged first graph write remains denied');
set local request.headers='{"x-coach-house-actor-id":"e6400000-0000-4000-8000-000000000004","x-coach-house-board-write":"particle-compiler-v1"}';
reset role;
set local role authenticated;
select pg_temp.bp_check(pg_temp.bp_denied($cmd$select pg_temp.bp_call(pg_temp.bp_get('compiledFirst'),null,null,null,'e6400000-0000-4000-8000-000000000004','e6400000-0000-4000-8000-000000000004')$cmd$),'authenticated spoofed compiler intent remains denied');
reset role;
set local role service_role;
select pg_temp.bp_check(pg_temp.bp_call(pg_temp.bp_get('compiledFirst'),null,null,null,'e6400000-0000-4000-8000-000000000004','e6400000-0000-4000-8000-000000000004'),'authorized compiled objective saves on a first board');
select pg_temp.bp_check(public.read_workspace_canvas_projection('e6400000-0000-4000-8000-000000000004','e6400000-0000-4000-8000-000000000004')->'state'=pg_temp.bp_get('compiledFirst'),'compiled graph and receipt returned on reload');
select pg_temp.bp_check(not pg_temp.bp_call(pg_temp.bp_get('compiledFirst'),null,null,null,'e6400000-0000-4000-8000-000000000004','e6400000-0000-4000-8000-000000000004'),'compiled graph still requires projection and raw CAS');
select pg_temp.bp_keep('compiledRevision',to_jsonb((select updated_at from public.organization_workspace_boards where org_id='e6400000-0000-4000-8000-000000000004')));
select pg_temp.bp_check(pg_temp.bp_denied($cmd$select pg_temp.bp_call(pg_temp.bp_get('compiledFirst')||'{"particles":{"legacy":true}}',pg_temp.bp_get('compiledFirst'),pg_temp.bp_get('compiledFirst'),(pg_temp.bp_get('compiledRevision')#>>'{}')::timestamptz,'e6400000-0000-4000-8000-000000000004','e6400000-0000-4000-8000-000000000004')$cmd$),'compiler intent does not permit a legacy particles replacement');
select pg_temp.bp_check(pg_temp.bp_denied($cmd$select pg_temp.bp_call(pg_temp.bp_get('compiledFirst')||'{"widget":{"source":{"kind":"workspace_form","id":"independent-source"}}}',pg_temp.bp_get('compiledFirst'),pg_temp.bp_get('compiledFirst'),(pg_temp.bp_get('compiledRevision')#>>'{}')::timestamptz,'e6400000-0000-4000-8000-000000000004','e6400000-0000-4000-8000-000000000004')$cmd$),'compiler intent does not permit independent sources');
select pg_temp.bp_check(public.read_workspace_canvas_projection('e6400000-0000-4000-8000-000000000004','e6400000-0000-4000-8000-000000000004')->'state'=pg_temp.bp_get('compiledFirst'),'denials preserve the saved objective and receipt');
reset role;
\endif
select jsonb_build_object('assertions',(select count(*) from bp_assertions),'actualRoleProof','service_role nonsuper; authenticated spoof denied','providerCalls',0,'hostedWrites',0,'rollback',true) board_projection_proof;
rollback;
