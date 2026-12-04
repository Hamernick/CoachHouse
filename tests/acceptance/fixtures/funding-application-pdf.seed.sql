\set ON_ERROR_STOP on
begin;
do $$begin if current_setting('coach_house.workspace_sharing_fixture',true) is distinct from 'isolated-test-only' or inet_server_addr() is not null then raise exception 'Isolated fixture required';end if;end$$;
set request.headers='{"x-coach-house-actor-id":"10000000-0000-4000-8000-000000000001","x-coach-house-board-write":"particle-compiler-v1"}';
set request.jwt.claim.role='service_role';
set request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
update public.organization_workspace_boards set state=jsonb_set(state,'{particleGraph,particles}',state#>'{particleGraph,particles}'||'[{"id":"10000000-0000-4000-8000-000000000960","type":"activity","revision":1}]'::jsonb)
where org_id='10000000-0000-4000-8000-000000000001' and not exists(select from jsonb_array_elements(state#>'{particleGraph,particles}') p where p->>'id'='10000000-0000-4000-8000-000000000960');
update public.organization_resource_opportunity_matches m set status='saved',opportunity_id=case right(m.id::text,3) when '930' then '10000000-0000-4000-8000-000000000920'::uuid else '10000000-0000-4000-8000-000000000921'::uuid end where m.org_id='10000000-0000-4000-8000-000000000001' and right(m.id::text,3) in ('930','931');
update public.organizations o set profile=jsonb_set(o.profile,'{roadmap}',coalesce(o.profile->'roadmap','{}')||jsonb_build_object('sections',coalesce(o.profile#>'{roadmap,sections}','[]')||sections.items)) from (select jsonb_agg(jsonb_build_object('id','application-'||id,'slug','application-'||id,'title','Funding application '||right(id::text,3),'content','<p>Private application narrative.</p>','isPublic',false,'documentSource','editor','status','in_progress')) items from public.organization_resource_opportunity_matches m where right(id::text,3) in ('930','931') and m.org_id='10000000-0000-4000-8000-000000000001') sections where o.user_id='10000000-0000-4000-8000-000000000001' and not exists(select from jsonb_array_elements(o.profile#>'{roadmap,sections}') s where s->>'id'='application-10000000-0000-4000-8000-000000000930');
set local role service_role;
select public.manage_funding_application_pdf('list','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000930','10000000-0000-4000-8000-000000000960',1,null);
commit;
